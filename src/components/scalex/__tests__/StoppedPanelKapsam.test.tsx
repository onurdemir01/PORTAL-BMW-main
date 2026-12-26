// src/components/scalex/__tests__/StoppedPanelKapsam.test.tsx
//
// "Şu an durdurulmuş" listesi EKRANDAKİ kapsama ait olmalı: panel kapsam seçilirken de açık durur.
//   SK1 önceki kapsamın geç gelen yanıtı (ve hatası) yeni kapsamın altına yazılmaz
//   SK2 yeni kapsam okunamazsa önceki kapsamın satırları geri gelmez, süren işlem yoklaması da getirmez
//   SK3 açılış okuması sürerken gelen sessiz tazeleme "yükleniyor"u askıda bırakmaz
//   SK4 kapsam değiştikten sonra biten tarama eski kapsamın listesini yazmaz
//   SK5 aynı kapsamda düşen yoklama kendiliğinden toparlanır
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';
import StoppedPanel from '@/components/scalex/StoppedPanel';
import type { ScaleXStoppedItem } from '@/api/scalexApi';

const api = vi.hoisted(() => ({ stopped: vi.fn(), discover: vi.fn(), discoverStatus: vi.fn() }));
vi.mock('@/api/scalexApi', () => ({ scalexApi: api }));
vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn(), jobs: [] })
}));

const YOKLAMA_MS = 20_000;
const liste = (appName: string, ek: Partial<ScaleXStoppedItem> = {}) => ({
  ok: true,
  items: [
    {
      id: 1,
      env: 'test',
      tenant: 'ark',
      clusterName: 'c1',
      namespace: 'ns-a',
      appName,
      workloadKind: 'Deployment',
      previousReplicas: 1,
      phase: 'scaled_down',
      stoppedBy: 'k1',
      stoppedAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      driftStatus: 'in_sync',
      ...ek
    } as ScaleXStoppedItem
  ]
});
const panel = (tenant: string, ek: Partial<React.ComponentProps<typeof StoppedPanel>> = {}) => (
  <StoppedPanel env="test" tenant={tenant} {...ek} />
);
const ilerlet = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.values(api).forEach((f) => f.mockReset());
});
afterEach(() => vi.useRealTimers());

describe('StoppedPanel kapsam', () => {
  it('SK1 önceki kapsamın geç gelen yanıtı ve hatası yeni kapsamın altına yazılmaz', async () => {
    const onSayim = vi.fn();
    for (const bitir of ['coz', 'dusur'] as const) {
      const eski = ertelenen();
      api.stopped.mockReturnValueOnce(eski.soz).mockResolvedValueOnce(liste('yeni-app'));
      const ekran = render(panel('ark', { onSayim }));
      await waitFor(() => expect(api.stopped).toHaveBeenLastCalledWith('test', 'ark'));
      ekran.rerender(panel('kart', { onSayim }));
      expect(await screen.findByText('yeni-app')).toBeTruthy();
      expect(api.stopped).toHaveBeenLastCalledWith('test', 'kart');
      onSayim.mockClear();
      await act(async () => {
        eski[bitir](bitir === 'coz' ? { ok: true, items: [] } : new Error('geç gelen hata'));
      });
      expect(screen.getByText('yeni-app')).toBeTruthy();
      expect(screen.queryByText(/geç gelen hata/)).toBeNull();
      expect(onSayim).not.toHaveBeenCalled();
      ekran.unmount();
    }
  });

  it('SK2 yeni kapsam okunamazsa önceki kapsamın satırları geri gelmez', async () => {
    const onSayim = vi.fn();
    api.stopped.mockResolvedValueOnce(liste('eski-app', { phase: 'restoring' }));
    const ekran = render(panel('ark', { onSayim }));
    expect(await screen.findByText('eski-app')).toBeTruthy();
    expect(onSayim).toHaveBeenLastCalledWith(1);
    const dusen = ertelenen();
    api.stopped.mockReturnValueOnce(dusen.soz);
    ekran.rerender(panel('kart', { onSayim }));
    await waitFor(() => expect(api.stopped).toHaveBeenLastCalledWith('test', 'kart'));
    // Okunurken başlıktaki sayı da önceki kapsamın değildir.
    expect(onSayim).toHaveBeenLastCalledWith(null);
    await act(async () => dusen.dusur(new Error('ağ koptu')));
    expect(
      await screen.findByText('Durdurulmuş uygulama listesi okunamadı: ağ koptu')
    ).toBeTruthy();
    api.stopped.mockClear();
    api.stopped.mockReturnValue(ertelenen().soz);
    await ilerlet(YOKLAMA_MS * 2);
    expect(api.stopped).not.toHaveBeenCalled();
    expect(screen.queryByText('eski-app')).toBeNull();
    api.stopped.mockResolvedValue(liste('yeni-app'));
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('yeni-app')).toBeTruthy();
    expect(screen.queryByText(/okunamadı/)).toBeNull();
  });

  it('SK3 açılış okuması sürerken gelen sessiz tazeleme "yükleniyor"u askıda bırakmaz', async () => {
    api.stopped.mockReturnValueOnce(ertelenen().soz).mockResolvedValueOnce(liste('app-1'));
    const ekran = render(panel('ark'));
    expect(await screen.findByText('Durdurulmuş uygulamalar yükleniyor…')).toBeTruthy();
    await waitFor(() => expect(api.stopped).toHaveBeenCalledTimes(1));
    ekran.rerender(panel('ark', { reloadKey: 1 }));
    expect(await screen.findByText('app-1')).toBeTruthy();
    expect(screen.queryByText('Durdurulmuş uygulamalar yükleniyor…')).toBeNull();
  });

  it('SK4 kapsam değiştikten sonra biten tarama eski kapsamın listesini yazmaz', async () => {
    api.stopped.mockResolvedValueOnce(liste('eski-app'));
    api.discover.mockResolvedValue({ ok: true, serverId: 1, jobId: 42, status: 'pending' });
    const durum = ertelenen();
    api.discoverStatus.mockReturnValue(durum.soz);
    const ekran = render(panel('ark'));
    fireEvent.click(await screen.findByRole('button', { name: /Durumu tazele/ }));
    await ilerlet(5000);
    expect(api.discoverStatus).toHaveBeenCalled();
    api.stopped.mockImplementation(async (_env: string, tenant: string) =>
      liste(tenant === 'kart' ? 'yeni-app' : 'eski-app')
    );
    ekran.rerender(panel('kart'));
    expect(await screen.findByText('yeni-app')).toBeTruthy();
    await act(async () => durum.coz({ ok: true, finished: true, failed: false }));
    expect(await screen.findByText(/sapma durumu güncellendi/)).toBeTruthy();
    expect(screen.getByText('yeni-app')).toBeTruthy();
    expect(screen.queryByText('eski-app')).toBeNull();
  });

  it('SK5 aynı kapsamda düşen yoklama sebebini yazar, sonraki yoklamada kendiliğinden toparlanır', async () => {
    api.stopped.mockResolvedValueOnce(liste('app-1', { phase: 'restoring' }));
    render(panel('ark'));
    expect(await screen.findByText('app-1')).toBeTruthy();
    api.stopped.mockResolvedValueOnce({ ok: false, message: 'veritabanı meşgul', items: [] });
    await ilerlet(YOKLAMA_MS);
    expect(
      await screen.findByText('Durdurulmuş uygulama listesi okunamadı: veritabanı meşgul')
    ).toBeTruthy();
    const bekleyen = ertelenen();
    api.stopped.mockReturnValueOnce(bekleyen.soz);
    await ilerlet(YOKLAMA_MS);
    // Okuma sürerken sebep ekrandan kalkmaz; liste ancak okununca döner.
    expect(screen.getByText(/veritabanı meşgul/)).toBeTruthy();
    await act(async () => bekleyen.coz(liste('app-2')));
    expect(await screen.findByText('app-2')).toBeTruthy();
    expect(screen.queryByText(/veritabanı meşgul/)).toBeNull();
  });
});
