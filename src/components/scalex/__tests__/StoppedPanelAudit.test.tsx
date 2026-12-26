// src/components/scalex/__tests__/StoppedPanelAudit.test.tsx
//
// "Durumu tazele" SAPMA TARAMASI — DAVRANIS testleri (kaynak taramasi DEGIL).
//
// Uretimde yasanan (2026-09-17): kullanici ortam/platform SECMEDEN "Durumu tazele"ye
// basiyor, hicbir sey taranmiyor ve ekran yine de "Cluster'lar tarandi, sapma durumu
// guncellendi." yaziyor. Sebep: gruplar yalnizca `cluster|namespace` ile kuruluyor ve
// `discover`a BILESENE GECILEN (bos) `env`/`tenant` yollaniyordu; sunucu 400 donuyor,
// dongu `continue` ile sessizce yutuyordu.
//
// Bu testler `scalexApi.discover`in NE ILE cagrildigina ve ekranin NE YAZDIGINA bakar.
// Kaynak metnine bakan bir bekci, ayni hatanin baska bir yazimla geri gelmesini
// kaciracakti.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, act, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';
import StoppedPanel from '@/components/scalex/StoppedPanel';
import type { ScaleXStoppedItem } from '@/api/scalexApi';

const mockStopped = vi.hoisted(() => vi.fn());
const mockDiscover = vi.hoisted(() => vi.fn());
const mockDiscoverStatus = vi.hoisted(() => vi.fn());

vi.mock('@/api/scalexApi', () => ({
  scalexApi: {
    stopped: mockStopped,
    discover: mockDiscover,
    discoverStatus: mockDiscoverStatus,
    restoreAll: vi.fn()
  }
}));

vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn(), jobs: [] })
}));

function makeItem(over: Partial<ScaleXStoppedItem> = {}): ScaleXStoppedItem {
  return {
    id: 1,
    env: 'test',
    tenant: 'ark',
    clusterName: 'orocptest1',
    namespace: 'ark-server-push-test',
    appName: 'server-push-reg-ch-v0',
    workloadKind: 'DeploymentConfig',
    previousReplicas: 1,
    phase: 'scaled_down',
    stoppedBy: 'svcac',
    stoppedAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
    driftStatus: 'in_sync',
    ...over
  } as ScaleXStoppedItem;
}

function listOf(items: ScaleXStoppedItem[]) {
  return { ok: true, items, hiddenCount: 0, hiddenByOwnership: 0, truncated: false };
}

async function clickRefresh() {
  const btn = await screen.findByRole('button', { name: /Durumu tazele/i });
  await act(async () => {
    fireEvent.click(btn);
  });
}

describe('StoppedPanel sapma taramasi', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockStopped.mockReset();
    mockDiscover.mockReset();
    mockDiscoverStatus.mockReset();
    mockDiscoverStatus.mockResolvedValue({ ok: true, finished: true, failed: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // SA1 — ASIL HATA. Panel `env`/`tenant` PROP'U BOS (kapsam secilmemis) iken
  // acilir; tarama yine de satirin KENDI kapsamiyla kosmali.
  it('SA1 kapsam secilmeden de satirin kendi env/tenant degeriyle tarar', async () => {
    mockStopped.mockResolvedValue(listOf([makeItem()]));
    mockDiscover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/server-push-reg-ch-v0/);
    await clickRefresh();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(mockDiscover).toHaveBeenCalledTimes(1);
    const [scope, mode] = mockDiscover.mock.calls[0];
    expect(mode).toBe('state');
    // Bos string GECMEMELI — sunucu `resolveScope` ile 400 doner.
    expect(scope.env).toBe('test');
    expect(scope.tenant).toBe('ark');
    expect(scope.namespace).toBe('ark-server-push-test');
    expect(scope.clusters).toEqual(['orocptest1']);
  });

  // SA2 — AYNI cluster/namespace, FARKLI kapsam IKI AYRI IS olmali. Eski anahtar
  // (`cluster|namespace`) bunlari tek gruba katlar ve birinin kapsami otekine
  // uygulanirdi.
  it('SA2 ayni cluster/namespace farkli env/tenant ise iki ayri kesif kosar', async () => {
    mockStopped.mockResolvedValue(
      listOf([
        makeItem({ id: 1, env: 'test', tenant: 'ark' }),
        makeItem({ id: 2, env: 'prod', tenant: 'ark', appName: 'baska-app' })
      ])
    );
    mockDiscover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/baska-app/);
    await clickRefresh();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });

    expect(mockDiscover).toHaveBeenCalledTimes(2);
    const envs = mockDiscover.mock.calls.map((c) => c[0].env).sort();
    expect(envs).toEqual(['prod', 'test']);
  });

  // SA3 — HICBIR SEY TARANMADIYSA "tarandi" DEME. Bugunku yalanin yerine gecen satir.
  it('SA3 tum kesifler basarisizsa hata yazar, "tarandi" DEMEZ', async () => {
    mockStopped.mockResolvedValue(listOf([makeItem()]));
    mockDiscover.mockResolvedValue({ ok: false, message: 'env ve tenant zorunlu.' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/server-push-reg-ch-v0/);
    await clickRefresh();

    await waitFor(() => {
      expect(screen.getByText(/Hiçbir kapsam taranamadı/)).toBeTruthy();
    });
    expect(screen.queryByText(/tarandı, sapma durumu güncellendi/)).toBeNull();
  });

  // SA4 — KISMI BASARI ADIYLA SOYLENIR. Sessizce yutmak bu ekranin gizlememesi
  // gereken seyi gizlemekti.
  it('SA4 bir kapsam taranamazsa adiyla birlikte bildirilir', async () => {
    mockStopped.mockResolvedValue(
      listOf([
        makeItem({ id: 1, env: 'test', tenant: 'ark' }),
        makeItem({ id: 2, env: 'prod', tenant: 'ark', appName: 'baska-app' })
      ])
    );
    mockDiscover
      .mockResolvedValueOnce({ ok: true, serverId: 1, jobId: 42, status: 'pending' })
      .mockResolvedValueOnce({ ok: false, message: 'yetkiniz yok' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/baska-app/);
    await clickRefresh();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });

    await waitFor(() => {
      expect(screen.getByText(/Taranamayanlar:.*yetkiniz yok/)).toBeTruthy();
    });
  });

  // SA5 — TAVAN. Her grup bir AWX isi; kapsamsiz liste 500 satira kadar gelebilir.
  // Tavan asilinca tarama HIC baslamamali (sessizce kirpmak yalani geri getirirdi).
  //
  // KAPSAM ARTIK (ortam, tenant, CLUSTER): namespace'ler tek iste gonderiliyor.
  // Bu yuzden tavani asmak icin CLUSTER cesitlendiriliyor — eskiden namespace
  // cesitlendirmek yetiyordu ve o hal artik TEK is demek.
  it('SA5 kapsam (is) sayisi tavani asarsa HIC kesif baslatmaz', async () => {
    const many = Array.from({ length: 13 }, (_, i) =>
      makeItem({ id: i + 1, clusterName: `orocptest${i}`, appName: `app-${i}` })
    );
    mockStopped.mockResolvedValue(listOf(many));
    mockDiscover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/app-0/);
    await clickRefresh();

    await waitFor(() => {
      expect(screen.getByText(/Tarama başlatılmadı/)).toBeTruthy();
    });
    expect(mockDiscover).not.toHaveBeenCalled();
  });

  // ── SA6: AYNI CLUSTER'IN NAMESPACE'LERI TEK ISTE ──────────────────────────
  //
  // OLCULEN TABAN: AWX sabit maliyeti (kuyruk + SSH + `oc login`) IS BASINA
  // odenir. Uc namespace uc ayri is demekti ve `oc` cagrilarini sifira indirsen
  // bile ~18 sn taban kaliyordu.
  it('SA6 ayni cluster`in UC namespace`i TEK iste taranir', async () => {
    mockStopped.mockResolvedValue(
      listOf([
        makeItem({ id: 1, namespace: 'ns-a', appName: 'app-a' }),
        makeItem({ id: 2, namespace: 'ns-b', appName: 'app-b' }),
        makeItem({ id: 3, namespace: 'ns-c', appName: 'app-c' })
      ])
    );
    mockDiscover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });
    mockDiscoverStatus.mockResolvedValue({ ok: true, finished: true, status: 'successful' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/app-a/);
    await clickRefresh();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });

    expect(mockDiscover).toHaveBeenCalledTimes(1);
    const kapsam = mockDiscover.mock.calls[0][0];
    // `namespace` TEKIL KALIYOR ve listenin ILKIDIR: sunucu onu boyle bekliyor.
    expect(kapsam.namespace).toBe('ns-a');
    expect([...kapsam.namespaces].sort()).toEqual(['ns-a', 'ns-b', 'ns-c']);
    expect(mockDiscover.mock.calls[0][1]).toBe('state');
  });

  // ── SA7: NAMESPACE TAVANI ─────────────────────────────────────────────────
  //
  // Is sayisi tavani, namespace'ler tek iste gonderilmeye baslayinca GEVSEDI:
  // ayni cluster'in kac namespace'i olursa olsun tek is sayiliyor. Is SURESI ise
  // namespace sayisiyla buyuyor — 300 namespace'lik tek bir is, tavanin
  // engellemek istedigi seyin ta kendisi.
  it('SA7 namespace sayisi tavani asarsa HIC kesif baslatmaz', async () => {
    const many = Array.from({ length: 61 }, (_, i) =>
      makeItem({ id: i + 1, namespace: `ns-${i}`, appName: `app-${i}` })
    );
    mockStopped.mockResolvedValue(listOf(many));
    mockDiscover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });

    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/app-0/);
    await clickRefresh();

    await waitFor(() => {
      expect(screen.getByText(/Tarama başlatılmadı/)).toBeTruthy();
    });
    expect(mockDiscover).not.toHaveBeenCalled();
  });

  // ── SA8: NAMESPACE TAVANI ADMIN AYARINDAN (2026-10-14) ────────────────────
  //
  // Tavan ekranda sabit 60'ti; sunucu hic uygulamiyordu. Artik Admin > Sistem
  // `SCALEX_MAX_AUDIT_NAMESPACES`; sayfa /config'ten okuyup prop olarak verir ve sunucu
  // ayni tavani tek istekte uygular. Ekran admin'in sayisini soyler, 60'i degil.
  it('SA8 namespace tavani prop (admin ayari) ile gelir; metin o sayiyi soyler', async () => {
    const uc = Array.from({ length: 3 }, (_, i) =>
      makeItem({ id: i + 1, namespace: `ns-${i}`, appName: `app-${i}` })
    );
    mockStopped.mockResolvedValue(listOf(uc));
    mockDiscover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });

    const { unmount } = render(<StoppedPanel env="" tenant="" maxAuditNamespaces={2} />);
    await screen.findByText(/app-0/);
    await clickRefresh();
    await waitFor(() => {
      expect(screen.getByText(/Bu listede 3 namespace var \(sınır 2\)/)).toBeTruthy();
    });
    expect(mockDiscover).not.toHaveBeenCalled();
    unmount();

    // Tavan 3 iken ayni liste taranir (tek is).
    render(<StoppedPanel env="" tenant="" maxAuditNamespaces={3} />);
    await screen.findByText(/app-0/);
    await clickRefresh();
    await waitFor(() => expect(mockDiscover).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/sınır 60/)).toBeNull();
  });
  // ── SA9 / SA10: KAPSAMLAR AYNI ANDA, SONUC ADIYLA (2026-12-10) ────────────
  //
  // Uretim: kapsamlar sirayla baslayip 60 sn yoklaniyordu; sonuc yalniz bu yoklamayla isleniyordu ve "hep ayni
  // cluster" taraniyor gibi gorunuyordu. Artik en cok 3 kapsam ayni anda baslar ve her kapsamin sonucu ayri satirda.
  it('SA9 farkli cluster lar ayni anda (en cok 3) baslar; her kapsamin sonucu adiyla yazilir', async () => {
    const dort = ['c1', 'c2', 'c3', 'c4'].map((c, i) =>
      makeItem({ id: i + 1, clusterName: c, appName: `app-${c}` })
    );
    mockStopped.mockResolvedValue(listOf(dort));
    let ucan = 0;
    let enCok = 0;
    const bekleyenler: Array<() => void> = [];
    mockDiscover.mockImplementation(async (scope: { clusters: string[] }) => {
      ucan += 1;
      enCok = Math.max(enCok, ucan);
      await new Promise<void>((r) => bekleyenler.push(r));
      ucan -= 1;
      if (scope.clusters[0] === 'c4') {
        return { ok: false, message: 'cluster katalogda yok' };
      }
      return {
        ok: true,
        serverId: 1,
        jobId: 100 + Number(scope.clusters[0].slice(1)),
        status: 'pending'
      };
    });
    render(<StoppedPanel env="" tenant="" />);
    await screen.findByText(/app-c1/);
    await clickRefresh();
    await waitFor(() => expect(mockDiscover).toHaveBeenCalledTimes(3));
    expect(enCok).toBe(3);
    for (let i = 0; i < 4; i += 1) {
      await waitFor(() => expect(bekleyenler.length).toBeGreaterThan(0), { timeout: 5000 });
      await act(async () => {
        bekleyenler.shift()?.();
        await vi.advanceTimersByTimeAsync(1500);
      });
    }
    const liste = await screen.findByTestId('scalex-kapsam-sonuclari');
    await waitFor(() => {
      expect(liste.textContent).toContain('test/ark c1: 1 namespace — tarandı (AWX #101)');
      expect(liste.textContent).toContain('test/ark c3: 1 namespace — tarandı (AWX #103)');
      expect(liste.textContent).toContain(
        'test/ark c4: 1 namespace — taranamadı: cluster katalogda yok'
      );
    });
    expect(mockDiscover.mock.calls.map((c) => c[0].clusters[0]).sort()).toEqual([
      'c1',
      'c2',
      'c3',
      'c4'
    ]);
  });

  it('SA10 sapma satiri son taramanin zamanini soyler', async () => {
    mockStopped.mockResolvedValue(
      listOf([
        makeItem({
          driftStatus: 'missing_on_cluster',
          lastSeenAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString()
        })
      ])
    );
    render(<StoppedPanel env="" tenant="" />);
    const metin = await screen.findByText(/geri alma bilgisi kayıp/);
    expect(metin.textContent).toMatch(/son tarama/);
  });
});
