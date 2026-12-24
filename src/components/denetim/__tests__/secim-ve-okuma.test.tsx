// @vitest-environment jsdom
// Denetim ekranlarının seçim ve okuma davranışı — her ekranda AYNI:
//   SO1 seçim değişince önceki seçimin geç gelen verisi ve hatası ekrana yazılmaz
//   SO2 yeni seçim yüklenirken inen CSV ekrandaki verinin adını taşır
//   SO3 okunamazsa seçim ekranda kalır; "Tekrar dene" seçili olanı okur, önceki seçime dönülebilir
//   SO4 seçimi olmayan ekranlar: okunamazsa sebep ve "Tekrar dene"; okununca hata kalkar
//   SO5 sütun süzgeci platforma aittir: platform değişince kalkar
import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({
  ocpCoverage: vi.fn(),
  ocpRouteCoverage: vi.fn(),
  initScripts: vi.fn(),
  appEnvs: vi.fn(),
  envanterSummary: vi.fn(),
  envanterPivot: vi.fn(),
  webApp: vi.fn(),
  webAppDns: vi.fn(),
  nginxApi: vi.fn(),
  nginxApiLocations: vi.fn(),
  nginxAudit: vi.fn(),
  nginxAuditAllowed: vi.fn(),
  nginxInventory: vi.fn()
}));
vi.mock('@/api/denetimApi', () => ({ denetimApi: api }));
const expose = vi.hoisted(() => ({ apis: vi.fn() }));
vi.mock('@/api/nginxExposeApi', () => ({ nginxExposeApi: expose }));
const calistirma = vi.hoisted(() => ({ getOcpRuntimeConfig: vi.fn() }));
vi.mock('@/api/logxV2Api', () => ({ logxV2Api: { admin: calistirma } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, canSee: () => true }) }));
const csv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadCsv: csv }));

import OcpRuntimeSettings from '@/components/admin/tabs/logxv2/OcpRuntimeSettings';
import DenetimPage from '@/components/DenetimPage';
import AppEnvs from '../AppEnvs';
import EnvanterMetrics from '../EnvanterMetrics';
import { NginxApiEnvanteri } from '../NginxApiEnvanteri';
import { NginxApiLocations } from '../NginxApiLocations';
import { NginxAudit } from '../NginxAudit';
import { NginxEnvanteri } from '../NginxEnvanteri';
import { NginxInternetExpose } from '../NginxInternetExpose';
import OcpRouteProd from '../OcpRouteProd';
import WebApp from '../WebApp';

const kume = { cluster: 'orocpprod1', apps: 1 };
const kapsam = (platform: string) => ({
  ok: true,
  platform,
  platforms: ['ark', 'kart'],
  clusters: ['orocpprod1'],
  envs: ['prod'],
  totalApplications: 1,
  completeCount: 0,
  skippedNoEnv: 0,
  patterns: [],
  envClusters: { prod: [kume, { cluster: 'orocpprod2', apps: 0 }] },
  rows: [
    {
      application: `${platform}-verisi`,
      key: platform,
      alt: 'taban',
      envs: { prod: [{ cluster: 'orocpprod1', namespace: 'taban-prod' }] },
      present: ['prod'],
      missing: ['test'],
      missingCount: 1
    }
  ]
});
const betikler = (root: string) => ({
  ok: true,
  root,
  roots: ['vhosting', 'vhosting8'],
  hosts: 1,
  scriptCount: 1,
  identicalHosts: 1,
  totalVariants: 1,
  customHosts: 0,
  missingColumns: [],
  hostRows: [],
  scripts: [
    {
      key: 'x',
      label: `${root}-verisi`,
      perServer: false,
      present: 1,
      missing: 0,
      missingHosts: [],
      variantCount: 1,
      majorityHash: 'a',
      majorityCount: 1,
      deviatingCount: 0,
      variants: []
    }
  ]
});
const KAYNAKLAR = [
  { key: 'mw', label: 'JBoss' },
  { key: 'was', label: 'WAS' }
];
const ortamlar = (source: string) => ({
  ok: true,
  source,
  label: source,
  sources: KAYNAKLAR,
  envs: ['PROD'],
  totalRows: 1,
  totalApps: 1,
  completeCount: 1,
  patterns: [],
  rows: [
    {
      base: `${source}-verisi`,
      envs: { PROD: { hosts: ['h1'], rows: 1 } },
      present: ['PROD'],
      missing: [],
      missingCount: 0
    }
  ],
  nonStandard: [],
  conflicts: [],
  outOfScopeEnvColumns: []
});
const ozet = (source: string) => ({
  ok: true,
  source,
  label: source,
  unit: 'sunucu',
  totals: { rows: 1, hosts: 1, apps: 1, numerics: [] },
  dims: [{ key: 'env', label: 'Ortam' }],
  products: [],
  distributions: { env: [{ value: `${source}-verisi`, count: 1, hosts: 1 }] }
});
const webApp = (source: string) => ({
  ok: true,
  source,
  label: source,
  sources: KAYNAKLAR,
  certMissing: false,
  total: 1,
  shown: 1,
  capped: false,
  matchedTotal: 0,
  matchSummary: [],
  tierSummary: [],
  rows: [
    {
      app: `${source}-verisi`,
      appHost: 'ORNAPP01',
      env: 'Production',
      domain: '',
      dnsBolge: null,
      tier: '3-tier',
      how: 'eşleşmedi',
      matched: false,
      nasil: [],
      web: [],
      webHostCandidate: '',
      vhostCountOnHost: 0
    }
  ]
});

/** Seçimli ekranlar: ilk seçim, diğeri, verisi, okunamadı başlığı, CSV adı (yoksa null). */
const EKRANLAR = [
  {
    ad: 'OpenShift kapsamı',
    ciz: <DenetimPage />,
    adres: '/denetim?tab=ocp',
    uc: api.ocpCoverage,
    veri: kapsam,
    secim: 'Platform',
    ilk: 'ark',
    diger: 'kart',
    baslik: 'OpenShift kapsamı okunamadı',
    csvAdi: 'ocp_kapsam_ark'
  },
  {
    ad: 'OpenShift route',
    ciz: <OcpRouteProd />,
    uc: api.ocpRouteCoverage,
    veri: kapsam,
    secim: 'Platform',
    ilk: 'ark',
    diger: 'kart',
    baslik: 'Route verisi okunamadı',
    csvAdi: 'ocp_route_prod_ark'
  },
  {
    ad: 'Init script sapması',
    ciz: <DenetimPage />,
    adres: '/denetim?tab=init',
    uc: api.initScripts,
    veri: betikler,
    secim: 'Kök dizin',
    ilk: 'vhosting',
    diger: 'vhosting8',
    baslik: /okunamadı/,
    csvAdi: 'init_script_sapma_vhosting'
  },
  {
    ad: 'Uygulama ortamları',
    ciz: <AppEnvs />,
    uc: api.appEnvs,
    veri: ortamlar,
    secim: 'Kaynak',
    ilk: 'mw',
    diger: 'was',
    baslik: 'Uygulama ortamları okunamadı',
    csvAdi: 'uygulama_ortamlari_mw'
  },
  {
    ad: 'Envanter metrikleri',
    ciz: <EnvanterMetrics />,
    uc: api.envanterSummary,
    veri: ozet,
    secim: 'Kaynak',
    ilk: 'hosts',
    diger: 'was',
    baslik: 'Envanter metrikleri okunamadı',
    csvAdi: null
  },
  {
    ad: 'Web-App ilişkisi',
    ciz: <WebApp />,
    uc: api.webApp,
    veri: webApp,
    secim: 'Kaynak',
    ilk: 'mw',
    diger: 'was',
    baslik: 'Web-App ilişkisi okunamadı',
    csvAdi: 'web_app_mw'
  }
];
type Ekran = (typeof EKRANLAR)[number];

const secici = (e: Ekran) => screen.getByLabelText(e.secim) as HTMLSelectElement;
const gorunur = (metin: string) => screen.queryAllByText(metin).length > 0;
const okunuyor = () => document.querySelector('.animate-spin') !== null;
const sec = (e: Ekran, deger: string) => fireEvent.change(secici(e), { target: { value: deger } });

/** Ekranı ilk seçimin verisiyle açar. */
async function ac(e: Ekran) {
  e.uc.mockResolvedValueOnce(e.veri(e.ilk));
  render(e.ciz, { initialEntries: [e.adres ?? '/'] });
  await waitFor(() => expect(gorunur(`${e.ilk}-verisi`)).toBe(true));
}
const cagri = (e: Ekran, n: number) => waitFor(() => expect(e.uc).toHaveBeenCalledTimes(n));

beforeEach(() => {
  for (const f of [...Object.values(api), expose.apis, calistirma.getOcpRuntimeConfig, csv]) {
    f.mockReset();
  }
  const bosEksen = { key: 'a', label: 'A', values: [] };
  api.envanterPivot.mockResolvedValue({ ok: true, x: bosEksen, y: bosEksen, cells: {}, total: 0 });
  api.webAppDns.mockResolvedValue({ ok: true, sonuc: {} });
  api.nginxAuditAllowed.mockResolvedValue({ ok: true, rows: [] });
});

describe.each(EKRANLAR)('$ad', (e) => {
  it.each(['veri', 'hata'])('SO1 önceki seçimin geç gelen yanıtı yazılmaz (%s)', async (tur) => {
    await ac(e);
    const eski = ertelenen();
    const yeni = ertelenen();
    e.uc.mockReturnValueOnce(eski.soz).mockReturnValueOnce(yeni.soz);
    sec(e, e.diger);
    await cagri(e, 2);
    sec(e, e.ilk);
    await cagri(e, 3);
    await act(async () => {
      if (tur === 'veri') {
        eski.coz(e.veri(e.diger));
      } else {
        eski.dusur(new Error('geç hata'));
      }
    });
    expect(gorunur(`${e.diger}-verisi`)).toBe(false);
    expect(gorunur('geç hata')).toBe(false);
    // Eski yanıt göstergeyi de kapatmaz: seçili olan hâlâ okunuyor.
    expect(okunuyor()).toBe(true);
    await act(async () => yeni.coz(e.veri(e.ilk)));
    expect(okunuyor()).toBe(false);
    expect(gorunur(`${e.ilk}-verisi`)).toBe(true);
    expect(secici(e).value).toBe(e.ilk);
  });

  it.skipIf(!e.csvAdi)('SO2 yüklenirken inen CSV ekrandaki verinin adını taşır', async () => {
    await ac(e);
    const yeni = ertelenen();
    e.uc.mockReturnValueOnce(yeni.soz);
    sec(e, e.diger);
    await cagri(e, 2);
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    expect(csv.mock.calls[0][0]).toBe(e.csvAdi);
    await act(async () => yeni.coz(e.veri(e.diger)));
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    expect(csv.mock.calls[1][0]).toBe(e.csvAdi?.replace(e.ilk, e.diger));
  });

  it('SO3 okunamazsa seçim kalır, tekrar denenir ve geri dönülür', async () => {
    await ac(e);
    e.uc.mockResolvedValueOnce({ ok: false, message: 'tablo kilitli' });
    sec(e, e.diger);
    const uyari = await screen.findByRole('alert');
    expect(within(uyari).getByText(e.baslik)).toBeTruthy();
    expect(within(uyari).getByText('tablo kilitli')).toBeTruthy();
    expect(gorunur(`${e.ilk}-verisi`)).toBe(false);
    expect(secici(e).value).toBe(e.diger);

    e.uc.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(within(uyari).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('ağ yok')).toBeTruthy();
    expect(e.uc.mock.lastCall?.[0]).toBe(e.diger);

    e.uc.mockResolvedValueOnce(e.veri(e.ilk));
    sec(e, e.ilk);
    await waitFor(() => expect(gorunur(`${e.ilk}-verisi`)).toBe(true));
    expect(screen.queryByText('ağ yok')).toBeNull();
  });
});

describe.each([
  { ...EKRANLAR[0], sutun: 'prod sütununa göre süz' },
  { ...EKRANLAR[1], sutun: 'orocpprod1 sütununa göre süz' }
])('$ad', (e) => {
  it('SO5 sütun süzgeci platform değişince kalkar', async () => {
    await ac(e);
    const suzgec = () => screen.getByLabelText(e.sutun) as HTMLSelectElement;
    fireEvent.change(suzgec(), { target: { value: 'yok' } });
    expect(suzgec().value).toBe('yok');
    expect(gorunur(`${e.ilk}-verisi`)).toBe(false);
    e.uc.mockResolvedValueOnce(e.veri(e.diger));
    sec(e, e.diger);
    await waitFor(() => expect(gorunur(`${e.diger}-verisi`)).toBe(true));
    expect(suzgec().value).toBe('');
  });
});

/** Seçimsiz ekranlar: okununca (kayıt yokken) ne yazdığı. */
const TEK_OKUMA = [
  {
    ad: 'Nginx API envanteri',
    ciz: <NginxApiEnvanteri />,
    uc: api.nginxApi,
    baslik: 'Nginx API envanteri okunamadı',
    yanit: { ok: true, scanDate: null, byConfig: [] },
    sonra: 'Henüz tarama kaydı yok'
  },
  {
    ad: 'Nginx API bazlı',
    ciz: <NginxApiLocations />,
    uc: api.nginxApiLocations,
    baslik: 'API listesi okunamadı',
    yanit: { ok: true, scanDate: null, rows: [] },
    sonra: 'Henüz tarama kaydı yok'
  },
  {
    ad: 'İnternete açma',
    ciz: <NginxInternetExpose />,
    uc: expose.apis,
    baslik: 'API listesi okunamadı',
    yanit: { ok: true, scanDate: null, rows: [] },
    sonra: 'Henüz tarama kaydı yok'
  },
  {
    ad: 'Nginx Audit',
    ciz: <NginxAudit />,
    uc: api.nginxAudit,
    baslik: 'Nginx Audit okunamadı',
    yanit: { ok: true, schemaReady: false, hosts: [] },
    sonra: 'Nginx Audit henüz açık değil'
  },
  {
    ad: 'Nginx envanteri',
    ciz: <NginxEnvanteri />,
    uc: api.nginxInventory,
    baslik: 'Envanter okunamadı',
    yanit: { ok: true, hosts: [], byService: [], totals: { hosts: 0 } },
    sonra: 'Henüz kayıt yok'
  }
];

describe.each(TEK_OKUMA)('$ad', (e) => {
  it('SO4 okunamazsa sebep ve "Tekrar dene"; okununca hata kalkar', async () => {
    e.uc.mockResolvedValueOnce({ ok: false, message: 'tablo kilitli' });
    render(e.ciz);
    const uyari = await screen.findByRole('alert');
    expect(within(uyari).getByText(e.baslik)).toBeTruthy();
    expect(within(uyari).getByText('tablo kilitli')).toBeTruthy();
    e.uc.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(within(uyari).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('ağ yok')).toBeTruthy();
    e.uc.mockResolvedValueOnce(e.yanit);
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText(e.sonra)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(e.uc).toHaveBeenCalledTimes(3);
  });
});

describe('OpenShift çalıştırma ayarları', () => {
  it('SO4 okunamazsa sebep ve "Tekrar dene"; okununca form açılır', async () => {
    calistirma.getOcpRuntimeConfig.mockRejectedValueOnce(new Error('ayar tablosu yok'));
    render(<OcpRuntimeSettings />);
    const uyari = await screen.findByRole('alert');
    expect(within(uyari).getByText('Çalıştırma ayarları okunamadı')).toBeTruthy();
    expect(within(uyari).getByText('ayar tablosu yok')).toBeTruthy();
    const config = {
      ocBinary: '',
      ocBinaryCandidates: ['/usr/bin/oc'],
      ocAsyncTimeout: 60,
      ocListTimeout: 60,
      ocLogTimeout: 60,
      defaultOcpUsername: ''
    };
    calistirma.getOcpRuntimeConfig.mockResolvedValueOnce({ config, defaults: config });
    fireEvent.click(within(uyari).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Namespace keşfi (sn)')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
