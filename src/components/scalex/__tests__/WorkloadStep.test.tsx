// src/components/scalex/__tests__/WorkloadStep.test.tsx
//
// Vitest + RTL tests for WorkloadStep:
//   D3 - Successful discovery, same-name-two-kind, 403 polling, package version banner
//   D4 - Accessibility: roles, aria-labels, heading hierarchy

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, act, fireEvent } from '@testing-library/react';
import { render } from '@/test/test-utils';
import WorkloadStep from '@/components/scalex/steps/WorkloadStep';
import type { ScaleXWorkload, ScaleXScope } from '@/api/scalexApi';

// ── Hoisted mocks (must be declared before vi.mock) ─────────────────────────
const mockApps = vi.hoisted(() => vi.fn());
const mockDiscover = vi.hoisted(() => vi.fn());
const mockDiscoverStatus = vi.hoisted(() => vi.fn());

vi.mock('@/api/scalexApi', () => ({
  scalexApi: {
    apps: mockApps,
    discover: mockDiscover,
    discoverStatus: mockDiscoverStatus
  }
}));

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeWorkload(overrides: Partial<ScaleXWorkload> = {}): ScaleXWorkload {
  return {
    cluster: 'cluster-a',
    name: 'test-app',
    kind: 'Deployment',
    resource: 'deployments',
    specReplicas: 3,
    statusReplicas: 3,
    readyReplicas: 3,
    hasHpa: false,
    image: 'registry/test-app:v1',
    statePhase: 'Running',
    previousReplicas: null,
    restorable: false,
    gitops: null,
    source: 'discovery',
    ...overrides
  };
}

function makeStatusResponse(workloads: ScaleXWorkload[], extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    status: 'successful',
    finished: true,
    failed: false,
    output: '',
    result: {
      overallStatus: 'ok',
      mode: 'workloads',
      namespace: 'ns-test',
      clusters: ['cluster-a'],
      failedClusters: [],
      counts: { ok: workloads.length, warn: 0, fail: 0 },
      problems: [],
      pdbWarning: null,
      workloads,
      kindReports: [],
      ...extra
    },
    message: undefined
  };
}

const defaultScope: ScaleXScope = {
  env: 'dev',
  tenant: 't1',
  namespace: 'ns-test',
  clusters: ['cluster-a']
};

const defaultProps = {
  scope: defaultScope,
  busy: false,
  onSubmit: vi.fn(),
  onBack: vi.fn(),
  // Hafiza bilesen DISINDA tutulur (sayfa duzeyinde `useRef`); testlerde ayni
  // nesne paylasilir ve her testten once TEMIZLENIR — aksi halde ilk testten
  // sonraki hicbir testte otomatik tarama tetiklenmezdi.
  autoScanMemo: new Map<string, number>()
};

const POLL_MS = 3000;

/** Render the component and advance past the first poll cycle. */
async function renderAndPoll(ui: React.ReactElement) {
  const result = render(ui);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS + 100);
  });
  return result;
}

// ── Setup / teardown ────────────────────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers();

  // Clipboard mock (jsdom does not implement navigator.clipboard)
  Object.assign(navigator, {
    clipboard: { writeText: vi.fn().mockResolvedValue(undefined) }
  });

  defaultProps.autoScanMemo.clear();

  // VARSAYILAN: katalog BOS ve namespace HIC TARANMAMIS.
  //
  // Bu, otomatik tam taramanin mesru oldugu tek durumdur; boylece mevcut testler
  // eskisi gibi "kesif kosar, liste gelir" akisini olcmeye devam eder. Katalogda
  // uygulama VARKEN kesif artik KENDILIGINDEN kosmaz — onu ayri testler olcer.
  mockApps.mockResolvedValue({
    ok: true,
    items: [],
    clusters: {},
    sources: {},
    hiddenCount: 0,
    scannedAt: null,
    scannedEmpty: false,
    scanUnknown: false
  });

  // Default: discover() succeeds (launches the AWX job)
  mockDiscover.mockResolvedValue({
    ok: true,
    serverId: 1,
    templateId: 1,
    jobId: 42,
    status: 'pending',
    mode: 'workloads'
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

// -- Sanallastirma (150+ uygulamali namespace) --------------------------------
//
// jsdom her ogeye 0 yukseklik verir; sanallastirici o zaman HIC satir cizmez ve
// test "az satir var" diye YANLIS YERE yesile doner. Olculeri once sabitliyoruz.
function stubLayout(viewport = 600, row = 64) {
  const origRect = Element.prototype.getBoundingClientRect;
  const origH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  const origW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const origCH = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
  const origCW = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
  const isScroller = (el: Element) =>
    typeof el.className === 'string' && el.className.includes('overflow-y-auto');

  // Sanallastirici GORUS ALANINI `offsetHeight`ten okur (getBoundingClientRect'ten
  // degil); jsdom ikisini de 0 dondurur. Yalnizca birini sabitlemek, hic satir
  // cizilmemesine ve testin bos DOM uzerinde YANLIS YERE yesile donmesine yol acar.
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return isScroller(this) ? viewport : row;
    }
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 800 });
  // @tanstack/virtual-core 3.19.6 (2026-10-16) gorus alanini `clientHeight` / `clientWidth`
  // ile olcmeye gecti (kenarlik ve kaydirma cubugu sona hizali satirlari ortmesin diye). jsdom
  // bunlari da 0 dondurur: ikisi de sabitlenir, hangi surum hangisini okursa okusun.
  Object.defineProperty(Element.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return isScroller(this) ? viewport : row;
    }
  });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, value: 800 });

  // `measureElement` gercek yuksekligi buradan alir.
  Element.prototype.getBoundingClientRect = function () {
    const height = isScroller(this) ? viewport : row;
    return {
      width: 800,
      height,
      top: 0,
      left: 0,
      bottom: height,
      right: 800,
      x: 0,
      y: 0,
      toJSON: () => ({})
    } as DOMRect;
  };

  return () => {
    Element.prototype.getBoundingClientRect = origRect;
    if (origH) {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origH);
    }
    if (origW) {
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origW);
    }
    if (origCH) {
      Object.defineProperty(Element.prototype, 'clientHeight', origCH);
    }
    if (origCW) {
      Object.defineProperty(Element.prototype, 'clientWidth', origCW);
    }
  };
}

describe('WorkloadStep - 150+ uygulama', () => {
  it('esik ustunde listeyi sanallastirir ama SECIM tum satirlari kapsar', async () => {
    const restore = stubLayout();
    try {
      const many = Array.from({ length: 200 }, (_, i) =>
        makeWorkload({ name: `app-${String(i).padStart(3, '0')}` })
      );
      mockDiscoverStatus.mockResolvedValue(makeStatusResponse(many));
      const onSubmit = vi.fn();
      await renderAndPoll(<WorkloadStep {...defaultProps} onSubmit={onSubmit} />);

      // 1) DOM'a 200 satir CIZILMEDI — sanallastirma gercekten devrede.
      const checkboxes = screen.getAllByRole('checkbox');
      expect(checkboxes.length).toBeGreaterThan(0);
      expect(checkboxes.length).toBeLessThan(200);

      // 2) Ama SAYAC 200 diyor: secim DOM'dan degil, suzulmus diziden geliyor.
      expect(screen.getByText('Görünenlerin hepsini seç (200)')).toBeInTheDocument();

      // 3) Ve "hepsini sec" GERCEKTEN 200'unu birden gonderiyor. Sanallastirmanin
      //    en sinsi hatasi tam burada olurdu: yalnizca cizilmis satirlar secilir,
      //    kullanici 200 sanir, 12 uygulama olceklenir.
      fireEvent.click(screen.getByText('Görünenlerin hepsini seç (200)'));
      fireEvent.click(screen.getByText('Devam'));
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit.mock.calls[0][0].apps).toHaveLength(200);
    } finally {
      restore();
    }
  });

  it('esik ALTINDA duz DOM korunur (sanallastirma bedava degil)', async () => {
    const restore = stubLayout();
    try {
      const few = Array.from({ length: 12 }, (_, i) => makeWorkload({ name: `app-${i}` }));
      mockDiscoverStatus.mockResolvedValue(makeStatusResponse(few));
      await renderAndPoll(<WorkloadStep {...defaultProps} />);
      // 12 satirin HEPSI cizilmis olmali — esik altinda davranis degismedi.
      expect(screen.getAllByRole('checkbox')).toHaveLength(12);
      expect(screen.getByText('app-11')).toBeInTheDocument();
    } finally {
      restore();
    }
  });
});

// ── D3: Functional tests ────────────────────────────────────────────────────

describe('WorkloadStep - discovery', () => {
  it('successful discovery renders workload list with name, kind, and replica info', async () => {
    const w1 = makeWorkload({
      name: 'app-one',
      kind: 'Deployment',
      specReplicas: 3,
      readyReplicas: 3,
      statusReplicas: 3,
      image: 'registry/app-one:v1.2'
    });
    const w2 = makeWorkload({
      name: 'app-two',
      kind: 'StatefulSet',
      specReplicas: 2,
      readyReplicas: 1,
      statusReplicas: 2,
      hasHpa: true,
      image: 'registry/app-two:v3'
    });

    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([w1, w2]));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // Workload names are visible
    expect(screen.getByText('app-one')).toBeInTheDocument();
    expect(screen.getByText('app-two')).toBeInTheDocument();

    // Kind labels
    expect(screen.getByText('Deployment')).toBeInTheDocument();
    expect(screen.getByText('StatefulSet')).toBeInTheDocument();

    // Replica info — text is split across nodes by JSX interpolation,
    // so use regex to match the parent span's full textContent
    expect(screen.getByText(/replica 3.*hazır 3\/3/)).toBeInTheDocument();
    expect(screen.getByText(/replica 2.*hazır 1\/2/)).toBeInTheDocument();

    // HPA label for app-two
    expect(screen.getByText('HPA var')).toBeInTheDocument();

    // Search input is present
    expect(screen.getByLabelText('Uygulama ara')).toBeInTheDocument();

    // "Devam" button exists but is disabled (nothing selected)
    const devamBtn = screen.getByText('Devam');
    expect(devamBtn).toBeDisabled();
  });

  it('same-name-different-kind in the same cluster renders one row and shows the kind summary', async () => {
    const w1 = makeWorkload({
      name: 'my-app',
      kind: 'Deployment',
      cluster: 'cluster-a',
      specReplicas: 3,
      readyReplicas: 3,
      statusReplicas: 3
    });
    const w2 = makeWorkload({
      name: 'my-app',
      kind: 'DeploymentConfig',
      cluster: 'cluster-a',
      specReplicas: 1,
      readyReplicas: 1,
      statusReplicas: 1
    });

    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([w1, w2]));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // A single row represents the shared app name.
    expect(screen.getAllByText('my-app')).toHaveLength(1);

    // Both kinds are summarized on the single row.
    expect(screen.getByText('Deployment / DeploymentConfig')).toBeInTheDocument();
    expect(screen.getByText('cluster’a göre değişir')).toBeInTheDocument();

    // One checkbox, initially unchecked and enabled.
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(checkbox).not.toBeChecked();
    expect(checkbox).not.toBeDisabled();
  });

  it('same-name-different-kind across clusters selects once and sends per-cluster workload kinds', async () => {
    const w1 = makeWorkload({
      name: 'my-app',
      kind: 'Deployment',
      cluster: 'cluster-a'
    });
    const w2 = makeWorkload({
      name: 'my-app',
      kind: 'StatefulSet',
      cluster: 'cluster-b'
    });
    const crossScope: ScaleXScope = {
      ...defaultScope,
      clusters: ['cluster-a', 'cluster-b']
    };

    mockDiscoverStatus.mockResolvedValue(
      makeStatusResponse([w1, w2], { clusters: ['cluster-a', 'cluster-b'] })
    );

    await renderAndPoll(<WorkloadStep {...defaultProps} scope={crossScope} />);

    // One row for the shared name, with a cross-cluster kind summary.
    expect(screen.getAllByText('my-app')).toHaveLength(1);
    expect(screen.getByText('Deployment / StatefulSet')).toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    await act(async () => {
      fireEvent.click(checkbox);
    });

    const devamBtn = screen.getByText('Devam');
    await act(async () => {
      fireEvent.click(devamBtn);
    });

    expect(defaultProps.onSubmit).toHaveBeenCalledTimes(1);
    const args = defaultProps.onSubmit.mock.calls[0][0];
    expect(args.apps).toEqual(['my-app']);
    expect(args.selectedKeys).toEqual(['my-app']);
    expect(args.clusterWorkloadKinds).toHaveLength(2);
    expect(args.clusterWorkloadKinds).toContainEqual({
      cluster: 'cluster-a',
      name: 'my-app',
      kind: 'Deployment'
    });
    expect(args.clusterWorkloadKinds).toContainEqual({
      cluster: 'cluster-b',
      name: 'my-app',
      kind: 'StatefulSet'
    });
  });

  // ── 150 UYGULAMALIK LISTE: DAVRANIS TESTLERI ──────────────────────────────
  // Kaynak tarayan bekciler (scalex-ui-validation L1-L6) kurallarin KODDA durdugunu
  // dogruluyor; buradakiler gercekten CALISTIGINI dogrular.

  it('quick filter narrows the list and the chip shows how many remain', async () => {
    const running = makeWorkload({ name: 'calisan-app', specReplicas: 2 });
    const zero = makeWorkload({
      name: 'sifir-app',
      specReplicas: 0,
      readyReplicas: 0,
      statusReplicas: 0
    });
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([running, zero]));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);
    expect(screen.getByText('calisan-app')).toBeInTheDocument();
    expect(screen.getByText('sifir-app')).toBeInTheDocument();

    // SUZGECLER "Süz" DUGMESININ ARKASINDA (2026-10-13): acilana kadar satir cizilmez.
    expect(screen.queryByRole('button', { name: /replica 0 \(1\)/ })).not.toBeInTheDocument();
    const suz = screen.getByRole('button', { name: 'Süz' });
    expect(suz).toHaveAttribute('aria-expanded', 'false');
    await act(async () => {
      fireEvent.click(suz);
    });

    // Cip sayaci: yalnizca BIR uygulama replica 0.
    const chip = screen.getByRole('button', { name: /replica 0 \(1\)/ });
    await act(async () => {
      fireEvent.click(chip);
    });

    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('sifir-app')).toBeInTheDocument();
    expect(screen.queryByText('calisan-app')).not.toBeInTheDocument();

    // ETKIN SUZGEC GIZLENEMEZ: dugme sayiyi gosterir ve satir kapatilmak istense de
    // acik kalir — gorunmeyen bir suzgec "uygulamam listede yok" arizasi uretirdi.
    const suzEtkin = screen.getByRole('button', { name: 'Süz (1)' });
    await act(async () => {
      fireEvent.click(suzEtkin);
    });
    expect(screen.getByRole('button', { name: /replica 0 \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Süz (1)' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('select-all only picks visible rows, never hidden or unscalable ones', async () => {
    const a = makeWorkload({ name: 'app-a' });
    const b = makeWorkload({ name: 'app-b' });
    const ds = makeWorkload({ name: 'log-agent', kind: 'DaemonSet', scalable: false });
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([a, b, ds]));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // Aramayla daralt: yalnizca app-a gorunur kalsin.
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Uygulama ara'), { target: { value: 'app-a' } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Görünenlerin hepsini seç \(1\)/ }));
    });

    await act(async () => {
      fireEvent.click(screen.getByText('Devam'));
    });

    // Gizli satirlar SECILMEZ: patlama yaricapi kullanicinin GORMEDIGI kadar buyuyemez.
    expect(defaultProps.onSubmit).toHaveBeenCalledTimes(1);
    expect(defaultProps.onSubmit.mock.calls[0][0].apps).toEqual(['app-a']);
  });

  it('grouping is off by default and shows section headers once enabled', async () => {
    const running = makeWorkload({ name: 'calisan-app', specReplicas: 2 });
    const zero = makeWorkload({
      name: 'sifir-app',
      specReplicas: 0,
      readyReplicas: 0,
      statusReplicas: 0
    });
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([running, zero]));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);
    // VARSAYILAN KAPALI: grup basligi yok, bugunku duz liste.
    expect(screen.queryByText('Replica 0 (1)')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Süz' }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Listeyi grupla'), { target: { value: 'status' } });
    });
    expect(screen.getByText('Replica 0 (1)')).toBeInTheDocument();
    expect(screen.getByText('Çalışıyor (1)')).toBeInTheDocument();
  });

  it('an app scalable in one cluster stays selectable even if unscalable in another', async () => {
    // Temsilci satira bakmak, satir sirasina gore KEYFI bir kilit uretirdi.
    //
    // BU DAVRANIS IKI MEKANIZMAYLA BIRDEN saglaniyor (bilincli yedeklilik):
    //   1) temsilci satir olceklenebilir olani TERCIH eder,
    //   2) `isLockedName` ad duzeyinde "HICBIR cluster'da olceklenemiyor" sorar.
    // Mutasyonla dogrulandi: ikisinden BIRI geri alindiginda test yesil kalir,
    // IKISI BIRDEN geri alindiginda kirmizi doner. Yani bu test bir uygulamayi
    // degil DAVRANISI kilitliyor; kaynak duzeyindeki karsiligi Y3 bekcisidir.
    const unscalable = makeWorkload({
      name: 'karma-app',
      cluster: 'cluster-a',
      kind: 'DaemonSet',
      scalable: false
    });
    const scalable = makeWorkload({ name: 'karma-app', cluster: 'cluster-b', kind: 'Deployment' });
    mockDiscoverStatus.mockResolvedValue(
      makeStatusResponse([unscalable, scalable], { clusters: ['cluster-a', 'cluster-b'] })
    );

    await renderAndPoll(
      <WorkloadStep
        {...defaultProps}
        scope={{ ...defaultScope, clusters: ['cluster-a', 'cluster-b'] }}
      />
    );
    expect(screen.getByRole('checkbox')).not.toBeDisabled();
  });

  it('403 polling stops immediately without waiting for MAX_POLL_ERRORS', async () => {
    const err = Object.assign(new Error('Forbidden'), { status: 403 });
    mockDiscoverStatus.mockRejectedValue(err);

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // The error phase is reached after a SINGLE poll iteration, not after
    // MAX_POLL_ERRORS (5) iterations. The error message is the 403-specific one.
    expect(
      screen.getByText('Bu keşif için yetkiniz yok — yöneticinize başvurun.')
    ).toBeInTheDocument();

    // discoverStatus was called exactly once (not retried)
    expect(mockDiscoverStatus).toHaveBeenCalledTimes(1);

    // Error div has role="alert" for accessibility
    const alertDiv = screen.getByRole('alert');
    expect(alertDiv).toBeInTheDocument();
  });

  it('package version mismatch shows warning banner with monospace versions and copy button', async () => {
    const workloads = [makeWorkload({ name: 'some-app' })];
    mockDiscoverStatus.mockResolvedValue(
      makeStatusResponse(workloads, {
        packageVersion: '2',
        expectedPackageVersion: '3'
      })
    );

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // BILGI KUTUSU KAPALI BASLAR ama uyariyi SAYISIYLA soyler (2026-10-13): uyari
    // listenin ustunde yer kaplamaz, sessizce de kaybolmaz.
    const bilgi = screen.getByRole('button', { name: /Bilgi/ });
    expect(bilgi).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('scalex-bilgi-uyari')).toHaveTextContent('1 uyarı');
    expect(bilgi).toHaveTextContent('paket sürümü');
    // Kapaliyken icerik `inert`: klavye odagi gorunmeyen dugmeye dusmez.
    expect(document.getElementById('scalex-uygulama-bilgi')).toHaveAttribute('inert');
    await act(async () => {
      fireEvent.click(bilgi);
    });
    expect(bilgi).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('scalex-uygulama-bilgi')).not.toHaveAttribute('inert');

    // The banner text mentions the running and expected versions
    expect(screen.getByText(/2 numaralı paket/)).toBeInTheDocument();

    // Monospace version display: "running: 2 → expected: 3"
    // The <code> element uses &nbsp; for spaces around the colon
    const versionCode = screen.getByText(/running:\s*2/);
    expect(versionCode).toBeInTheDocument();
    expect(versionCode.tagName).toBe('CODE');
    expect(versionCode).toHaveTextContent('expected:');
    expect(versionCode).toHaveTextContent('3');

    // Copy button is present
    const copyBtn = screen.getByTestId('pkg-copy-btn');
    expect(copyBtn).toHaveTextContent('Komutu kopyala');

    // Clicking the copy button calls clipboard.writeText with the AWX command
    await act(async () => {
      fireEvent.click(copyBtn);
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'cp -r server/ansible/playbooks/bmw_portal/ <AWX_PROJECT_DIR>/'
    );
  });
});

// ── D4: Accessibility tests ─────────────────────────────────────────────────

describe('WorkloadStep - accessibility', () => {
  it('workload checkboxes have proper role attributes', async () => {
    const workloads = [
      makeWorkload({ name: 'alpha-app', kind: 'Deployment' }),
      makeWorkload({ name: 'beta-app', kind: 'StatefulSet' })
    ];
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(workloads));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // Each workload row has a checkbox with implicit role="checkbox"
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
  });

  it('search input has aria-label', async () => {
    const workloads = [makeWorkload({ name: 'some-app' })];
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(workloads));

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    const searchInput = screen.getByLabelText('Uygulama ara');
    expect(searchInput).toBeInTheDocument();
    expect(searchInput).toHaveAttribute('aria-label', 'Uygulama ara');
  });

  it("error alerts use role='alert'", async () => {
    // Trigger a generic error (discover fails)
    mockDiscover.mockResolvedValue({
      ok: false,
      serverId: 0,
      templateId: 0,
      jobId: 0,
      status: 'error',
      mode: 'workloads',
      message: 'Test hatası: keşif başlatılamadı'
    });

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // The error div should have role="alert"
    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(alert).toHaveTextContent('Test hatası: keşif başlatılamadı');
  });

  it("package version warning banner has role='alert'", async () => {
    const workloads = [makeWorkload({ name: 'some-app' })];
    mockDiscoverStatus.mockResolvedValue(
      makeStatusResponse(workloads, {
        packageVersion: '1',
        expectedPackageVersion: '5'
      })
    );

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // The banner should have role="alert"
    const alerts = screen.getAllByRole('alert');
    const versionAlert = alerts.find((el) => el.textContent?.includes('running'));
    expect(versionAlert).toBeDefined();
  });

  it('component does not render h1 elements (heading hierarchy)', async () => {
    const workloads = [makeWorkload({ name: 'some-app' })];
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(workloads));

    const { container } = await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // WorkloadStep should not render any <h1> to avoid breaking heading hierarchy
    const h1Elements = container.querySelectorAll('h1');
    expect(h1Elements).toHaveLength(0);

    // Also check for h2 — the component shouldn't impose heading levels
    const h2Elements = container.querySelectorAll('h2');
    expect(h2Elements).toHaveLength(0);
  });

  it("all-clusters-failed alert has role='alert'", async () => {
    mockDiscoverStatus.mockResolvedValue(
      makeStatusResponse([], {
        failedClusters: ['cluster-a'],
        overallStatus: 'error'
      })
    );

    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    // When all clusters fail, the "hiçbiri taranamadı" alert should have role="alert"
    const alerts = screen.getAllByRole('alert');
    const clusterAlert = alerts.find((el) => el.textContent?.includes('hiçbiri'));
    expect(clusterAlert).toBeDefined();
  });
});

// ── HS: HIZLI SECIM AKISI (2026-09-20) ──────────────────────────────────────
//
// Kullanicinin sikayeti: "namespace sectim, direkt kesif basliyor; icinde 50
// uygulama var ama ben 1 tanesini istiyorum — 49 fazlasinin maliyetini niye
// simdi odyoruz?"
//
//   ESKI:  namespace -> [kesif, TUM namespace] -> liste acilir -> sec
//   YENI:  namespace -> liste ANINDA (katalog) -> sec -> [Kontrol et]
//
// Daraltma TUM alt katmanlarda zaten vardi (survey `target_app_names`, playbook
// `APP_RAW`, runner `disc_app_wanted`, sunucu `/discover`); eksik olan TEK halka
// ekrandi. Bu testler o halkayi kilitler.

/** Katalogda uygulama VAR: kesif kendiliginden kosmamali, liste hemen gelmeli. */
function katalogDolu(names: string[], extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    items: names.map((n) => ({ name: n, kind: 'Deployment' })),
    clusters: Object.fromEntries(names.map((n) => [n, ['cluster-a']])),
    sources: Object.fromEntries(names.map((n) => [n, 'inventory'])),
    hiddenCount: 0,
    scannedAt: '2026-09-19T00:00:00Z',
    scannedEmpty: false,
    scanUnknown: false,
    ...extra
  };
}

async function renderSelect(ui: React.ReactElement) {
  const r = render(ui);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  return r;
}

describe('WorkloadStep - hizli secim akisi', () => {
  it('HS1 katalog doluyken mount KESIF ACMAZ, liste ANINDA gelir', async () => {
    mockApps.mockResolvedValue(katalogDolu(['odeme-api', 'batch-worker']));
    await renderSelect(<WorkloadStep {...defaultProps} />);

    // EN KRITIK ISTEK: hicbir AWX isi acilmadi.
    expect(mockDiscover).not.toHaveBeenCalled();
    expect(screen.getByText('odeme-api')).toBeInTheDocument();
    expect(screen.getByText('batch-worker')).toBeInTheDocument();
  });

  it('HS2 "Kontrol et" YALNIZCA secilen uygulamayi kesfe gonderir', async () => {
    const isimler = Array.from({ length: 50 }, (_, i) => `app-${String(i).padStart(2, '0')}`);
    mockApps.mockResolvedValue(katalogDolu(isimler));
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([makeWorkload({ name: 'app-07' })]));
    await renderSelect(<WorkloadStep {...defaultProps} />);

    fireEvent.click(screen.getByText('app-07'));
    fireEvent.click(screen.getByRole('button', { name: 'Kontrol et' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(mockDiscover).toHaveBeenCalledTimes(1);
    const [scopeArg, modeArg] = mockDiscover.mock.calls[0];
    expect(modeArg).toBe('workloads');
    // 50 degil 1. Isaretlenmeyen 49 uygulama kesfe GIRMEMELI.
    expect(scopeArg.apps).toEqual(['app-07']);
  });

  it('HS3 katalog BOS ve HIC TARANMAMIS ise tam tarama BIR KEZ kosar', async () => {
    mockApps.mockResolvedValue({
      ok: true,
      items: [],
      clusters: {},
      sources: {},
      hiddenCount: 0,
      scannedAt: null,
      scannedEmpty: false,
      scanUnknown: false
    });
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([makeWorkload()]));
    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    expect(mockDiscover).toHaveBeenCalledTimes(1);
    // TAM tarama: uygulama listesi BOS gider (namespace'in tamami).
    expect(mockDiscover.mock.calls[0][0].apps).toEqual([]);
  });

  it('HS4 "tarandi, BOS cikti" ise otomatik tarama YAPILMAZ', async () => {
    // Ayrim olmadan bos bir namespace HER GIRISTE ~1 dk'lik AWX isi aciyordu.
    //
    // `scannedAt` BILEREK null: gercek hayatta `scannedEmpty` ile birlikte bir
    // damga da gelir, ama ikisini birlikte vermek `scannedEmpty` terimini
    // SINAMAZ — `scannedAt` tek basina kapiyi kapatir ve bekci kor kalir.
    // (Mutasyon turunda `scannedEmpty`i sokmak hicbir sey ates almamisti.)
    mockApps.mockResolvedValue({
      ok: true,
      items: [],
      clusters: {},
      sources: {},
      hiddenCount: 0,
      scannedAt: null,
      scannedEmpty: true,
      scanUnknown: false
    });
    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    expect(mockDiscover).not.toHaveBeenCalled();
    expect(screen.getByText(/ölçeklenebilir uygulama bulunamadı/i)).toBeInTheDocument();
  });

  it('HS4b damgali "bos" da tarama ACMAZ (gercek hayattaki bicim)', async () => {
    mockApps.mockResolvedValue({
      ok: true,
      items: [],
      clusters: {},
      sources: {},
      hiddenCount: 0,
      scannedAt: '2026-09-19T00:00:00Z',
      scannedEmpty: true,
      scanUnknown: false
    });
    await renderAndPoll(<WorkloadStep {...defaultProps} />);
    expect(mockDiscover).not.toHaveBeenCalled();
  });

  it('HS5 "tarama kaydi OKUNAMADI" ise otomatik tarama YAPILMAZ', async () => {
    // `scanUnknown`u "hic taranmadi" saymak SONSUZ TARAMA DONGUSU uretiyordu.
    mockApps.mockResolvedValue({
      ok: true,
      items: [],
      clusters: {},
      sources: {},
      hiddenCount: 0,
      scannedAt: null,
      scannedEmpty: false,
      scanUnknown: true
    });
    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    expect(mockDiscover).not.toHaveBeenCalled();
    // "okunamadi" ile "bos" AYNI EKRAN DEGIL.
    expect(screen.getByText(/okunamadı/i)).toBeInTheDocument();
  });

  it('HS5b katalog OKUNAMAZSA "kayitli liste yok" denmez, tarama acilmaz; tekrar denenir', async () => {
    mockApps.mockResolvedValueOnce({ ok: false, message: 'Katalog kapali.' });
    await renderAndPoll(<WorkloadStep {...defaultProps} />);
    expect(screen.getByTestId('scalex-uygulama-listesi-hatasi').textContent).toMatch(
      /Uygulama listesi okunamadı.*Katalog kapali\./
    );
    expect(screen.queryByText(/için kayıtlı liste yok|uygulama kayıtlı/)).toBeNull();
    expect(mockDiscover).not.toHaveBeenCalled();
    mockApps.mockResolvedValueOnce({ ok: true, items: [{ name: 'odeme-api' }], clusters: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('odeme-api')).toBeInTheDocument();
    expect(screen.queryByTestId('scalex-uygulama-listesi-hatasi')).toBeNull();
    expect(screen.queryByText(/için kayıtlı liste yok/)).toBeNull();
  });

  it('HS6 otomatik tarama REMOUNT sonrasi TEKRARLANMAZ (sonsuz dongu korumasi)', async () => {
    mockApps.mockResolvedValue({
      ok: true,
      items: [],
      clusters: {},
      sources: {},
      hiddenCount: 0,
      scannedAt: null,
      scannedEmpty: false,
      scanUnknown: false
    });
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([makeWorkload()]));

    const first = await renderAndPoll(<WorkloadStep {...defaultProps} />);
    expect(mockDiscover).toHaveBeenCalledTimes(1);
    first.unmount();

    // Sihirbaz `<div key={step}>` ile bileseni remount ediyor ve tarama akisi
    // adimi zorunlu degistiriyor. Hafiza bilesen ICINDE olsaydi bu ikinci render
    // yeni bir AWX isi acardi — uretimde LogX'te tam bu yasandi.
    await renderAndPoll(<WorkloadStep {...defaultProps} />);
    expect(mockDiscover).toHaveBeenCalledTimes(1);
  });

  it('HS7 "Namespace\'i tara" kacis kapisi TAM tarama kosar', async () => {
    mockApps.mockResolvedValue(katalogDolu(['odeme-api']));
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([makeWorkload()]));
    await renderSelect(<WorkloadStep {...defaultProps} />);

    fireEvent.click(screen.getByText("Namespace'i tara"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(mockDiscover).toHaveBeenCalledTimes(1);
    expect(mockDiscover.mock.calls[0][0].apps).toEqual([]);
  });

  it('HS8 secim fazinda CANLI sutun GOSTERILMEZ (bayat sayi yanlis islem demek)', async () => {
    mockApps.mockResolvedValue(katalogDolu(['odeme-api']));
    await renderSelect(<WorkloadStep {...defaultProps} />);

    // Katalog canli alan TASIMAZ. Bekci "replica" KELIMESINI aramaz — ekranin
    // kendi aciklama metninde de gecer ve bekci kendi metnini bulup yesil kalirdi
    // (bu depoda tekrar eden kor bekci bicimi). Aranan sey bir SAYI ile birlikte
    // gosterilen canli deger: "3 replica", "3/3", "HPA var" gibi.
    expect(screen.queryByText(/\d+\s*replica/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+\s*\/\s*\d+/)).not.toBeInTheDocument();
    expect(screen.queryByText(/HPA var/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/geri alınabilir$/i)).not.toBeInTheDocument();
    expect(screen.getByText(/henüz okunmadı/i)).toBeInTheDocument();
  });
});

// ── HB: HEDEF BAZLI SECIM ───────────────────────────────────────────────────
//
// Secim bugune kadar AD BAZLIYDI (`selected: string[]`) ve hedefler
// `uygulama × cluster` CARPIMI olarak uretiliyordu. Yani "su cluster'da uygula,
// otekinde uygulama" IFADE EDILEMIYORDU: kullanici dort cluster'lik bir listede
// tek bir cluster'i haric tutamiyor, ya hepsi ya hicbiri oluyordu.
//
// Playbook bunu ZATEN destekliyordu — `10_run_phase.yml` her cluster icin
// betigi AYRI cagiriyor. Eksik olan yine EKRANDI.

describe('WorkloadStep - hedef bazli secim', () => {
  function cokCluster() {
    return [
      makeWorkload({ name: 'odeme-api', cluster: 'c1' }),
      makeWorkload({ name: 'odeme-api', cluster: 'c2' }),
      makeWorkload({ name: 'batch', cluster: 'c1' })
    ];
  }

  it('HB1 VARSAYILAN: tum cluster`lar dahil (bugunku davranis korunur)', async () => {
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(cokCluster()));
    const onSubmit = vi.fn();
    await renderAndPoll(<WorkloadStep {...defaultProps} onSubmit={onSubmit} />);

    fireEvent.click(screen.getByText('odeme-api'));
    fireEvent.click(screen.getByText('Devam'));

    const t = onSubmit.mock.calls[0][0].targets;
    expect(t.length === 2, `varsayilanda ${t.length} hedef — ikisi de dahil olmaliydi`).toBe(true);
    expect(
      t.some((x: { cluster: string }) => x.cluster === 'c1') &&
        t.some((x: { cluster: string }) => x.cluster === 'c2'),
      'her iki cluster dahil degil'
    ).toBe(true);
  });

  it('HB2 bir cluster HARIC tutulabiliyor', async () => {
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(cokCluster()));
    const onSubmit = vi.fn();
    await renderAndPoll(<WorkloadStep {...defaultProps} onSubmit={onSubmit} />);

    fireEvent.click(screen.getByText('odeme-api'));
    // Cip yalnizca SECILI ve COK CLUSTER'li uygulamada cikar.
    fireEvent.click(screen.getByRole('button', { name: 'c2' }));
    fireEvent.click(screen.getByText('Devam'));

    const t = onSubmit.mock.calls[0][0].targets;
    expect(t.length === 1, `haric tutmadan sonra ${t.length} hedef — 1 olmaliydi`).toBe(true);
    expect(t[0].cluster === 'c1', `yanlis cluster kaldi: ${t[0].cluster}`).toBe(true);
  });

  it('HB3 HARIC tutulan hedefin TIPI de gonderilmiyor', async () => {
    // Islem gormeyecek bir hedefin tipini playbook'a bildirmek, sozlesmeyi
    // yaniltmak olurdu.
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(cokCluster()));
    const onSubmit = vi.fn();
    await renderAndPoll(<WorkloadStep {...defaultProps} onSubmit={onSubmit} />);

    fireEvent.click(screen.getByText('odeme-api'));
    fireEvent.click(screen.getByRole('button', { name: 'c2' }));
    fireEvent.click(screen.getByText('Devam'));

    const k = onSubmit.mock.calls[0][0].clusterWorkloadKinds;
    expect(
      !k.some((x: { cluster: string }) => x.cluster === 'c2'),
      'haric tutulan cluster tip haritasinda hala var'
    ).toBe(true);
  });

  it('HB4 sayac CARPIM degil GERCEK hedef sayisi gosteriyor', async () => {
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(cokCluster()));
    await renderAndPoll(<WorkloadStep {...defaultProps} />);

    fireEvent.click(screen.getByText('odeme-api'));
    // `getByText(/N hedef/)` YETMEZ: "1 hedef" hem sayacta hem "1 hedef hariç
    // tutuldu" metninde geciyor ve sorgu IKI oge buluyor. Sayac `<strong>`
    // icinde oldugu icin dogrudan onu sorguluyoruz.
    expect(screen.getByText('2 hedef')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'c2' }));
    expect(screen.getByText('1 hedef')).toBeInTheDocument();
    expect(screen.getByText(/hariç tutuldu/)).toBeInTheDocument();
  });

  it('HB5 TEK cluster`li uygulamada cip GOSTERILMIYOR (gurultu olurdu)', async () => {
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse(cokCluster()));
    await renderAndPoll(<WorkloadStep {...defaultProps} />);
    fireEvent.click(screen.getByText('batch')); // yalnizca c1'de
    expect(screen.queryByRole('button', { name: 'c1' })).not.toBeInTheDocument();
  });
});

// ── PR-0: YOKLAMA RITMI ─────────────────────────────────────────────────────
//
// Eski dongu ONCE BEKLIYOR, SONRA SORUYORDU (sabit 3000 ms): AWX isi 800 ms'de
// bitse bile kullanici GARANTILI 3 saniye bekliyordu. Kesfin kendisi saniyelere
// indikce bu sabit gecikme toplam surenin buyuk bir parcasi haline geldi.
describe('WorkloadStep - yoklama ritmi', () => {
  it('YR1 ONCE SORAR, SONRA BEKLER — is bittiyse bekleme HIC olmaz', async () => {
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([makeWorkload()]));
    render(<WorkloadStep {...defaultProps} />);

    // Zamani ILERLETMEDEN yalnizca mikro-gorevleri bosalt. Dongu once bekleseydi
    // bu noktada HIC durum sorusu sorulmamis olurdu.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(mockDiscover).toHaveBeenCalledTimes(1);
    expect(mockDiscoverStatus).toHaveBeenCalledTimes(1);

    // Ve sonuc da ekrana dusmus olmali: "cagrildi ama kullanildi mi" ayri soru.
    // `findBy*` KULLANILMIYOR — sahte zamanlayicilarla `waitFor` ilerleyemez ve
    // test 5 sn'de zaman asimina ugrar (once bu tuzaga dusuldu).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('test-app')).toBeInTheDocument();
  });

  it('YR2 bitmemis iste YINE de bekliyor (sonsuz dongu degil)', async () => {
    mockDiscoverStatus.mockResolvedValue({
      ok: true,
      status: 'running',
      finished: false,
      failed: false,
      output: '',
      result: null
    });
    render(<WorkloadStep {...defaultProps} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // Ilk soru sorulmus olmali...
    expect(mockDiscoverStatus).toHaveBeenCalledTimes(1);
    // ...ama ikincisi BEKLEMEDEN gelmemeli. Bu assert olmadan YR1, beklemeyi
    // tamamen kaldiran (CPU yakan) bir dongu ile de gecerdi.
    expect(mockDiscoverStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockDiscoverStatus).toHaveBeenCalledTimes(2);
  });

  it('YR3 ilk pencere HIZLI (1 sn), sonrasi SEYREK (3 sn)', async () => {
    mockDiscoverStatus.mockResolvedValue({
      ok: true,
      status: 'running',
      finished: false,
      failed: false,
      output: '',
      result: null
    });
    render(<WorkloadStep {...defaultProps} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const ilk = mockDiscoverStatus.mock.calls.length;

    // Ilk 12 saniyede ~1 sn aralikla: en az 10 yoklama daha.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    const pencereSonu = mockDiscoverStatus.mock.calls.length - ilk;
    expect(pencereSonu).toBeGreaterThanOrEqual(10);

    // Sonraki 12 saniyede ~3 sn aralikla: belirgin sekilde DAHA AZ.
    const oncesi = mockDiscoverStatus.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    const sonrasi = mockDiscoverStatus.mock.calls.length - oncesi;
    expect(sonrasi).toBeLessThanOrEqual(5);
    // Ve yoklama DURMAMIS olmali — seyreklesme, sessizce olmek DEGIL.
    expect(sonrasi).toBeGreaterThan(0);
  });
});

// ── PR-G: GERI/ILERI GEZINMEDE YENIDEN KESIF YOK ────────────────────────────
//
// KULLANICININ SOZLERI: *"keşfi çağırdık 5-10 saniyede bitti, sonra işlemlere
// gittik, her seferinde kontrol vs gerek yok"*.
//
// Sihirbaz `<div key={step}>` kullaniyor, yani bu bilesen her adim degisiminde
// REMOUNT ediliyor ve `operation` adimindan geri donen kullanici `select`
// fazinda buluyordu kendini — ayni uygulamalar icin AYNI kesfi bir daha
// kosturuyordu. Sonuc sayfa duzeyinde ZATEN tutuluyordu; eksik olan tek sey onu
// GERI VERMEKTI.
describe('WorkloadStep - katalogdan devam (PR-G)', () => {
  const canliSatir = (over: Partial<ScaleXWorkload> = {}) =>
    makeWorkload({ namespace: 'ns-test', ...over });

  // KATALOG DOLU VE TARANMIS: otomatik tam tarama ACILMAZ (bkz. HS1/HS4).
  //
  // BU SART: varsayilan kutukte katalog BOS ve hic taranmamis, yani otomatik
  // tarama kosuyor ve fazi `done`a tasiyor. O durumda "devralma reddedildi mi"
  // sorusu OLCULEMEZ — tarama zaten `done` uretir ve bekci yanlis yere yesile
  // doner. (Mutasyon turu tam bunu yakaladi.)
  const taranmisKatalog = () =>
    mockApps.mockResolvedValue({
      ok: true,
      items: [{ name: 'test-app', kind: 'Deployment', clusters: ['cluster-a'] }],
      clusters: {},
      sources: {},
      hiddenCount: 0,
      scannedAt: new Date().toISOString(),
      scannedEmpty: false,
      scanUnknown: false
    });

  it('KD1 TAZE onceki sonuc varsa KESIF ACILMAZ, liste ANINDA gelir', async () => {
    render(
      <WorkloadStep
        {...defaultProps}
        initialWorkloads={[canliSatir()]}
        initialFetchedAt={Date.now() - 5_000}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Liste HEMEN acilmis olmali (secim fazi DEGIL, sonuc fazi).
    //
    // FAZ AYIRT EDICI `Devam` DUGMESI. "Kontrol et" metni IKI FAZDA DA var
    // (secim fazindaki ipucu cumlesi de onu yaziyor), yani ona bakan bir bekci
    // fazi AYIRT ETMEZ — mutasyon turu bunu KD2-KD5'te yakaladi.
    expect(screen.getByText('test-app')).toBeInTheDocument();
    expect(screen.getByText('Devam')).toBeInTheDocument();
    // Ve HICBIR AWX isi acilmamis olmali.
    expect(mockDiscover).not.toHaveBeenCalled();
    expect(mockDiscoverStatus).not.toHaveBeenCalled();
  });

  it('KD2 BAYAT sonuc yeniden KULLANILMAZ (bayat replica yanlis islem demek)', async () => {
    mockDiscoverStatus.mockResolvedValue(makeStatusResponse([makeWorkload()]));
    taranmisKatalog();
    render(
      <WorkloadStep
        {...defaultProps}
        initialWorkloads={[canliSatir()]}
        // 2 dakikalik pencerenin DISINDA.
        initialFetchedAt={Date.now() - 5 * 60_000}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // `done` fazina ATLAMAMALI: kullanici "Kontrol et" demeli.
    // SECIM FAZINDA KALMALI. Olcut `Devam` dugmesinin YOKLUGU: "Kontrol et"
    // metni her iki fazda da gectigi icin fazi AYIRT ETMEZ.
    expect(screen.queryByText('Devam')).toBeNull();
    expect(screen.getByRole('button', { name: 'Kontrol et' })).toBeInTheDocument();
  });

  it('KD3 BASKA namespace`in satirlari yeniden KULLANILMAZ', async () => {
    taranmisKatalog();
    render(
      <WorkloadStep
        {...defaultProps}
        initialWorkloads={[canliSatir({ namespace: 'baska-ns' })]}
        initialFetchedAt={Date.now() - 5_000}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // SECIM FAZINDA KALMALI. Olcut `Devam` dugmesinin YOKLUGU: "Kontrol et"
    // metni her iki fazda da gectigi icin fazi AYIRT ETMEZ.
    expect(screen.queryByText('Devam')).toBeNull();
    expect(screen.getByRole('button', { name: 'Kontrol et' })).toBeInTheDocument();
  });

  it('KD4 KAPSAM DISI cluster`in satirlari yeniden KULLANILMAZ', async () => {
    taranmisKatalog();
    render(
      <WorkloadStep
        {...defaultProps}
        initialWorkloads={[canliSatir({ cluster: 'baska-cluster' })]}
        initialFetchedAt={Date.now() - 5_000}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // SECIM FAZINDA KALMALI. Olcut `Devam` dugmesinin YOKLUGU: "Kontrol et"
    // metni her iki fazda da gectigi icin fazi AYIRT ETMEZ.
    expect(screen.queryByText('Devam')).toBeNull();
    expect(screen.getByRole('button', { name: 'Kontrol et' })).toBeInTheDocument();
  });

  it('KD5 damga YOKSA yeniden KULLANILMAZ (`null` VE `undefined`)', async () => {
    // IKI DEGER DE SINANIR. `null`u TTL kontrolu de reddediyor (`Date.now() - null`
    // buyuk bir sayi), ama `undefined` icin `Date.now() - undefined` NaN eder ve
    // `NaN > TTL` FALSE doner — yani tip kontrolu olmadan damgasiz satirlar
    // SESSIZCE kabul edilirdi. Mutasyon turu bunu yakaladi: yalnizca `null`u
    // sinayan bekci, tip kontrolunun silinmesini GORMUYORDU.
    for (const damga of [null, undefined] as (number | null | undefined)[]) {
      taranmisKatalog();
      const { unmount } = render(
        <WorkloadStep
          {...defaultProps}
          // Geri alma yolunda uretilen sentetik satirlar: damga BILEREK yok,
          // cunku replica/HPA alanlari UYDURMA. Onlari canli sanip gostermek,
          // kullaniciyi bilmedigi bir islemi onaylamaya birakmak olurdu.
          initialWorkloads={[canliSatir({ source: 'mirror' })]}
          initialFetchedAt={damga}
        />
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.queryByText('Devam')).toBeNull();
      expect(screen.getByRole('button', { name: 'Kontrol et' })).toBeInTheDocument();
      unmount();
    }
  });

  it('KD6 devralinan sonucta DAMGA korunur ("su an alindi" denmez)', async () => {
    const damga = Date.now() - 90_000;
    const onSubmit = vi.fn();
    render(
      <WorkloadStep
        {...defaultProps}
        onSubmit={onSubmit}
        initial={['test-app']}
        initialWorkloads={[canliSatir()]}
        initialFetchedAt={damga}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // `initial` ZATEN secili getiriyor; ada tiklamak onu SECIMDEN CIKARIRDI.
    fireEvent.click(screen.getByText('Devam'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    // `Date.now()` YAZILMAMALI: onizlemedeki tazelik damgasi bunu soyluyor.
    expect(onSubmit.mock.calls[0][0].fetchedAt).toBe(damga);
  });
});

// ── KD7: KAYNAK DA TEMIZLENIYOR ─────────────────────────────────────────────
//
// KD3/KD4 davranissal savunmadir: adim bileseni yabanci satiri REDDEDER. Ama
// kaynagi kirli birakmak, o reddin TEK savunma hatti olmasi demekti — ve o hat
// cluster EKLENDIGINDE yetmiyor: eski satirlarin hepsi "kapsamda mi" kontrolunden
// GECER, yalnizca yeni cluster'in uygulamalari SESSIZCE eksik kalir. Bu yuzden
// sayfa, kapsam degistiginde kaynagi da bosaltir.
//
// BU BIR METIN BEKCISI ve oldugunu biliyoruz: `ScaleXPage` bu kutukte
// render edilmiyor (kendi testi yok). Yine de mutasyonla kanitlanabiliyor —
// temizlemeyi kaldirmak bu bekciyi kizartir.
describe('WorkloadStep - kaynak temizligi (PR-G)', () => {
  it('KD7 sayfa, namespace VE kapsam degisiminde onceki sonucu bosaltiyor', async () => {
    const src = await import('node:fs').then((fs) =>
      fs.readFileSync('src/components/scalex/ScaleXPage.tsx', 'utf8')
    );
    // NamespaceStep `onSubmit` blogu
    const nsBlok = src.slice(src.indexOf('<NamespaceStep'), src.indexOf("{step === 'workloads'"));
    expect(nsBlok).toMatch(/setWorkloads\(\[\]\)/);
    expect(nsBlok).toMatch(/setWorkloadsFetchedAt\(null\)/);
    // ScopeStep `onSubmit` blogu
    const scopeBlok = src.slice(src.indexOf('<ScopeStep'), src.indexOf('<NamespaceStep'));
    expect(scopeBlok).toMatch(/setWorkloads\(\[\]\)/);
    expect(scopeBlok).toMatch(/setWorkloadsFetchedAt\(null\)/);
  });
});
