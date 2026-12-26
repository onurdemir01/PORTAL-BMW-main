// @vitest-environment jsdom
// Crypto Hub — geç gelen yanıt başka ortamın / dosyanın altına yazılmaz.
//   GY1 ortam değişince önceki ortamın geç yanıtı ve hatası ekrana yazılmaz
//   GY2 tarama işi, kullanıcı başka ortama geçtikten sonra biterse o ortamın verisi okunmaz
//   GY3 iki ortam arasında doğrudan geçişte (tarayıcının geri tuşu) eski veri, hata ve plan penceresi kalmaz
//   GY4 config map: okuma sürerken başkası seçilemez; kayıt ekrandaki config map'e gider
//   GY5 eski sürümler: okuma sürerken dosya değişmez, sonra seçilen dosyanın yedekleri okunur
//   GY6 rollout: fark okunurken uygulanacak dosya değişmez
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({
  tenants: vi.fn(),
  actions: vi.fn(),
  overview: vi.fn(),
  rescan: vi.fn(),
  jobStatus: vi.fn()
}));
const ops = vi.hoisted(() => ({ run: vi.fn(), result: vi.fn() }));
vi.mock('@/api/cryptoHubApi', () => ({
  cryptoHubApi: api,
  cryptoOpsApi: ops,
  cryptoNodeApi: {}
}));
vi.mock('../NodePanel', () => ({ NodePanel: () => <div>NODE PANELI</div> }));
vi.mock('../CryptoHubSmartModal', () => ({ default: () => null }));
vi.mock('../PlanModal', () => ({
  PlanModal: (p: { tenantKey: string }) => <div>PLAN {p.tenantKey}</div>
}));
const is = vi.hoisted(() => ({ jobs: [] as never[], addJob: vi.fn() }));
vi.mock('@/contexts/JobTrackerContext', () => ({ useJobTracker: () => is }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'ali', role: 'User' } })
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));

import CryptoHubPage from '../CryptoHubPage';
import { ConfigMapsPanel } from '../ConfigMapsPanel';
import { RolloutApply } from '../RolloutApply';
import { ValuesHistory } from '../ValuesHistory';

const ortam = (key: string) => ({
  key,
  label: key.toUpperCase(),
  cluster: `ocp-${key}`,
  namespace: `${key}-ns`,
  production: false,
  open: true,
  ready: true
});
const UYGULAMALAR = [
  {
    app: 'wyden',
    label: 'Wyden',
    domains: [{ domain: 'core', label: 'Core', envs: [ortam('kart_test'), ortam('kart_qa')] }]
  }
];
const notlu = (metin: string) => ({
  ok: true,
  notes: [{ level: 'INFO', stage: 'tarama', message: metin }]
});

/** Tarayıcının geri / ileri tuşu gibi: seçim ekranına uğramadan ortam değiştirir. */
function Gecis() {
  const [, setParams] = useSearchParams();
  return (
    <button type="button" onClick={() => setParams({ t: 'kart_qa' })}>
      qa ortamına geç
    </button>
  );
}
function sayfa() {
  render(
    <MemoryRouter initialEntries={['/crypto-hub?t=kart_test']}>
      <CryptoHubPage />
      <Gecis />
    </MemoryRouter>
  );
}
const qayaGec = () => fireEvent.click(screen.getByText('qa ortamına geç'));

beforeEach(() => {
  for (const f of [...Object.values(api), ...Object.values(ops), ...Object.values(toast)]) {
    f.mockReset();
  }
  is.addJob.mockReset();
  api.tenants.mockResolvedValue({ ok: true, apps: UYGULAMALAR });
  api.actions.mockResolvedValue({ ok: true, actions: [] });
});

describe('Crypto Hub sayfası', () => {
  it.each(['veri', 'hata'])('GY1 önceki ortamın geç gelen yanıtı yazılmaz (%s)', async (tur) => {
    const test = ertelenen();
    const qa = ertelenen();
    api.overview.mockImplementation((k: string) => (k === 'kart_test' ? test.soz : qa.soz));
    sayfa();
    await waitFor(() => expect(api.overview).toHaveBeenCalledWith('kart_test', false));
    qayaGec();
    await waitFor(() => expect(api.overview).toHaveBeenCalledWith('kart_qa', false));
    await act(async () =>
      tur === 'veri' ? test.coz(notlu('test verisi')) : test.dusur(new Error('test okunamadı'))
    );
    // qa hâlâ okunuyor: test ortamının sonucu ne veri ne hata olarak görünür, yükleniyor kalır.
    expect(screen.queryByText(/test verisi|test okunamadı/)).toBeNull();
    expect(screen.getByText('Yükleniyor…')).toBeTruthy();
    await act(async () => qa.coz(notlu('qa verisi')));
    expect(await screen.findByText(/qa verisi/)).toBeTruthy();
    expect(screen.queryByText('Yükleniyor…')).toBeNull();
  });

  it('GY2 başka ortama geçildikten sonra biten tarama o ortamı okumaz', async () => {
    api.overview.mockImplementation(async (k: string) => notlu(`${k} verisi`));
    sayfa();
    await screen.findByText(/kart_test verisi/);
    api.rescan.mockResolvedValue({ ok: true, jobId: 7, awxServerId: 1 });
    fireEvent.click(screen.getByRole('button', { name: /tazele/ }));
    await waitFor(() => expect(is.addJob).toHaveBeenCalled());
    qayaGec();
    await screen.findByText(/kart_qa verisi/);
    api.jobStatus.mockResolvedValue({ ok: true, status: 'successful', output: '' });
    api.overview.mockClear();
    await act(async () => {
      await is.addJob.mock.calls[0][0].fetchStatus();
    });
    expect(api.overview).not.toHaveBeenCalled();
    expect(screen.getByText(/kart_qa verisi/)).toBeTruthy();
    expect(screen.queryByText(/kart_test verisi/)).toBeNull();
  });

  it('GY3 doğrudan geçişte eski veri ve açık plan penceresi kalmaz', async () => {
    api.actions.mockResolvedValue({
      ok: true,
      actions: [{ key: 'upgrade', label: 'Yükselt', hint: 'yeni sürüm', writes: true }]
    });
    const qa = ertelenen();
    api.overview.mockImplementation((k: string) =>
      k === 'kart_test' ? Promise.resolve(notlu('test verisi')) : qa.soz
    );
    sayfa();
    await screen.findByText(/test verisi/);
    fireEvent.click(await screen.findByText('Yükselt'));
    expect(screen.getByText('PLAN kart_test')).toBeTruthy();
    qayaGec();
    await waitFor(() => expect(api.overview).toHaveBeenCalledWith('kart_qa', false));
    expect(screen.queryByText(/test verisi/)).toBeNull();
    expect(screen.queryByText(/^PLAN/)).toBeNull();
    expect(screen.getByText('Yükleniyor…')).toBeTruthy();
    await act(async () => qa.coz(notlu('qa verisi')));
    expect(await screen.findByText(/qa verisi/)).toBeTruthy();
  });

  it('GY3b önceki ortamın okuma hatası yeni ortamda kalmaz', async () => {
    const qa = ertelenen();
    api.overview.mockImplementation((k: string) =>
      k === 'kart_test' ? Promise.reject(new Error('test okunamadı')) : qa.soz
    );
    sayfa();
    expect(await screen.findByText('test okunamadı')).toBeTruthy();
    expect(screen.queryByText('Yükleniyor…')).toBeNull();
    qayaGec();
    await waitFor(() => expect(api.overview).toHaveBeenCalledWith('kart_qa', false));
    expect(screen.queryByText('test okunamadı')).toBeNull();
    expect(screen.getByText('Yükleniyor…')).toBeTruthy();
    await act(async () => qa.coz(notlu('qa verisi')));
    expect(await screen.findByText(/qa verisi/)).toBeTruthy();
  });

  it('GY3c önceki ortamın hatası, yalnız node yetkisiyle açılan ortamda da kalmaz', async () => {
    const [app] = UYGULAMALAR;
    const envs = [ortam('kart_test'), { ...ortam('kart_qa'), nodeOnly: true }];
    api.tenants.mockResolvedValue({
      ok: true,
      apps: [{ ...app, app: 'metaco', domains: [{ ...app.domains[0], envs }] }]
    });
    api.overview.mockRejectedValue(new Error('test okunamadı'));
    sayfa();
    expect(await screen.findByText('test okunamadı')).toBeTruthy();
    qayaGec();
    expect(await screen.findByText('NODE PANELI')).toBeTruthy();
    expect(screen.queryByText('test okunamadı')).toBeNull();
    expect(api.overview).toHaveBeenCalledTimes(1);
  });
});

/** AWX işi hemen başlar; sonucu `sonuclar`daki sırayla, ertelenmişse testin istediği anda gelir. */
function isler(sonuclar: (object | Promise<object>)[]) {
  ops.run.mockResolvedValue({ ok: true, jobId: 5, awxServerId: 1 });
  ops.result.mockImplementation(async () => ({
    ok: true,
    status: 'successful',
    result: { results: [], errors: [], ...(await sonuclar.shift()) }
  }));
}
const kapaliMi = (el: HTMLElement) => (el as HTMLButtonElement).disabled;
const sonIstek = () => ops.run.mock.calls.at(-1)?.[0] as Record<string, unknown>;

describe('Crypto Hub işlem panelleri', () => {
  it("GY4 config map okunurken başkası seçilemez; kayıt ekrandaki config map'e gider", async () => {
    const ilkOkuma = ertelenen<object>();
    isler([
      {
        configMaps: [
          { name: 'kart-ayar', keys: 1 },
          { name: 'iban-ayar', keys: 1 }
        ]
      },
      ilkOkuma.soz,
      { configMapData: [{ key: 'SEVIYE', value: 'iban' }] }
    ]);
    render(<ConfigMapsPanel tenantKey="kart_test" tenantLabel="Kart" namespace="kart-ns" />);
    const satir = (ad: string) => screen.getByText(ad).closest('button') as HTMLElement;
    await screen.findByText('kart-ayar');
    await waitFor(() => expect(kapaliMi(satir('kart-ayar'))).toBe(false));

    fireEvent.click(satir('kart-ayar'));
    await waitFor(() => expect(ops.run).toHaveBeenCalledTimes(2));
    expect(kapaliMi(satir('iban-ayar'))).toBe(true);
    fireEvent.click(satir('iban-ayar'));
    expect(ops.run).toHaveBeenCalledTimes(2);

    await act(async () => ilkOkuma.coz({ configMapData: [{ key: 'SEVIYE', value: 'kart' }] }));
    expect(await screen.findByDisplayValue('kart')).toBeTruthy();
    fireEvent.click(satir('iban-ayar'));
    fireEvent.change(await screen.findByDisplayValue('iban'), { target: { value: 'yeni' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla ve çalıştır' }));
    await waitFor(() =>
      expect(sonIstek()).toMatchObject({
        action: 'configmap_put',
        cmName: 'iban-ayar',
        data: { SEVIYE: 'yeni' }
      })
    );
  });

  const DOSYALAR = [
    { path: '/v/1/a.yaml', label: 'a.yaml' },
    { path: '/v/1/b.yaml', label: 'b.yaml' }
  ];

  it('GY5 yedekler okunurken dosya değişmez; sonra seçilen dosyanın yedekleri okunur', async () => {
    const ilkOkuma = ertelenen<object>();
    isler([ilkOkuma.soz, { backups: [] }]);
    render(
      <ValuesHistory
        tenantKey="kart_test"
        tenantLabel="Kart"
        namespace="kart-ns"
        files={DOSYALAR}
      />
    );
    const secim = screen.getByRole('combobox') as HTMLSelectElement;
    await waitFor(() => expect(sonIstek()?.valuesPath).toBe('/v/1/a.yaml'));
    expect(secim.disabled).toBe(true);
    await act(async () => ilkOkuma.coz({ backups: [] }));
    await waitFor(() => expect(secim.disabled).toBe(false));
    fireEvent.change(secim, { target: { value: '/v/1/b.yaml' } });
    await waitFor(() => expect(sonIstek()?.valuesPath).toBe('/v/1/b.yaml'));
  });

  it('GY6 fark okunurken uygulanacak dosya değişmez', async () => {
    const fark = ertelenen<object>();
    isler([fark.soz]);
    render(
      <RolloutApply
        tenantKey="kart_test"
        tenantLabel="Kart"
        namespace="kart-ns"
        release="kart"
        running="1.5.19"
        files={DOSYALAR}
      />
    );
    const secim = screen.getByRole('combobox') as HTMLSelectElement;
    expect(secim.disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Farkı göster/ }));
    await waitFor(() => expect(sonIstek()?.action).toBe('values_diff'));
    expect(secim.disabled).toBe(true);
    await act(async () => fark.coz({}));
    await waitFor(() => expect(secim.disabled).toBe(false));
  });
});
