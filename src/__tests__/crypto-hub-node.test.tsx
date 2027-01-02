// src/__tests__/crypto-hub-node.test.tsx — Crypto Hub > "Indexer / Node" ekranı (2026-11-02).
//
//   U1 liste: gruplar, rozetler, bekleyen bant, kapalı "Değiştir" + title; yalnız-okuma kullanıcı;
//      node-only kullanıcıda YALNIZ İşlemler'deki node kartı ve /overview ÇAĞRILMAZ (D5)
//   U2 sihirbaz: rol başına değer kutusu (sır password, autocomplete/spellcheck kapalı), anlık biçim
//      doğrulaması, maskeli önizleme, boş rol uyarısı + onay kutusu, aynı-değer uyarısı; tutarsızlık
//      onayı; gerekçe sınırı; production ad yazdırma; "İptal"; sunucu reddinde doğru adıma dönüş;
//      değer tarayıcı deposuna / console'a yazılmaz
//   U3 takip: Smart durum adı aynen + son tarih; kapalı durum metni + sonuç tablosu; Ankara önerisi
//      yalnız metaco_das_prod'da, kapalıysa düğme kapalı; Ankara bağlantısı sihirbazı aynı grupla
//      açar ve esTalepId gönderir (D4)
//   U4 yapı: her tablo overflow-x-auto içinde; yeni dosyalarda sabit renk yok
//   U7 Smart kapalı test yolu: sihirbaz ve takip metinleri, çift gönderim, belirsiz launch, bayat mod
//   U8 Smart Onayı penceresi: yalnız Admin (Picker dahil), kaynak göstergesi, kapatma onayı, token,
//      önizleme, kayıt sonrası /nodes yenileme, bayat pencere; kapalıyken okumaz, yeniden açılış sıfırlar
//   U9 OCO (D8): Gerekçe adımında zorunlu alan, doğrulama, pencere özeti, engel metinleri, sunucu reddinde
//      adıma dönüş; takipte "Onaylandı, pencere bekleniyor"; Smart penceresinde "Test ortamlarında OCO iste";
//      pencere kararı doğrulama anının saatiyle verilir, pencere açıkken saat yenilenir
//   U10 tıkla-göster (2026-12-10): düğme yalnız `acilabilir` grupta; Göster -> düz değer (açılamayan
//      env durum metniyle); Gizle ve 60 sn -> değer DOM'dan kalkar; değer storage / console'a
//      yazılmaz; sunucu reddi metni; gösterim kapalıysa neden notu
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { act, render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CryptoNodesResponse,
  NodeDep,
  NodeEnv,
  NodeGrup,
  NodeSonuc,
  NodeTalepOzet
} from '@/api/cryptoHubApi';

const kimlik = vi.hoisted(() => ({ rol: 'User' }));
const m = vi.hoisted(() => ({
  nodes: vi.fn(),
  read: vi.fn(),
  readStatus: vi.fn(),
  change: vi.fn(),
  changeDetail: vi.fn(),
  smartOnizle: vi.fn(),
  smartAyar: vi.fn(),
  smartAyarKaydet: vi.fn(),
  smartAyarOnizle: vi.fn(),
  reveal: vi.fn(),
  flowMeta: vi.fn(),
  ocoValidate: vi.fn(),
  tenants: vi.fn(),
  actions: vi.fn(),
  overview: vi.fn(),
  takip: vi.fn()
}));
vi.mock('@/api/cryptoHubApi', () => ({
  cryptoNodeApi: {
    nodes: m.nodes,
    read: m.read,
    readStatus: m.readStatus,
    change: m.change,
    changeDetail: m.changeDetail,
    smartOnizle: m.smartOnizle,
    smartAyar: m.smartAyar,
    smartAyarKaydet: m.smartAyarKaydet,
    smartAyarOnizle: m.smartAyarOnizle,
    reveal: m.reveal
  },
  cryptoHubApi: {
    tenants: m.tenants,
    actions: m.actions,
    overview: m.overview,
    rescan: vi.fn(),
    plan: vi.fn(),
    jobStatus: vi.fn()
  },
  cryptoOpsApi: { run: vi.fn(), result: vi.fn(), valuesApply: vi.fn() }
}));
vi.mock('@/components/opsx/useOnaySonrasiTakip', () => ({
  useOnaySonrasiTakip: (...a: unknown[]) => m.takip(...a)
}));
vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn(), jobs: [] })
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'ali', role: kimlik.rol } })
}));
vi.mock('@/api/ansibleApi', () => ({
  ansibleApi: { smartFlowMetadata: m.flowMeta, ocoValidate: m.ocoValidate }
}));

import { NodePanel } from '@/components/crypto_hub/NodePanel';
import { NodeTakip } from '@/components/crypto_hub/NodeTakip';
import CryptoHubPage from '@/components/crypto_hub/CryptoHubPage';
import CryptoHubSmartModal from '@/components/crypto_hub/CryptoHubSmartModal';
import { METIN, bekleyenMetni, sonucMetni } from '@/components/crypto_hub/nodeOrtak';
import { fmtDateTime } from '@/utils/datetime';
import { ertelenen } from '@/test/ertelenen';
import { sahteSir } from '@/test/sahteSir';

const UIS = 'uis:evm-ethereum-mainnet';
const DOT = 'eski:polkadot-assethub';
const H = (c: string) => c.repeat(64);
const sha = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');
// Sizinti nobetcisi deger her kosuda uretilir (repoda sabit sir yok).
const SIR = sahteSir('SIRSIR');
// Canlı değerler (ekran yalnız maskeli + sha görür) ve kullanıcının yazacağı yeni değer.
const VA = 'https://eth-a.example.net/v3/KEYA';
const VB = 'https://eth-b.example.net/v3/KEYB';
const YENI = `https://eth-c.node.invalid/v3/${SIR}`;
const YENI_MASKE = 'https://eth-c.node.invalid/****';
const RPC_ETIKET = 'rpc — URL (http, https, ws, wss)';

const dep = (ad: string, bilesen: NodeDep['bilesen'], ek: Partial<NodeDep> = {}): NodeDep => ({
  ad,
  bilesen,
  durum: 'running',
  istenen: 1,
  hazir: 1,
  gitops: 'hayir',
  nodeBagli: true,
  ...ek
});
const env = (deployment: string, ek: Partial<NodeEnv> = {}): NodeEnv => ({
  deployment,
  container: 'app',
  env: 'ETH_INDEXER_NODE_URI',
  rol: 'rpc',
  kaynak: 'literal',
  maskeli: 'https://eth-a.example.net/****',
  sha: sha(VA),
  helm: 'hayir',
  ...ek
});
const AD = 'hmz-harmonize-uis-adapter-evm-ethereum-mainnet';
const IX = 'hmz-harmonize-uis-indexer-evm-ethereum-mainnet';
const API = 'hmz-harmonize-uis-api-evm-ethereum-mainnet';

function uisGrup(ek: Partial<NodeGrup> = {}): NodeGrup {
  const a = dep(AD, 'adapter');
  const api = dep(API, 'api', { nodeBagli: false });
  const ix = dep(IX, 'indexer');
  return {
    id: UIS,
    tur: 'uis',
    baslik: 'evm-ethereum-mainnet',
    kilit: 'uis-evm-ethereum-mainnet',
    bilesenler: { adapter: a, api, indexer: ix, processor: null },
    deploymentlar: [a, api, ix],
    roller: [{ rol: 'rpc', envler: ['ETH_INDEXER_NODE_URI'], bicim: 'url' }],
    envler: [env(AD), env(IX)],
    mevcutNode: { maskeli: { rpc: 'https://eth-a.example.net/****' } },
    tutarsiz: false,
    olculemedi: false,
    referans: false,
    gitops: false,
    durdurulmus: [],
    bekleyen: null,
    degistirilebilir: true,
    engel: null,
    okumaBekleniyor: false,
    ...ek
  };
}
function eskiGrup(ek: Partial<NodeGrup> = {}): NodeGrup {
  const d = dep('hmz-harmonize-ethereum-mainnet', null, { gitops: 'evet' });
  return {
    ...uisGrup(),
    id: 'eski:ethereum-mainnet',
    tur: 'eski',
    baslik: 'ethereum-mainnet',
    kilit: 'eski-ethereum-mainnet',
    bilesenler: null,
    deploymentlar: [d],
    envler: [env(d.ad)],
    gitops: true,
    degistirilebilir: false,
    engel:
      "Bu deployment'lar GitOps (Argo CD) sahipli ya da sahiplik ölçülemedi — Portal değiştirmez.",
    ...ek
  };
}
/** Eski tip, iki rollü (url + sır) grup: polkadot. */
function dotGrup(ek: Partial<NodeGrup> = {}): NodeGrup {
  const d = dep('hmz-harmonize-substrate-polkadot-assethub', null);
  return {
    ...uisGrup(),
    id: DOT,
    tur: 'eski',
    baslik: 'substrate-polkadot-assethub',
    kilit: 'eski-substrate-polkadot-assethub',
    bilesenler: null,
    deploymentlar: [d],
    roller: [
      { rol: 'auth', envler: ['SIDECAR_AUTH_VALUE'], bicim: 'sir' },
      { rol: 'url', envler: ['SIDECAR_URL'], bicim: 'url' }
    ],
    envler: [
      env(d.ad, {
        container: 'sidecar',
        env: 'SIDECAR_AUTH_VALUE',
        rol: 'auth',
        maskeli: '****',
        sha: sha('eski-sir')
      }),
      env(d.ad, {
        container: 'sidecar',
        env: 'SIDECAR_URL',
        rol: 'url',
        maskeli: 'https://dot.example.net/****',
        sha: sha('https://dot.example.net/x')
      })
    ],
    mevcutNode: { maskeli: { auth: '****', url: 'https://dot.example.net/****' } },
    ...ek
  };
}
function yanit(ek: Partial<CryptoNodesResponse> = {}, kiraciEk = {}): CryptoNodesResponse {
  return {
    ok: true,
    tenant: {
      key: 'metaco_das_test',
      label: 'Test',
      lokasyon: 'İstanbul',
      cluster: 'clqa1',
      namespace: 'das-metaco-test',
      production: false,
      nodeAcik: true,
      esKiraci: null,
      ...kiraciEk
    },
    yetki: { okuma: true, talep: true, admin: false },
    tarama: { scanDate: '2026-11-02T08:00:00Z', eski: false },
    okuma: {
      durum: 'taze',
      at: '2026-11-02T09:55:00Z',
      username: 'veli',
      jobId: 11,
      awxServerId: 1,
      eksik: false,
      araclar: { stdinEnv: 'var', patchFile: 'var' }
    },
    gruplar: [uisGrup(), eskiGrup()],
    gecmis: [],
    ...ek
  };
}
const talep = (ek: Partial<NodeTalepOzet> = {}): NodeTalepOzet => ({
  talepId: 42,
  tenantKey: 'metaco_das_test',
  grup: UIS,
  grupBaslik: 'evm-ethereum-mainnet',
  lokasyon: 'İstanbul',
  eskiOzet: 'rpc=https://eth-a.example.net/****',
  yeniOzet: 'rpc=https://eth-c.node.invalid/****',
  hedefler: [AD, IX],
  username: 'ali',
  durum: 'BEKLIYOR',
  sonucKod: null,
  smartTicketId: 900,
  externalTicketId: 'SR-555',
  awxServerId: null,
  awxJobId: null,
  esTalepId: null,
  createdAt: '2026-11-02T10:00:00Z',
  kapandiAt: null,
  ...ek
});

beforeEach(() => {
  for (const f of Object.values(m)) {
    f.mockReset();
  }
  m.takip.mockReturnValue({
    talepSonu: null,
    sifirla: vi.fn(),
    sonDurum: null,
    sonDurumAlindiMs: null
  });
  m.changeDetail.mockResolvedValue({ ok: true, talep: talep(), sonuc: null });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const kart = (id: string) => document.querySelector(`[data-grup="${id}"]`) as HTMLElement;
const degistir = (id: string) =>
  within(kart(id)).getByRole('button', { name: /Değiştir/ }) as HTMLButtonElement;

// ── U1 ───────────────────────────────────────────────────────────────────────────────
describe('U1 liste', () => {
  it('gruplar, bileşen sütunları, maskeli node ve engel rozetleri', async () => {
    m.nodes.mockResolvedValue(yanit());
    render(<NodePanel tenantKey="metaco_das_test" />);
    expect(await screen.findByText('Indexer / Node bağlantıları')).toBeTruthy();
    expect(screen.getByText("Yeni tip indexer'lar (uis)")).toBeTruthy();
    expect(screen.getByText("Eski tip indexer'lar")).toBeTruthy();
    const u = within(kart(UIS));
    expect(u.getByText('bu ağda yok')).toBeTruthy();
    expect(u.getByText('node bağlantısı yok')).toBeTruthy();
    expect(
      u.getByText("Tüm bileşenler aynı node'a bağlı: rpc: https://eth-a.example.net/****")
    ).toBeTruthy();
    expect(u.getByText('Yeni tip')).toBeTruthy();
    expect(degistir(UIS).disabled).toBe(false);
    const e = within(kart('eski:ethereum-mainnet'));
    expect(e.getByText('GitOps sahipli — Portal değiştirmez')).toBeTruthy();
    expect(e.getByText('Eski tip')).toBeTruthy();
    const d = degistir('eski:ethereum-mainnet');
    expect(d.disabled).toBe(true);
    expect(d.title).toMatch(/GitOps \(Argo CD\) sahipli/);
  });

  it('bekleyen talep: bant metni ve kapalı Değiştir; banda tıklayınca takip açılır', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        gruplar: [
          uisGrup({
            bekleyen: {
              talepId: 42,
              externalTicketId: 'SR-555',
              username: 'ali',
              createdAt: '2026-11-02T10:00:00Z',
              durum: 'BEKLIYOR'
            }
          })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" />);
    const bant = await screen.findByText(/^Onay bekleyen değişiklik: Smart #SR-555 — ali, /);
    expect(degistir(UIS).disabled).toBe(true);
    expect(degistir(UIS).title).toMatch(/^Onay bekleyen değişiklik: Smart #SR-555/);
    fireEvent.click(bant);
    expect(await screen.findByText(/Talep takibi — Smart #SR-555/)).toBeTruthy();
    await waitFor(() => expect(m.changeDetail).toHaveBeenCalledWith(42));
  });

  it('yalnız okuma yetkisi: bilgi bandı ve Değiştir kapalı (title yetki metni)', async () => {
    m.nodes.mockResolvedValue(yanit({ yetki: { okuma: true, talep: false, admin: false } }));
    render(<NodePanel tenantKey="metaco_das_test" />);
    expect(
      await screen.findByText('Talep açma yetkiniz yok — yalnız görüntüleyebilirsiniz.')
    ).toBeTruthy();
    expect(degistir(UIS).disabled).toBe(true);
    expect(degistir(UIS).title).toBe('Talep açma yetkiniz yok — yalnız görüntüleyebilirsiniz.');
  });

  it('okunamayan node bilgisi: sebep ve "Tekrar dene"', async () => {
    const yeniden = ertelenen();
    m.nodes
      .mockResolvedValueOnce({ ok: false, message: 'Okuma kaydı kilitli.' })
      .mockReturnValueOnce(yeniden.soz);
    render(<NodePanel tenantKey="metaco_das_test" />);
    const kutu = await screen.findByTestId('node-bilgisi-hatasi');
    expect(kutu.textContent).toMatch(/Node bilgisi okunamadı.*Okuma kaydı kilitli\./);
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    // Yeniden okunurken önceki hata ekranda kalmaz.
    expect(screen.queryByTestId('node-bilgisi-hatasi')).toBeNull();
    await act(async () => yeniden.coz(yanit()));
    expect(await screen.findByText('Talep yok')).toBeTruthy();
    expect(screen.queryByTestId('node-bilgisi-hatasi')).toBeNull();
  });

  it('okunamayan talepler: "Talep yok" denmez, Değiştir doğru sebeple kapalı; tekrar denenir', async () => {
    const engel = 'Açık talepler okunamadı; yeni talep açılamaz.';
    m.nodes
      .mockResolvedValueOnce(
        yanit({
          gecmisOkunamadi: true,
          gruplar: [uisGrup({ degistirilebilir: false, engel })]
        })
      )
      .mockResolvedValueOnce(yanit());
    render(<NodePanel tenantKey="metaco_das_test" />);
    const kutu = await screen.findByTestId('node-talepleri-hatasi');
    expect(kutu.textContent).toMatch(/Talepler okunamadı.*yeni talep açılamaz/);
    expect(screen.queryByText('Talep yok')).toBeNull();
    expect(screen.queryByText(/Talep açma yetkiniz yok/)).toBeNull();
    expect(degistir(UIS).disabled).toBe(true);
    expect(degistir(UIS).title).toBe(engel);
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Talep yok')).toBeTruthy();
    expect(screen.queryByTestId('node-talepleri-hatasi')).toBeNull();
    expect(degistir(UIS).disabled).toBe(false);
  });

  it('production salt görüntüleme: veri yüklenir, salt okunur bandı, Değiştir kapalı, yetki bandı yok', async () => {
    m.nodes.mockResolvedValue(
      yanit(
        { yetki: { okuma: true, talep: false, admin: false } },
        { key: 'metaco_das_prod', production: true, nodeAcik: false }
      )
    );
    render(<NodePanel tenantKey="metaco_das_prod" />);
    expect(
      await screen.findByText(
        'Production salt görüntüleme: değerler maskeli gösterilir ("Değerleri göster" ile açılır, denetime yazılır); bu ortamda değişiklik talebi açılamaz.'
      )
    ).toBeTruthy();
    expect(m.nodes).toHaveBeenCalled();
    expect(degistir(UIS).disabled).toBe(true);
    expect(
      screen.queryByText(
        'Bu ortamda node değişikliği şimdilik kapalı (ilk aşamada yalnız test ortamları).'
      )
    ).toBeNull();
    expect(
      screen.queryByText('Talep açma yetkiniz yok — yalnız görüntüleyebilirsiniz.')
    ).toBeNull();
  });

  it('ortam kapalı (nodeOpen=false): istek atılmaz, kapalı metni', async () => {
    render(<NodePanel tenantKey="metaco_das_prod" nodeAcik={false} />);
    expect(
      screen.getByText(
        'Bu ortamda node değişikliği şimdilik kapalı (ilk aşamada yalnız test ortamları).'
      )
    ).toBeTruthy();
    await Promise.resolve();
    expect(m.nodes).not.toHaveBeenCalled();
  });

  it('okuma yokken eski bölüm okuma çağrısı gösterir', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        okuma: {
          durum: 'yok',
          at: null,
          username: null,
          jobId: null,
          awxServerId: null,
          eksik: false,
          araclar: null
        },
        gruplar: [uisGrup({ envler: [], mevcutNode: null, okumaBekleniyor: true })]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" />);
    expect(
      await screen.findByText("Eski tip grupları görmek için mevcut node'ları okuyun.")
    ).toBeTruthy();
    expect(screen.getAllByText('Henüz okunmadı').length).toBeGreaterThan(0);
  });

  const STOP = { key: 'stop', label: 'Durdur', hint: 'x', writes: true };

  function sayfa(
    env: Record<string, unknown>,
    url: string,
    app = 'metaco',
    actions: unknown[] = []
  ) {
    m.tenants.mockResolvedValue({
      ok: true,
      apps: [
        {
          app,
          label: 'Metaco',
          domains: [
            {
              domain: 'das',
              label: 'DAS',
              envs: [
                {
                  key: 'metaco_das_test',
                  env: 'test',
                  label: 'Test',
                  production: false,
                  cluster: 'clqa1',
                  namespace: 'das-metaco-test',
                  ready: true,
                  open: true,
                  ...env
                }
              ]
            }
          ]
        }
      ]
    });
    m.actions.mockResolvedValue({ ok: true, actions });
    m.overview.mockResolvedValue({
      ok: true,
      components: [],
      summary: { total: 0, running: 0, stopped: 0, degraded: 0 }
    });
    m.nodes.mockResolvedValue(yanit());
    return render(
      <MemoryRouter initialEntries={[url]}>
        <CryptoHubPage />
      </MemoryRouter>
    );
  }
  const navDugmeleri = () =>
    Array.from(document.querySelectorAll('nav button')).map((b) => b.textContent?.trim());

  const nodeKarti = () => screen.getByRole('button', { name: /Indexer \/ Node değişimi/ });

  it('node-only kullanıcı: YALNIZ node kartı, sekme çubuğu yok, /overview çağrılmaz, tarama düğmesi yok', async () => {
    sayfa({ nodeOnly: true, nodeOpen: true }, '/crypto-hub?t=metaco_das_test', 'metaco', [STOP]);
    expect(await screen.findByText('Indexer / Node bağlantıları')).toBeTruthy();
    await waitFor(() => expect(m.actions).toHaveBeenCalled());
    await act(async () => {});
    expect(document.querySelector('nav')).toBeNull();
    expect(screen.queryByText('Durdur')).toBeNull();
    expect(nodeKarti().getAttribute('aria-pressed')).toBe('true');
    expect(m.overview).not.toHaveBeenCalled();
    expect(screen.queryByText(/Taramayı/)).toBeNull();
  });

  it('Metaco kullanıcısı ?s=node: dört sekme, node kartı açık, overview de yüklenir', async () => {
    sayfa({}, '/crypto-hub?t=metaco_das_test&s=node');
    expect(await screen.findByText('Indexer / Node bağlantıları')).toBeTruthy();
    expect(navDugmeleri()).toEqual(['Durum', 'Podlar', 'Sürümler', 'Config Map']);
    expect(nodeKarti().getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(m.overview).toHaveBeenCalled());
  });

  it('Wyden: işlem kartları durur, node kartı yok', async () => {
    sayfa({}, '/crypto-hub?t=metaco_das_test', 'wyden', [STOP]);
    expect(await screen.findByText('Durdur')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Indexer \/ Node değişimi/ })).toBeNull();
  });

  it('Metaco kullanıcısı: İşlemler kartı node görünümünü açar, sekme geri döndürür', async () => {
    sayfa({}, '/crypto-hub?t=metaco_das_test');
    await waitFor(() => expect(m.overview).toHaveBeenCalled());
    const kart = await screen.findByRole('button', { name: /Indexer \/ Node değişimi/ });
    expect(kart.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText('Indexer / Node bağlantıları')).toBeNull();
    fireEvent.click(kart);
    expect(await screen.findByText('Indexer / Node bağlantıları')).toBeTruthy();
    expect(nodeKarti().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Durum' }));
    await waitFor(() => expect(screen.queryByText('Indexer / Node bağlantıları')).toBeNull());
    expect(nodeKarti().getAttribute('aria-pressed')).toBe('false');
  });
});

// ── U2 ───────────────────────────────────────────────────────────────────────────────
const btn = (ad: string) => screen.getByRole('button', { name: ad }) as HTMLButtonElement;
async function sihirbazAc(r: CryptoNodesResponse, id = UIS) {
  m.nodes.mockResolvedValue(r);
  render(<NodePanel tenantKey={r.tenant!.key} takipAralikMs={20} />);
  await screen.findByText('Indexer / Node bağlantıları');
  fireEvent.click(degistir(id));
}

const OCO_NO = '22502813';
const iso = (dk: number) => new Date(Date.now() + dk * 60000).toISOString();
/** OCO doğrulama yanıtı; dakikalar şimdiden. */
const ocoYanit = (basDk: number, sonDk: number) => ({
  ok: true,
  oco: {
    ocoNumber: OCO_NO,
    subject: 'Node geçişi',
    startText: '06.11.2026 18:00:00',
    endText: '06.11.2026 22:00:00',
    windowStartText: '06.11.2026 18:00:00',
    windowEndText: '06.11.2026 22:00:00',
    windowStartIso: iso(basDk),
    windowEndIso: iso(sonDk),
    equal: false,
    phase: basDk > 0 ? 'before' : 'inside'
  }
});
/** Gerekçe adımında numarayı yazıp doğrular. */
async function ocoGir(y = ocoYanit(-10, 240)) {
  m.ocoValidate.mockResolvedValue(y);
  fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: OCO_NO } });
  fireEvent.click(screen.getByRole('button', { name: 'Doğrula' }));
  await screen.findByText(/^Pencere: /);
}

/** "Yeni node" adımında rolün kutusuna yazar. */
const yaz = (etiket: string, deger: string) =>
  fireEvent.change(screen.getByLabelText(etiket), { target: { value: deger } });

describe('U2 sihirbaz', () => {
  it('rol başına kutu: anlık biçim hatası, maskeli önizleme, boş rol uyarısı; "İptal" var', async () => {
    await sihirbazAc(yanit());
    expect(screen.getByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
    expect(screen.getByText('Şu anki değer (maskeli)')).toBeTruthy();
    expect(btn('İptal')).toBeTruthy();
    fireEvent.click(btn('İleri'));
    expect(screen.getByText('Yeni node değerleri')).toBeTruthy();
    expect(screen.getByText('Env: ETH_INDEXER_NODE_URI')).toBeTruthy();
    const kutu = screen.getByLabelText(RPC_ETIKET) as HTMLInputElement;
    expect(kutu.type).toBe('text');
    expect(kutu.getAttribute('autocomplete')).toBe('off');
    expect(kutu.getAttribute('spellcheck')).toBe('false');
    expect(kutu.getAttribute('maxlength')).toBeNull();
    // Boş: not + uyarı + onay kutusu; İleri kapalı.
    expect(screen.getByText('Boş — env değişkeni boş değere yazılır.')).toBeTruthy();
    expect(
      screen.getByText(
        "rpc boş bırakıldı: env değişkeni BOŞ değere yazılır, uygulama node'suz kalabilir."
      )
    ).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
    // Hatalı: role=alert, sunucuyla aynı kural.
    yaz(RPC_ETIKET, 'https://x.invalid/a b');
    expect(screen.getByRole('alert').textContent).toMatch(
      /^URL http:\/\/, https:\/\/, ws:\/\/ ya da wss:\/\//
    );
    expect(btn('İleri').disabled).toBe(true);
    yaz(RPC_ETIKET, 'HTTPS://x.invalid');
    expect(screen.getByRole('alert')).toBeTruthy();
    yaz(RPC_ETIKET, 'https://x.invalid/ü');
    expect(screen.getByRole('alert').textContent).toMatch(/^Yalnız yazdırılabilir ASCII/);
    // Geçerli: maskeli önizleme; ham değer metin olarak hiçbir yerde yok.
    yaz(RPC_ETIKET, YENI);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(`Smart'ta böyle görünecek: ${YENI_MASKE}`)).toBeTruthy();
    expect(screen.queryByText(/boş bırakıldı/)).toBeNull();
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    expect(document.body.textContent).not.toContain(SIR);
    for (const el of Array.from(document.querySelectorAll('[title]'))) {
      expect(el.getAttribute('title'), 'değer title niteliğine girdi').not.toContain(SIR);
    }
    fireEvent.click(btn('İptal'));
    expect(screen.queryByText('Node değişikliği — evm-ethereum-mainnet')).toBeNull();
  });

  it('test ortamı: tutarsızlık onayı, gerekçe, onay adımında maskeli değer; gövde yeni/bosOnay; depo ve console temiz', async () => {
    const ls = vi.spyOn(Storage.prototype, 'setItem');
    const konsol = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) =>
      vi.spyOn(console, k)
    );
    m.change.mockResolvedValue({
      ok: true,
      pendingApproval: true,
      ticketId: 900,
      externalTicketId: 'SR-555',
      talepId: 42,
      onayZamanAsimiDk: 1440
    });
    // Gerçek tutarsızlık: adapter B'de, indexer A'da.
    const tutarsizEnv = [
      env(AD, { sha: sha(VB), maskeli: 'https://eth-b.example.net/****' }),
      env(IX)
    ];
    await sihirbazAc(yanit({ gruplar: [uisGrup({ tutarsiz: true, envler: tutarsizEnv })] }));
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    const etki = screen.getByText("Şu deployment'lar yeniden başlatılacak (her biri tek rollout):");
    const liste = etki.parentElement?.querySelector('ul') as HTMLElement;
    expect(within(liste).getByText(AD)).toBeTruthy();
    expect(within(liste).getByText(IX)).toBeTruthy();
    expect(within(liste).queryByText(API)).toBeNull();
    expect(btn('İleri').disabled).toBe(true);
    fireEvent.click(
      screen.getByLabelText(
        "Seçilen bileşenler şu an farklı node'lara bağlı; hepsini seçilen node'a getirmeyi onaylıyorum."
      )
    );
    expect(btn('İleri').disabled).toBe(false);
    fireEvent.click(btn('İleri'));
    const g = screen.getByLabelText('Gerekçe (10–500 karakter)');
    fireEvent.change(g, { target: { value: '123456789' } });
    expect(screen.getByText('9/500')).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
    fireEvent.change(g, { target: { value: 'Sağlayıcı A kesintide' } });
    expect(btn('İleri').disabled).toBe(false);
    fireEvent.click(btn('İleri'));
    expect(screen.getByText(`Yeni değer (maskeli): rpc: ${YENI_MASKE}`)).toBeTruthy();
    expect(btn('Talep aç').disabled).toBe(true);
    expect(screen.queryByLabelText(/Onaylamak için grup adını yazın/)).toBeNull();
    fireEvent.click(
      screen.getByLabelText(
        'Smart talebi açılacağını ve onaydan sonra değişikliğin otomatik uygulanacağını anlıyorum.'
      )
    );
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    const govde = m.change.mock.calls[0][0];
    expect(govde).toEqual({
      tenant: 'metaco_das_test',
      grup: UIS,
      yeni: { rpc: YENI },
      bosOnay: false,
      gerekce: 'Sağlayıcı A kesintide',
      bilesenler: [AD, IX],
      tutarsizlikOnay: true
    });
    expect('nodeId' in govde).toBe(false);
    expect(await screen.findByText(/^Smart talebi açıldı \(kayıt no: SR-555\)\./)).toBeTruthy();
    expect(screen.queryByText('Node değişikliği — evm-ethereum-mainnet')).toBeNull();
    // Değer tarayıcı deposuna ve console'a hiç yazılmadı.
    for (const c of ls.mock.calls) {
      expect(JSON.stringify(c)).not.toContain(SIR);
    }
    for (const k of konsol) {
      for (const c of k.mock.calls) {
        expect(JSON.stringify(c)).not.toContain(SIR);
      }
    }
    expect(document.body.textContent).not.toContain(SIR);
  });

  it('sır rolü password; boş rol onay kutusu olmadan geçilmez; Etki adımında uyarı tekrar; gövde bosOnay true', async () => {
    m.change.mockResolvedValue({
      ok: true,
      ticketId: 901,
      externalTicketId: 'SR-560',
      talepId: 47
    });
    await sihirbazAc(yanit({ gruplar: [uisGrup(), dotGrup()] }), DOT);
    fireEvent.click(btn('İleri'));
    const sir = screen.getByLabelText('auth — gizli değer') as HTMLInputElement;
    expect(sir.type).toBe('password');
    expect(sir.getAttribute('autocomplete')).toBe('off');
    expect(sir.getAttribute('spellcheck')).toBe('false');
    yaz('auth — gizli değer', ` ${SIR}`);
    expect(screen.getByRole('alert').textContent).toBe('Başta ve sonda boşluk olamaz.');
    yaz('auth — gizli değer', `Bearer ${SIR}`);
    expect(screen.getByText("Smart'ta böyle görünecek: ****")).toBeTruthy();
    // url boş: uyarı + onay kutusu.
    expect(
      screen.getByText(
        "url boş bırakıldı: env değişkeni BOŞ değere yazılır, uygulama node'suz kalabilir."
      )
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getByLabelText('Boş değerle yazılmasını onaylıyorum (iş birimi onaylı).')
      ).toBeTruthy()
    );
    expect(btn('İleri').disabled).toBe(true);
    fireEvent.click(
      screen.getByLabelText('Boş değerle yazılmasını onaylıyorum (iş birimi onaylı).')
    );
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    // Onay ROL LİSTESİNE bağlı: url doldurulup auth boşaltılınca kutu düşer, İleri kapanır.
    yaz('url — URL (http, https, ws, wss)', 'https://dot.node.invalid');
    yaz('auth — gizli değer', '');
    expect(
      screen.getByText(
        "auth boş bırakıldı: env değişkeni BOŞ değere yazılır, uygulama node'suz kalabilir."
      )
    ).toBeTruthy();
    const kutu2 = screen.getByLabelText(
      'Boş değerle yazılmasını onaylıyorum (iş birimi onaylı).'
    ) as HTMLInputElement;
    expect(kutu2.checked, 'başka rolün boş onayı yeni boş role taşındı').toBe(false);
    expect(btn('İleri').disabled).toBe(true);
    // Geri: url boş, auth dolu -> eski liste; onay yine kendiliğinden gelmez (yeniden işaretlenir).
    yaz('url — URL (http, https, ws, wss)', '');
    yaz('auth — gizli değer', `Bearer ${SIR}`);
    fireEvent.click(
      screen.getByLabelText('Boş değerle yazılmasını onaylıyorum (iş birimi onaylı).')
    );
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    // Erişilebilirlik: kutu env ipucuna ve durum satırına bağlı.
    const url = screen.getByLabelText('url — URL (http, https, ws, wss)') as HTMLInputElement;
    const bagli = (url.getAttribute('aria-describedby') || '')
      .split(' ')
      .map((x) => document.getElementById(x)?.textContent);
    expect(bagli).toEqual(['Env: SIDECAR_URL', 'Boş — env değişkeni boş değere yazılır.']);
    fireEvent.click(btn('İleri'));
    expect(
      screen.getByText(
        "url boş bırakıldı: env değişkeni BOŞ değere yazılır, uygulama node'suz kalabilir."
      )
    ).toBeTruthy();
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'Sidecar url kaldırılıyor' }
    });
    fireEvent.click(btn('İleri'));
    expect(screen.getByText('Yeni değer (maskeli): auth: ****; url: (bos)')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0]).toMatchObject({
      grup: DOT,
      yeni: { auth: `Bearer ${SIR}`, url: '' },
      bosOnay: true
    });
    expect(document.body.textContent).not.toContain(SIR);
  });

  it('production: grup adını AYNEN yazdırır (parça yetmez); Ankara uyarısı; onayMetni gönderilir', async () => {
    m.change.mockResolvedValue({
      ok: true,
      ticketId: 900,
      externalTicketId: 'SR-556',
      talepId: 43
    });
    await sihirbazAc(
      yanit({}, { key: 'metaco_das_prod', production: true, esKiraci: 'metaco_das_prod_ank' })
    );
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    expect(
      screen.getByText(
        'Ankara (metaco_das_prod_ank) bu talepte değiştirilmez; talep açıldıktan sonra ayrıca önerilir.'
      )
    ).toBeTruthy();
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'Planlı sağlayıcı geçişi' }
    });
    expect(btn('İleri').disabled, 'production OCO olmadan ilerledi').toBe(true);
    await ocoGir();
    fireEvent.click(btn('İleri'));
    const yazi = screen.getByLabelText(`Onaylamak için grup adını yazın: ${UIS}`);
    fireEvent.change(yazi, { target: { value: 'evm-ethereum-mainnet' } });
    expect(btn('Talep aç').disabled).toBe(true);
    fireEvent.change(yazi, { target: { value: UIS + 'x' } });
    expect(btn('Talep aç').disabled).toBe(true);
    fireEvent.change(yazi, { target: { value: UIS } });
    expect(btn('Talep aç').disabled).toBe(false);
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0]).toMatchObject({
      tenant: 'metaco_das_prod',
      onayMetni: UIS,
      yeni: { rpc: YENI },
      ocoNumber: OCO_NO
    });
  });

  async function sonaKadar(r: CryptoNodesResponse) {
    await sihirbazAc(r);
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'x'.repeat(12) }
    });
    fireEvent.click(btn('İleri'));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn('Talep aç'));
  }

  it('sunucu reddi mesajı sihirbazda gösterilir, sihirbaz açık kalır', async () => {
    m.change.mockResolvedValue({
      ok: false,
      blocked: 'node_bekleyen_talep',
      message: 'Bu grup için açık bir talep var (Smart #SR-1). Sonuçlanmadan yeni talep açılamaz.'
    });
    await sonaKadar(yanit());
    expect(await screen.findByText(/Bu grup için açık bir talep var \(Smart #SR-1\)/)).toBeTruthy();
    expect(screen.getByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
  });

  it('ağ hatası: geçit metni aynen; diğer hatada gövde önizlemesi değil sabit metin', async () => {
    const gecit = Object.assign(new Error('Portal şu an yeniden başlatılıyor (HTTP 502).'), {
      gatewayUnavailable: true
    });
    m.change.mockRejectedValueOnce(gecit);
    await sonaKadar(yanit());
    expect(await screen.findByText('Portal şu an yeniden başlatılıyor (HTTP 502).')).toBeTruthy();
    m.change.mockRejectedValueOnce(new Error(`Sunucu beklenmeyen bir yanıt döndü [${YENI}]`));
    fireEvent.click(btn('Talep aç'));
    expect(await screen.findByText('Talep açılamadı (bağlantı hatası).')).toBeTruthy();
    expect(document.body.textContent).not.toContain(YENI);
  });

  it('sunucunun çevrilmiş reddi (nginxRed) mesajıyla görünür; bağlantı hatası denmez', async () => {
    const mesaj = 'Crypto Hub Smart ayarı eksik: yönetici düzeltmeli.';
    m.change.mockRejectedValueOnce(
      Object.assign(new Error(mesaj), { status: 503, nginxRed: true })
    );
    await sonaKadar(yanit());
    expect(await screen.findByText(mesaj)).toBeTruthy();
    expect(screen.queryByText('Talep açılamadı (bağlantı hatası).')).toBeNull();
    expect(screen.getByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
  });

  it.each([
    [
      'node_deger_bicim',
      { rol: 'rpc', neden: 'url', message: 'Geçersiz değer (rpc): url.' },
      /^rpc: URL http:\/\//
    ],
    [
      'node_ayni_node',
      { message: 'Girilen değer seçilen bileşenlerde zaten kullanımda — değişiklik yok.' },
      /zaten kullanımda/
    ],
    [
      'node_bos_onay',
      { message: 'Boş bırakılan rol var; boş değerle yazılması ayrıca onaylanmalı.' },
      /^Boş bırakılan rol var/
    ]
  ])('sunucu %s derse "Yeni node" adımına döner ve nedeni söyler', async (blocked, ek, metin) => {
    m.change.mockResolvedValue({ ok: false, blocked, ...ek });
    await sonaKadar(yanit());
    await waitFor(() => expect(screen.getByLabelText(RPC_ETIKET)).toBeTruthy());
    expect(screen.getByText(metin)).toBeTruthy();
    expect((screen.getByLabelText(RPC_ETIKET) as HTMLInputElement).value).toBe(YENI);
  });

  it('okuma bayat: Değiştir okumayı başlatır, okuma bitince grup değiştirilemezse engel metniyle kapanır', async () => {
    const bayat = yanit({
      okuma: { ...yanit().okuma!, durum: 'bayat' },
      gruplar: [uisGrup({ degistirilebilir: false, engel: 'okuma bayat' })]
    });
    m.read.mockResolvedValue({ ok: true, jobId: 77, awxServerId: 1, devam: false });
    m.readStatus.mockResolvedValue({ ok: true, status: 'successful', bitti: true });
    m.nodes.mockResolvedValueOnce(bayat).mockResolvedValueOnce(
      yanit({
        gruplar: [
          uisGrup({
            degistirilebilir: false,
            referans: true,
            engel: 'Grupta Secret/ConfigMap referanslı env var — Portal bu sürümde değiştirmez.'
          })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" okumaAralikMs={10} />);
    await screen.findByText('Indexer / Node bağlantıları');
    expect(screen.getByText('10 dakikadan eski — değişiklik öncesi yeniden okunur')).toBeTruthy();
    expect(degistir(UIS).disabled).toBe(false);
    fireEvent.click(degistir(UIS));
    expect(screen.getByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
    expect(screen.getAllByText('Mevcut değerler okunuyor (~1 dk)…').length).toBeGreaterThan(0);
    expect(btn('İleri').disabled).toBe(true);
    await waitFor(() => expect(m.read).toHaveBeenCalledWith('metaco_das_test'));
    await waitFor(() => expect(m.readStatus).toHaveBeenCalledWith(1, 77));
    expect(
      await screen.findByText(
        'Grupta Secret/ConfigMap referanslı env var — Portal bu sürümde değiştirmez.'
      )
    ).toBeTruthy();
    expect(screen.queryByText('Node değişikliği — evm-ethereum-mainnet')).toBeNull();
    expect(m.nodes).toHaveBeenCalledTimes(2);
  });
});

// ── U3 ───────────────────────────────────────────────────────────────────────────────
describe('U3 takip', () => {
  it('onay bekliyor: Smart durum adı aynen + son tarih', async () => {
    m.takip.mockReturnValue({
      talepSonu: null,
      sifirla: vi.fn(),
      sonDurum: {
        ok: true,
        status: 'PENDING',
        smartStateName: 'Yönetici Onayı Bekliyor',
        deadline: '2026-11-03T10:00:00Z',
        serverNow: '2026-11-02T10:00:00Z'
      },
      sonDurumAlindiMs: Date.now()
    });
    render(<NodeTakip tenantKey="metaco_das_test" talepId={42} onKapat={vi.fn()} aralikMs={20} />);
    expect(await screen.findByText(/Onay bekliyor \(Yönetici Onayı Bekliyor\)/)).toBeTruthy();
    expect(screen.getByText(/^Son tarih: (23|24) sa/)).toBeTruthy();
    await waitFor(() => expect(m.takip).toHaveBeenCalledWith(900, expect.any(Function)));
  });

  it('kanca henüz yanıt vermediyse Smart durumu talep yanıtından (smart.statusName + sonTarih)', async () => {
    const sonTarih = new Date(Date.now() + 5 * 3600000 + 30 * 60000).toISOString();
    m.changeDetail.mockResolvedValue({
      ok: true,
      talep: talep(),
      smart: { status: 'PENDING', statusName: 'Onay Bekliyor', sonTarih, hata: null }
    });
    render(<NodeTakip tenantKey="metaco_das_test" talepId={42} onKapat={vi.fn()} aralikMs={20} />);
    expect(await screen.findByText(/Onay bekliyor \(Onay Bekliyor\)/)).toBeTruthy();
    expect(screen.getByText(/^Son tarih: 5 sa (29|30) dk$/)).toBeTruthy();
  });

  it('BASARILI: sonuç metni ve sonuç tablosu; liste yenilenir', async () => {
    const yenile = vi.fn();
    m.changeDetail.mockResolvedValue({
      ok: true,
      // Sunucu (node.cjs talepOzeti) sonucu talep satırının İÇİNDE verir.
      talep: talep({
        durum: 'BASARILI',
        sonucKod: '-',
        kapandiAt: '2026-11-02T11:00:00Z',
        sonuc: {
          sum: { sonuc: 'ok', planSha: H('c'), talepId: '42', kod: '-' },
          degisiklikler: [
            {
              deployment: AD,
              container: 'app',
              env: 'ETH_INDEXER_NODE_URI',
              eski: 'https://eth-a.example.net/****',
              yeni: 'https://eth-b.example.net/****',
              durum: 'yazildi'
            }
          ],
          rollout: [{ deployment: AD, durum: 'ok', sureSn: 42 }],
          verify: [{ deployment: AD, container: 'app', env: 'ETH_INDEXER_NODE_URI', durum: 'ok' }],
          rollback: [],
          yedek: [],
          hatalar: []
        }
      })
    });
    render(
      <NodeTakip
        tenantKey="metaco_das_test"
        talepId={42}
        onKapat={vi.fn()}
        onDegisti={yenile}
        aralikMs={20}
      />
    );
    expect(await screen.findByText("Tamamlandı — env yazıldı, pod'lar hazır.")).toBeTruthy();
    for (const b of [
      'Bileşen',
      'Kap',
      'Env',
      'Eski',
      'Yeni',
      'Yazıldı',
      'Rollout',
      'Geri okuma',
      'Durum'
    ]) {
      expect(screen.getByRole('columnheader', { name: b })).toBeTruthy();
    }
    expect(screen.getByText('ok (42 sn)')).toBeTruthy();
    expect(yenile).toHaveBeenCalledTimes(1);
  });

  it('GERI_ALINDI ROLLOUT ve OLCULEMEDI metinleri', async () => {
    m.changeDetail.mockResolvedValue({
      ok: true,
      talep: talep({ durum: 'GERI_ALINDI', sonucKod: 'ROLLOUT', kapandiAt: 'x' }),
      sonuc: null
    });
    const { unmount } = render(
      <NodeTakip tenantKey="metaco_das_test" talepId={42} onKapat={vi.fn()} />
    );
    expect(
      await screen.findByText("Geri alındı — rollout zamanında bitmedi. Eski node'a dönüldü.")
    ).toBeTruthy();
    unmount();
    m.changeDetail.mockResolvedValue({
      ok: true,
      talep: talep({ durum: 'OLCULEMEDI', kapandiAt: 'x' }),
      sonuc: null
    });
    render(<NodeTakip tenantKey="metaco_das_test" talepId={42} onKapat={vi.fn()} />);
    expect(
      await screen.findByText("Durum bilinmiyor — sonuç satırı gelmedi. Mevcut node'ları okuyun.")
    ).toBeTruthy();
  });

  const oneri = (acik: boolean) => ({
    tenant: 'metaco_das_prod_ank',
    label: 'Production (Ankara)',
    acik,
    grup: UIS,
    esTalepId: 42
  });
  const yeni = (acik: boolean) => ({
    ok: true,
    ticketId: 900,
    externalTicketId: 'SR-555',
    talepId: 42,
    esTalepOnerisi: oneri(acik)
  });

  it('Ankara önerisi yalnız metaco_das_prod; kapalıysa düğme kapalı + title', async () => {
    const { unmount } = render(
      <NodeTakip
        tenantKey="metaco_das_prod"
        talepId={42}
        yeniAcildi={yeni(false)}
        onKapat={vi.fn()}
      />
    );
    expect(
      screen.getByText('Ankara (metaco_das_prod_ank) bu talepte değiştirilmedi.')
    ).toBeTruthy();
    const d = btn('Ankara için de talep aç');
    expect(d.disabled).toBe(true);
    expect(d.title).toBe('Bu ortamda node değişikliği şimdilik kapalı.');
    unmount();
    render(
      <NodeTakip
        tenantKey="metaco_gar_prod"
        talepId={42}
        yeniAcildi={yeni(true)}
        onKapat={vi.fn()}
      />
    );
    expect(screen.queryByText('Ankara için de talep aç')).toBeNull();
  });

  it('Ankara açıkken düğme öneriyi geri verir', () => {
    const onAnkara = vi.fn();
    render(
      <NodeTakip
        tenantKey="metaco_das_prod"
        talepId={42}
        yeniAcildi={yeni(true)}
        onKapat={vi.fn()}
        onAnkara={onAnkara}
      />
    );
    fireEvent.click(btn('Ankara için de talep aç'));
    expect(onAnkara).toHaveBeenCalledWith(oneri(true));
  });

  it('Ankara bağlantısı (?g&es): sihirbaz aynı grupla açılır, değer ÖN DOLDURULMAZ (yeniden yazılır); esTalepId gönderilir', async () => {
    m.tenants.mockResolvedValue({
      ok: true,
      apps: [
        {
          app: 'metaco',
          label: 'Metaco',
          domains: [
            {
              domain: 'das',
              label: 'DAS',
              envs: [
                {
                  key: 'metaco_das_prod_ank',
                  env: 'prod_ank',
                  label: 'Production (Ankara)',
                  production: true,
                  cluster: 'clank',
                  namespace: 'das-metaco',
                  ready: true,
                  open: true,
                  nodeOnly: true,
                  nodeOpen: true
                }
              ]
            }
          ]
        }
      ]
    });
    m.actions.mockResolvedValue({ ok: true, actions: [] });
    m.nodes.mockResolvedValue(
      yanit({}, { key: 'metaco_das_prod_ank', lokasyon: 'Ankara', production: true })
    );
    m.change.mockResolvedValue({
      ok: true,
      ticketId: 901,
      externalTicketId: 'SR-600',
      talepId: 44
    });
    render(
      <MemoryRouter
        initialEntries={[
          `/crypto-hub?t=metaco_das_prod_ank&s=node&g=${encodeURIComponent(UIS)}&es=42`
        ]}
      >
        <CryptoHubPage />
      </MemoryRouter>
    );
    expect(await screen.findByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
    fireEvent.click(btn('İleri'));
    expect((screen.getByLabelText(RPC_ETIKET) as HTMLInputElement).value).toBe('');
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'İstanbul ile aynı geçiş' }
    });
    await ocoGir();
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText(`Onaylamak için grup adını yazın: ${UIS}`), {
      target: { value: UIS }
    });
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0]).toMatchObject({
      tenant: 'metaco_das_prod_ank',
      grup: UIS,
      yeni: { rpc: YENI },
      esTalepId: 42,
      onayMetni: UIS
    });
    expect('nodeId' in m.change.mock.calls[0][0]).toBe(false);
    expect(m.read).not.toHaveBeenCalled();
  });

  it('PS6 Ankara bağı sihirbaz İptal edilip "Değiştir" ile yeniden açılınca da gönderilir', async () => {
    m.change.mockResolvedValue({
      ok: true,
      ticketId: 902,
      externalTicketId: 'SR-601',
      talepId: 45
    });
    m.nodes.mockResolvedValue(
      yanit({}, { key: 'metaco_das_prod_ank', lokasyon: 'Ankara', production: true })
    );
    render(
      <MemoryRouter>
        <NodePanel
          tenantKey="metaco_das_prod_ank"
          baslangic={{ grup: UIS, esTalepId: 42 }}
          okumaAralikMs={10}
        />
      </MemoryRouter>
    );
    expect(await screen.findByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
    fireEvent.click(btn('İptal'));
    expect(screen.queryByText('Node değişikliği — evm-ethereum-mainnet')).toBeNull();
    fireEvent.click(degistir(UIS));
    expect(await screen.findByText('Node değişikliği — evm-ethereum-mainnet')).toBeTruthy();
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'İstanbul ile aynı geçiş' }
    });
    await ocoGir();
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText(`Onaylamak için grup adını yazın: ${UIS}`), {
      target: { value: UIS }
    });
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0].esTalepId).toBe(42);
  });
});

// ── U5 bileşen seçimi (kullanıcı kararı 2026-11-02) ─────────────────────────────────
describe('U5 bileşen seçimi', () => {
  const ucBilesen = (ek: Partial<NodeGrup> = {}) => {
    const g = uisGrup(ek);
    const deps = g.deploymentlar.map((d) => ({
      ...d,
      nodeBagli: true,
      secilebilir: true,
      mevcutNode: { maskeli: { rpc: 'https://eth-a.example.net/****' } }
    }));
    return { ...g, deploymentlar: deps, envler: ek.envler || [env(AD), env(API), env(IX)] };
  };

  it('node taşıyan bileşenler işaretli gelir, şu anki node yanında; alt küme gövdeye gider; boş seçim ilerlemez', async () => {
    m.change.mockResolvedValue({
      ok: true,
      ticketId: 903,
      externalTicketId: 'SR-700',
      talepId: 46
    });
    await sihirbazAc(yanit({ gruplar: [ucBilesen()] }));
    expect(screen.getByText('Değişecek bileşenler')).toBeTruthy();
    const kutu = (b: string) =>
      screen.getByLabelText(new RegExp(`^${b} — şu an:`)) as HTMLInputElement;
    for (const b of ['adapter', 'api', 'indexer']) {
      expect(kutu(b).checked).toBe(true);
    }
    // Kullanıcı kararı 2026-11-03: yalnız maskeli değer.
    expect(screen.getAllByText('— şu an: rpc: https://eth-a.example.net/****')).toHaveLength(3);
    for (const b of ['adapter', 'api', 'indexer']) {
      fireEvent.click(kutu(b));
    }
    expect(btn('İleri').disabled).toBe(true);
    expect(screen.getByText('En az bir bileşen seçin.')).toBeTruthy();
    fireEvent.click(kutu('indexer'));
    expect(btn('İleri').disabled).toBe(false);
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    const etki = screen.getByText("Şu deployment'lar yeniden başlatılacak (her biri tek rollout):");
    const liste = etki.parentElement?.querySelector('ul') as HTMLElement;
    expect(within(liste).getByText(IX)).toBeTruthy();
    expect(within(liste).queryByText(AD)).toBeNull();
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'Yalnız indexer geçiyor' }
    });
    fireEvent.click(btn('İleri'));
    expect(screen.getByText('Değişecek bileşenler: indexer')).toBeTruthy();
    fireEvent.click(
      screen.getByLabelText(
        'Smart talebi açılacağını ve onaydan sonra değişikliğin otomatik uygulanacağını anlıyorum.'
      )
    );
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0].bilesenler).toEqual([IX]);
    expect(m.change.mock.calls[0][0].tutarsizlikOnay).toBe(false);
  });

  it("farklı node'lar: not gösterilir; tek node'daki alt küme ek onay istemez, toplamak ister", async () => {
    const envler = [
      env(AD, { sha: sha(VB), maskeli: 'https://eth-b.example.net/****' }),
      env(API),
      env(IX)
    ];
    await sihirbazAc(yanit({ gruplar: [ucBilesen({ tutarsiz: true, envler })] }));
    expect(screen.getByText("Bileşenler farklı node'lara bağlı.")).toBeTruthy();
    const kutu = (b: string) =>
      screen.getByLabelText(new RegExp(`^${b} — şu an:`)) as HTMLInputElement;
    // Yalnız api + indexer (ikisi de A) -> C: ek onay yok.
    fireEvent.click(kutu('adapter'));
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    expect(screen.queryByLabelText(/hepsini seçilen node'a getirmeyi onaylıyorum/)).toBeNull();
    expect(btn('İleri').disabled).toBe(false);
    // Geri dön, adapter'ı da seç: farklı node'lar toplanıyor -> onay zorunlu.
    fireEvent.click(btn('Geri'));
    fireEvent.click(btn('Geri'));
    fireEvent.click(kutu('adapter'));
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('İleri'));
    expect(btn('İleri').disabled).toBe(true);
    expect(screen.getByLabelText(/hepsini seçilen node'a getirmeyi onaylıyorum/)).toBeTruthy();
  });

  it('girilen değer seçilen bileşenlerde zaten kullanımdaysa (sha256) İleri kapalı ve açıklanır', async () => {
    const envler = [
      env(AD, { sha: sha(VB), maskeli: 'https://eth-b.example.net/****' }),
      env(API),
      env(IX)
    ];
    await sihirbazAc(yanit({ gruplar: [ucBilesen({ tutarsiz: true, envler })] }));
    const kutu = (b: string) =>
      screen.getByLabelText(new RegExp(`^${b} — şu an:`)) as HTMLInputElement;
    fireEvent.click(kutu('api'));
    fireEvent.click(kutu('indexer'));
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, VB);
    expect(
      await screen.findByText(
        'Girilen değer seçilen bileşenlerde zaten kullanımda — değişiklik yok.'
      )
    ).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
    // Başka değer: uyarı kalkar, İleri açılır.
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    expect(screen.queryByText(/zaten kullanımda/)).toBeNull();
    // Seçim değişince yeniden hesaplanır: adapter'ı geri alıp api'yi seçince VB artık aynı değil.
    yaz(RPC_ETIKET, VB);
    await screen.findByText(/zaten kullanımda/);
    fireEvent.click(btn('Geri'));
    fireEvent.click(kutu('api'));
    fireEvent.click(btn('İleri'));
    await waitFor(() => expect(screen.queryByText(/zaten kullanımda/)).toBeNull());
    expect(btn('İleri').disabled).toBe(false);
  });
});

// ── U6 görünüm (kullanıcı geri bildirimi 2026-11-03) ────────────────────────────────
//   pencere geniş; "Katalog" sütunu/rozeti kalktı (yalnız maskeli); yeni tip kart tablosu (th scope);
//   eski tip kart aynen; geçmişte yeni değer maskeli; admin Smart önizleme değer almaz
describe('U6 görünüm', () => {
  const WIDE = 'max-w-[min(90rem,95vw)]';

  it('sihirbaz geniş pencerede açılır; mevcut tablo yalnız maskeli değer, eşleşme olsa da ad/"Katalog" sütunu yok', async () => {
    const envler = [env(AD), env(IX, { maskeli: 'https://x.example.net/****' })];
    await sihirbazAc(yanit({ gruplar: [uisGrup({ envler })] }));
    const baslik = screen.getByText('Node değişikliği — evm-ethereum-mainnet');
    const panel = baslik.closest(`[class*="${WIDE}"]`) as HTMLElement | null;
    expect(panel, 'sihirbaz size="wide" değil').toBeTruthy();
    const basliklar = Array.from(panel!.querySelectorAll('thead th')).map((t) => t.textContent);
    expect(basliklar).toEqual(['Bileşen', 'Kap', 'Env değişkeni', 'Şu anki değer (maskeli)']);
    expect(
      Array.from(panel!.querySelectorAll('thead th')).every(
        (t) => t.getAttribute('scope') === 'col'
      )
    ).toBe(true);
    // Sihirbaz gövdesi 13 px; tablo hücreleri px-3 py-2.
    expect(panel!.querySelector('.space-y-3.text-\\[13px\\]')).toBeTruthy();
    expect(
      Array.from(panel!.querySelectorAll('tbody td')).every(
        (td) => /\bpx-3\b/.test(td.className) && /\bpy-2\b/.test(td.className)
      )
    ).toBe(true);
    const satirlar = Array.from(panel!.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent)
    );
    expect(satirlar.map((x) => x.length)).toEqual([4, 4]);
    expect(satirlar.map((x) => x[3])).toEqual([
      'https://eth-a.example.net/****',
      'https://x.example.net/****'
    ]);
    expect(panel!.textContent).not.toMatch(/katalog/i);
    expect(panel!.textContent).not.toContain('Tanımlı değil');
    fireEvent.click(btn('İleri'));
    expect(panel!.textContent).not.toMatch(/katalog/i);
  });

  it('yeni tip kart tablosu: 4 satır sırayla, eksik bileşen, bağlantısız processor, env adları, özet', async () => {
    const mA = { maskeli: { rpc: 'https://eth-a.example.net/****' } };
    const a = dep(AD, 'adapter', { mevcutNode: mA });
    const ix = dep(IX, 'indexer', {
      mevcutNode: { maskeli: { rpc: 'https://q.example.net/****' } }
    });
    const PR = 'hmz-harmonize-uis-processor-evm-ethereum-mainnet';
    const pr = dep(PR, 'processor', { nodeBagli: false });
    const g = uisGrup({
      bilesenler: { adapter: a, api: null, indexer: ix, processor: pr },
      deploymentlar: [a, ix, pr],
      envler: [env(AD), env(AD, { env: 'ETH_INDEXER_WS_URI', container: 'side' }), env(IX)]
    });
    m.nodes.mockResolvedValue(yanit({ gruplar: [g, eskiGrup()] }));
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    const tablo = kart(UIS).querySelector('[data-uis-tablo]') as HTMLElement;
    expect(tablo, 'uis kartında tablo yok').toBeTruthy();
    expect(tablo.closest('.overflow-x-auto')).toBeTruthy();
    const basliklar = Array.from(tablo.querySelectorAll('th')).map((t) => t.textContent);
    expect(basliklar).toEqual([
      'Bileşen',
      'Deployment',
      'Durum',
      'Node değişkeni',
      'Şu anki değer'
    ]);
    expect(
      Array.from(tablo.querySelectorAll('th')).every((t) => t.getAttribute('scope') === 'col')
    ).toBe(true);
    expect(tablo.className).toMatch(/\bw-full\b/);
    expect(tablo.className).toMatch(/text-\[12px\]/);
    const satir = Array.from(tablo.querySelectorAll('tbody tr')) as HTMLElement[];
    expect(satir.map((s) => s.getAttribute('data-bilesen'))).toEqual([
      'adapter',
      'api',
      'indexer',
      'processor'
    ]);
    const hucre = (i: number) =>
      Array.from(satir[i].querySelectorAll('td')).map((td) => td.textContent);
    expect(hucre(0)).toEqual([
      'adapter',
      AD,
      'çalışıyor · 1 / 1',
      'ETH_INDEXER_NODE_URI, ETH_INDEXER_WS_URI',
      'rpc: https://eth-a.example.net/****'
    ]);
    expect(hucre(1)).toEqual(['api', 'bu ağda yok']);
    expect(hucre(2).slice(3)).toEqual(['ETH_INDEXER_NODE_URI', 'rpc: https://q.example.net/****']);
    expect(hucre(3)).toEqual(['processor', PR, 'çalışıyor · 1 / 1', '—', 'node bağlantısı yok']);
    expect(
      within(kart(UIS)).getByText(
        "Tüm bileşenler aynı node'a bağlı: rpc: https://eth-a.example.net/****"
      )
    ).toBeTruthy();
    // eski 'rol: maskeli (deployment / env)' bloğu uis kartında yok
    expect(kart(UIS).textContent).not.toContain(`(${AD} / ETH_INDEXER_NODE_URI)`);
    // eski tip kart aynen: tablo yok, deployment satırı + rol satırı var
    const eski = kart('eski:ethereum-mainnet');
    expect(eski.querySelector('[data-uis-tablo]')).toBeNull();
    expect(eski.querySelector('table')).toBeNull();
    expect(eski.textContent).toContain('hmz-harmonize-ethereum-mainnet · çalışıyor · 1 / 1');
    expect(eski.textContent).toContain('rpc: https://eth-a.example.net/****');
    // Tutarsız eski tip: satır başına "rol: maskeli (deployment / env)" (aynen).
    const ed = 'hmz-harmonize-ethereum-mainnet';
    m.nodes.mockResolvedValue(
      yanit({
        gruplar: [
          eskiGrup({
            tutarsiz: true,
            envler: [
              env(ed),
              env(ed, {
                container: 'b',
                env: 'X_URI',
                maskeli: 'https://z.example.net/****',
                sha: sha(VB)
              })
            ]
          })
        ]
      })
    );
    cleanup();
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    expect(kart('eski:ethereum-mainnet').textContent).toContain(
      `rpc: https://z.example.net/**** (${ed} / X_URI)`
    );
  });

  it('okunmamış uis kartı: "Henüz okunmadı" hücrede; tutarsız grupta özet satırı yok', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        gruplar: [
          uisGrup({ envler: [], mevcutNode: null, okumaBekleniyor: true }),
          uisGrup({ id: 'uis:b', baslik: 'b', tutarsiz: true })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    const t = kart(UIS).querySelector('[data-uis-tablo]') as HTMLElement;
    expect(within(t).getAllByText('Henüz okunmadı')).toHaveLength(3);
    expect(kart('uis:b').textContent).not.toContain("Tüm bileşenler aynı node'a bağlı");
  });

  it('okunmuş ama node değişkeni olmayan uis grubu "Henüz okunmadı" demez', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        gruplar: [
          uisGrup({
            envler: [],
            mevcutNode: null,
            degiskenYok: true,
            okumaBekleniyor: false,
            deploymentlar: uisGrup().deploymentlar.map((d) => ({
              ...d,
              nodeBagli: false,
              mevcutNode: null
            }))
          })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    const t = kart(UIS).querySelector('[data-uis-tablo]') as HTMLElement;
    expect(within(t).queryByText('Henüz okunmadı')).toBeNull();
    expect(within(t).getAllByText('node bağlantısı yok').length).toBeGreaterThan(0);
  });

  it('liste eşleşmesi rozeti hiçbir durumda yok; kartta "katalog" geçmez', async () => {
    const eslesen = { maskeli: { rpc: 'https://eth-a.example.net/****' } };
    const mn = { maskeli: { rpc: 'https://x.example.net/****' } };
    m.nodes.mockResolvedValue(
      yanit({
        gruplar: [
          uisGrup({ mevcutNode: eslesen }),
          eskiGrup({ mevcutNode: eslesen }),
          uisGrup({ id: 'uis:c', baslik: 'c', mevcutNode: mn }),
          eskiGrup({ id: 'eski:c', baslik: 'c', mevcutNode: mn })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    for (const id of [UIS, 'eski:ethereum-mainnet', 'uis:c', 'eski:c']) {
      expect(kart(id).textContent, id).not.toMatch(/Node: /);
      expect(kart(id).textContent, id).not.toMatch(/katalog/i);
      expect(kart(id).querySelector('[data-aday-notu]'), id).toBeNull();
    }
    expect(
      within(kart('uis:c')).getByText(
        "Tüm bileşenler aynı node'a bağlı: rpc: https://x.example.net/****"
      )
    ).toBeTruthy();
  });

  it('geçmiş tablosu yeni değeri maskeli gösterir', async () => {
    m.nodes.mockResolvedValue(yanit({ gecmis: [talep({ durum: 'BASARILI', kapandiAt: 'x' })] }));
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    expect(screen.getByRole('columnheader', { name: 'Yeni değer (maskeli)' })).toBeTruthy();
    expect(screen.getByText('rpc=https://eth-c.node.invalid/****')).toBeTruthy();
  });

  it('admin Smart önizleme: seçim/değer yok, "Önizle" açık, istek yalnız {tenant, grup}', async () => {
    m.nodes.mockResolvedValue(yanit({ yetki: { okuma: true, talep: true, admin: true } }));
    m.smartOnizle.mockResolvedValue({
      ok: true,
      flowKey: 'F',
      metadata: { ACIKLAMA: 'Yeni node (maskeli): rpc=(önizleme)' }
    });
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    fireEvent.click(within(kart(UIS)).getByRole('button', { name: 'Smart önizleme' }));
    expect(document.querySelector('select')).toBeNull();
    expect(btn('Önizle').disabled).toBe(false);
    fireEvent.click(btn('Önizle'));
    await waitFor(() =>
      expect(m.smartOnizle).toHaveBeenCalledWith({ tenant: 'metaco_das_test', grup: UIS })
    );
    expect(await screen.findByText('Yeni node (maskeli): rpc=(önizleme)')).toBeTruthy();
  });
});

// ── U4 ───────────────────────────────────────────────────────────────────────────────
// ── U10 ──────────────────────────────────────────────────────────────────────────────
describe('U10 tıkla-göster', () => {
  const goster = (id: string) =>
    within(kart(id)).queryByRole('button', {
      name: /Değerleri göster/
    }) as HTMLButtonElement | null;

  it('düğme yalnız acilabilir grupta; Göster düz değeri açar, Gizle kaldırır; storage / console temiz', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        okuma: { ...yanit().okuma!, gosterim: 'var' },
        gruplar: [uisGrup({ acilabilir: true }), eskiGrup()]
      })
    );
    m.reveal.mockResolvedValue({
      ok: true,
      jobId: 11,
      grup: UIS,
      degerler: [
        {
          deployment: AD,
          container: 'app',
          env: 'ETH_INDEXER_NODE_URI',
          rol: 'rpc',
          deger: VA,
          durum: 'tam'
        },
        {
          deployment: IX,
          container: 'app',
          env: 'ETH_INDEXER_NODE_URI',
          rol: 'rpc',
          deger: null,
          durum: 'tutarsiz'
        }
      ]
    });
    const ls = vi.spyOn(Storage.prototype, 'setItem');
    const log = vi.spyOn(console, 'log');
    const warn = vi.spyOn(console, 'warn');
    const err = vi.spyOn(console, 'error');
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    expect(goster('eski:ethereum-mainnet')).toBeNull();
    expect(screen.queryByText(VA)).toBeNull();
    fireEvent.click(goster(UIS)!);
    expect(await within(kart(UIS)).findByText(VA)).toBeTruthy();
    expect(m.reveal).toHaveBeenCalledWith('metaco_das_test', UIS);
    expect(within(kart(UIS)).getByText('açılamadı (okunan değerle uyuşmuyor)')).toBeTruthy();
    expect(
      within(kart(UIS)).getByText('Görüntüleme denetime yazıldı · 60 sn sonra gizlenir')
    ).toBeTruthy();
    fireEvent.click(within(kart(UIS)).getByRole('button', { name: /Gizle/ }));
    expect(screen.queryByText(VA)).toBeNull();
    expect(goster(UIS)).toBeTruthy();
    const izler = JSON.stringify([ls.mock.calls, log.mock.calls, warn.mock.calls, err.mock.calls]);
    expect(izler.includes('KEYA')).toBe(false);
    expect(window.location.href.includes('KEYA')).toBe(false);
  });

  it('60 sn sonra değer kendiliğinden gizlenir', async () => {
    m.nodes.mockResolvedValue(yanit({ gruplar: [uisGrup({ acilabilir: true })] }));
    m.reveal.mockResolvedValue({
      ok: true,
      degerler: [
        {
          deployment: AD,
          container: 'app',
          env: 'ETH_INDEXER_NODE_URI',
          rol: 'rpc',
          deger: VA,
          durum: 'tam'
        }
      ]
    });
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    vi.useFakeTimers();
    try {
      fireEvent.click(goster(UIS)!);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(within(kart(UIS)).getByText(VA)).toBeTruthy();
      act(() => {
        vi.advanceTimersByTime(59_000);
      });
      expect(within(kart(UIS)).getByText(VA)).toBeTruthy();
      act(() => {
        vi.advanceTimersByTime(1_500);
      });
      expect(screen.queryByText(VA)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sunucu reddi metni; gösterim kapalıysa neden notu', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        okuma: { ...yanit().okuma!, gosterim: 'yok' },
        gruplar: [uisGrup({ acilabilir: true })]
      })
    );
    const RED = 'Denetim kaydı yazılamadı; değer gösterilmedi. Biraz sonra tekrar deneyin.';
    m.reveal.mockResolvedValue({ ok: false, blocked: 'node_acma_denetim', message: RED });
    render(<NodePanel tenantKey="metaco_das_test" />);
    expect(
      await screen.findByText(
        "Değer gösterimi bu okumada kapalı: AWX'teki Crypto Hub betiği güncel değil ya da bastion'da openssl yok."
      )
    ).toBeTruthy();
    fireEvent.click(goster(UIS)!);
    expect(await screen.findByText(RED)).toBeTruthy();
    expect(screen.queryByText(VA)).toBeNull();
    // Yeniden denenirken önceki ret ekranda kalmaz.
    const yeniden = ertelenen();
    m.reveal.mockReturnValueOnce(yeniden.soz);
    fireEvent.click(goster(UIS)!);
    expect(screen.queryByText(RED)).toBeNull();
    await act(async () => yeniden.dusur(new Error('ag yok')));
    expect(within(kart(UIS)).getByText(METIN.goster.hata)).toBeTruthy();
  });
});

describe('U4 yapı', () => {
  const DIR = path.join(__dirname, '..', 'components', 'crypto_hub');
  const DOSYALAR = [
    'NodePanel.tsx',
    'NodeDegisiklikModal.tsx',
    'NodeTakip.tsx',
    'nodeOrtak.ts',
    'CryptoHubSmartModal.tsx'
  ];
  const oku = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');

  it('her <table> bir overflow-x-auto sarmalayıcısının içinde (1280/1440 px yatay taşma yok)', () => {
    let toplam = 0;
    for (const f of DOSYALAR) {
      const s = oku(f);
      const parcalar = s.split('<table').slice(1);
      const once = s.split('<table').slice(0, -1);
      parcalar.forEach((_, i) => {
        toplam++;
        const onceki = once.slice(0, i + 1).join('<table');
        const sonAcan = onceki.lastIndexOf('overflow-x-auto');
        const sonKapanan = onceki.lastIndexOf('</table>');
        expect(sonAcan, `${f}: ${i + 1}. tablo sarmalayıcısız`).toBeGreaterThan(sonKapanan);
      });
    }
    expect(toplam).toBeGreaterThanOrEqual(4);
  });

  it('yeni dosyalarda sabit renk yok (yalnız tema belirteçleri)', () => {
    for (const f of DOSYALAR) {
      const s = oku(f);
      expect(s, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![-\w])/);
      expect(s, f).not.toMatch(/\brgba?\(/);
    }
  });

  it('Admin › Crypto Hub Erişimi: "node" seçeneğinin etiketi (D5)', () => {
    const s = fs.readFileSync(
      path.join(__dirname, '..', 'components', 'admin', 'tabs', 'CryptoAccessTab.tsx'),
      'utf8'
    );
    expect(s).toMatch(/^\s+node: 'Indexer \/ Node değişikliği talebi',?$/m);
  });

  it('istemci gövdesi izinli alanlar: değer yalnız `yeni` (rol -> metin) alanında; nodeId yok', () => {
    const api = fs.readFileSync(path.join(__dirname, '..', 'api', 'cryptoHubApi.ts'), 'utf8');
    const govde = api.slice(api.indexOf('export interface NodeChangeBody'));
    const blok = govde.slice(0, govde.indexOf('}') + 1);
    const alanlar = Array.from(blok.matchAll(/^\s+(\w+)\??:/gm)).map((x) => x[1]);
    expect(alanlar).toEqual([
      'tenant',
      'grup',
      'yeni',
      'bosOnay',
      'gerekce',
      'tutarsizlikOnay',
      'onayMetni',
      'esTalepId',
      'bilesenler',
      'onaysizKabul',
      'ocoNumber'
    ]);
    const onizle = /smartOnizle: \(body: \{([^}]*)\}\)/.exec(api);
    expect(onizle, 'smartOnizle imzası bulunamadı').toBeTruthy();
    expect(onizle![1]).not.toMatch(/nodeId|yeni/);
  });
});

// ── U7 ───────────────────────────────────────────────────────────────────────────────
describe('U7 Smart kapalı test yolu', () => {
  const ONAYSIZ_KUTU = 'Smart onayı olmadan işin hemen başlayacağını anlıyorum.';
  const SMART_KUTU =
    'Smart talebi açılacağını ve onaydan sonra değişikliğin otomatik uygulanacağını anlıyorum.';
  async function sonAdim(r: CryptoNodesResponse) {
    await sihirbazAc(r);
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'Test ortamı denemesi' }
    });
    if (r.tenant?.production) {
      await ocoGir();
    }
    fireEvent.click(btn('İleri'));
  }

  it('kapalıyken "Talep aç" yerine onaysız başlatma metni ve uyarı; takip CALISIYOR\'dan başlar', async () => {
    m.change.mockResolvedValue({
      ok: true,
      pendingApproval: false,
      onaysiz: true,
      talepId: 7,
      jobId: 3001,
      awxServerId: 1
    });
    m.changeDetail.mockReturnValue(new Promise(() => {}));
    await sonAdim(yanit({ smartMod: 'kapali', smartKaynak: 'opsx' }));
    expect(
      screen.getByText(/test ortamında kapalı: node değişiklikleri onaysız başlar/)
    ).toBeTruthy();
    expect(screen.getByText(/talep açılmaz, iş onaysız ve hemen başlar/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Talep aç' })).toBeNull();
    expect(screen.queryByText(/Smart talebi açılır/)).toBeNull();
    expect(btn('İşi onaysız başlat').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(ONAYSIZ_KUTU));
    fireEvent.click(btn('İşi onaysız başlat'));
    expect(await screen.findByText(/İş onaysız başlatıldı \(AWX #3001\)/)).toBeTruthy();
    expect(screen.getByText('Uygulanıyor…')).toBeTruthy();
    expect(screen.queryByText(/Smart talebi açıldı/)).toBeNull();
    expect(screen.queryByText(/Onay bekliyor/)).toBeNull();
    expect(m.takip.mock.calls.every((c) => c[0] == null)).toBe(true);
  });

  it('kapalıyken hiçbir ara metin Smart demez: maskeli görünüm, koşan talep bandı', async () => {
    await sihirbazAc(yanit({ smartMod: 'kapali' }));
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    expect(
      await screen.findByText(`Ekranda ve denetimde böyle görünecek: ${YENI_MASKE}`)
    ).toBeTruthy();
    expect(screen.queryByText(/Smart'ta böyle görünecek/)).toBeNull();
    expect(screen.queryByText(/Smart'ta ve denetimde/)).toBeNull();
    cleanup();
    await sihirbazAc(yanit());
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    expect(await screen.findByText(`Smart'ta böyle görünecek: ${YENI_MASKE}`)).toBeTruthy();
    cleanup();
    m.nodes.mockResolvedValue(
      yanit({
        smartMod: 'kapali',
        gruplar: [
          uisGrup({
            degistirilebilir: false,
            bekleyen: {
              talepId: 7,
              externalTicketId: null,
              username: 'ali',
              createdAt: '2026-11-02T08:00:00Z',
              durum: 'CALISIYOR'
            }
          })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" takipAralikMs={20} />);
    expect(await screen.findByText(/^Uygulanan değişiklik: Portal #7 — ali, /)).toBeTruthy();
    expect(screen.queryByText(/Onay bekleyen değişiklik/)).toBeNull();
  });

  it('gövde onaysizKabul yalnız kapalı metin gösterildiyse taşır', async () => {
    m.change.mockResolvedValue({ ok: false, message: 'dur' });
    await sonAdim(yanit({ smartMod: 'kapali' }));
    fireEvent.click(screen.getByLabelText(ONAYSIZ_KUTU));
    fireEvent.click(btn('İşi onaysız başlat'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0].onaysizKabul).toBe(true);
    cleanup();
    m.change.mockClear();
    await sonAdim(yanit());
    fireEvent.click(screen.getByLabelText(SMART_KUTU));
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect('onaysizKabul' in m.change.mock.calls[0][0]).toBe(false);
  });

  it.each(['crypto_node_smart_mod_degisti', 'crypto_node_smart_degisti'])(
    '%s: mod yeniden okunur, onay düşer, düğme güncel metne döner, sihirbaz açık kalır',
    async (blocked) => {
      const mesaj = 'Smart onay ayarı siz ekrandayken değişti.';
      m.change.mockResolvedValue({ ok: false, blocked, message: mesaj });
      await sonAdim(yanit());
      m.nodes.mockResolvedValue(yanit({ smartMod: 'kapali' }));
      fireEvent.click(screen.getByLabelText(SMART_KUTU));
      fireEvent.click(btn('Talep aç'));
      expect(await screen.findByText(mesaj)).toBeTruthy();
      await waitFor(() => expect(btn('İşi onaysız başlat').disabled).toBe(true));
      expect((screen.getByLabelText(ONAYSIZ_KUTU) as HTMLInputElement).checked).toBe(false);
      expect(screen.getByText(/talep açılmaz, iş onaysız ve hemen başlar/)).toBeTruthy();
      expect(m.change).toHaveBeenCalledTimes(1);
    }
  );

  it('çift tıklama tek istek', async () => {
    let bitir: (v: unknown) => void = () => {};
    m.change.mockReturnValue(new Promise((r) => (bitir = r)));
    await sonAdim(yanit({ smartMod: 'kapali' }));
    fireEvent.click(screen.getByLabelText(ONAYSIZ_KUTU));
    const d = btn('İşi onaysız başlat');
    // Tek act: state yazılmadan ikinci tıklama gelir, disabled'a değil ref kapısına çarpar.
    await act(async () => {
      d.click();
      d.click();
    });
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(btn('İş başlatılıyor…').disabled).toBe(true);
    await act(async () => {
      bitir({ ok: false, message: 'hata' });
    });
    expect(m.change).toHaveBeenCalledTimes(1);
  });

  it('belirsiz launch: sihirbaz kapanır, takip açılır, mesaj görünür', async () => {
    const mesaj = 'AWX yanıtı alınamadı; iş başlamış olabilir.';
    m.change.mockResolvedValue({
      ok: false,
      blocked: 'crypto_node_dogrudan_belirsiz',
      talepId: 9,
      message: mesaj
    });
    m.changeDetail.mockReturnValue(new Promise(() => {}));
    await sonAdim(yanit({ smartMod: 'kapali' }));
    fireEvent.click(screen.getByLabelText(ONAYSIZ_KUTU));
    fireEvent.click(btn('İşi onaysız başlat'));
    expect(await screen.findByText(mesaj)).toBeTruthy();
    expect(screen.queryByText('Node değişikliği — evm-ethereum-mainnet')).toBeNull();
    expect(screen.getByText('Uygulanıyor…')).toBeTruthy();
  });

  it('production kiracıda smartMod kapalı gelse de ekran Smart metnini korur', async () => {
    await sonAdim(yanit({ smartMod: 'kapali' }, { production: true }));
    expect(screen.queryByText(/talep açılmaz, iş onaysız/)).toBeNull();
    expect(btn('Talep aç')).toBeTruthy();
  });

  it('Smart önizleme alt başlığı kaynağa bağlı', async () => {
    m.nodes.mockResolvedValue(
      yanit({ smartKaynak: 'crypto', yetki: { okuma: true, talep: true, admin: true } })
    );
    render(<NodePanel tenantKey="metaco_das_test" takipAralikMs={20} />);
    await screen.findByText('Indexer / Node bağlantıları');
    fireEvent.click(screen.getAllByRole('button', { name: 'Smart önizleme' })[0]);
    expect(await screen.findByText(/^Crypto Hub Smart şablonu bu talep için/)).toBeTruthy();
  });
});

// ── U9 ───────────────────────────────────────────────────────────────────────────────
describe('U9 OCO', () => {
  async function gerekceAdimi(r: CryptoNodesResponse) {
    await sihirbazAc(r);
    fireEvent.click(btn('İleri'));
    yaz(RPC_ETIKET, YENI);
    await waitFor(() => expect(btn('İleri').disabled).toBe(false));
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('İleri'));
    fireEvent.change(screen.getByLabelText('Gerekçe (10–500 karakter)'), {
      target: { value: 'Test ortamı denemesi' }
    });
  }

  it('OCO gerekmiyorsa alan görünmez, numara gönderilmez', async () => {
    m.change.mockResolvedValue({ ok: true, ticketId: 1, externalTicketId: 'SR-1', talepId: 1 });
    await gerekceAdimi(yanit());
    expect(screen.queryByLabelText('OCO numarası')).toBeNull();
    expect(btn('İleri').disabled).toBe(false);
    fireEvent.click(btn('İleri'));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect('ocoNumber' in m.change.mock.calls[0][0]).toBe(false);
  });

  it('zorunluysa doğrulanmadan ilerlemez; numara değişince doğrulama düşer', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    expect(btn('İleri').disabled).toBe(true);
    expect(btn('Doğrula').disabled).toBe(true);
    await ocoGir();
    expect(m.ocoValidate).toHaveBeenCalledWith(OCO_NO);
    expect(screen.getByText('Pencere: 06.11.2026 18:00:00 – 06.11.2026 22:00:00')).toBeTruthy();
    expect(screen.getByText(/^Son başlama: /)).toBeTruthy();
    expect(btn('İleri').disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: '1' } });
    expect(btn('İleri').disabled).toBe(true);
    expect(screen.queryByText(/^Pencere: /)).toBeNull();
  });

  it('before + Smart açık: "Onay gelse de pencere açılınca başlar", talep açılabilir', async () => {
    m.change.mockResolvedValue({ ok: true, ticketId: 1, externalTicketId: 'SR-1', talepId: 1 });
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    await ocoGir(ocoYanit(120, 360));
    expect(screen.getByText('Onay gelse de pencere açılınca başlar')).toBeTruthy();
    expect(btn('İleri').disabled).toBe(false);
    fireEvent.click(btn('İleri'));
    expect(screen.getByText(/Onay gelse de pencere açılınca başlar/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn('Talep aç'));
    await waitFor(() => expect(m.change).toHaveBeenCalledTimes(1));
    expect(m.change.mock.calls[0][0].ocoNumber).toBe(OCO_NO);
  });

  it('before + Smart kapalı: engel metni, ilerlemez', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true, smartMod: 'kapali' }));
    await ocoGir(ocoYanit(120, 360));
    expect(
      screen.getByText(/Smart onayı kapalıyken iş bekletilemez; pencere açılınca tekrar açın/)
    ).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
  });

  it('inside + Smart kapalı: iş hemen başlar metni, ilerler', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true, smartMod: 'kapali' }));
    await ocoGir(ocoYanit(-10, 240));
    expect(screen.getByText('Pencere açık: iş hemen başlar.')).toBeTruthy();
    expect(btn('İleri').disabled).toBe(false);
  });

  it('karar sihirbazın açıldığı saatle değil doğrulama anının saatiyle verilir; açıkken saat ilerler', async () => {
    const gercek = Date.now.bind(Date);
    let kaydir = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => gercek() + kaydir);
    const tikler: Array<() => void> = [];
    const asilAralik = window.setInterval.bind(window);
    vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === 30000) {
        tikler.push(fn);
        return 0;
      }
      return asilAralik(fn, ms);
    }) as typeof window.setInterval);
    await gerekceAdimi(yanit({ ocoGerekli: true, smartMod: 'kapali' }));
    // Pencere açılıştan 60 dk sonra başlar; doğrulama 90 dk sonra yapılır.
    const y = ocoYanit(60, 300);
    kaydir = 90 * 60000;
    await ocoGir(y);
    expect(screen.getByText('Pencere açık: iş hemen başlar.')).toBeTruthy();
    expect(btn('İleri').disabled).toBe(false);
    // Sihirbaz açık kalırken pencere kapanır: yarım dakikalık tik kararı yeniler.
    kaydir = 400 * 60000;
    expect(tikler.length).toBeGreaterThan(0);
    act(() => tikler[tikler.length - 1]());
    expect(screen.getByText(/OCO penceresi kapandı/)).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
  });

  it.each([
    ['kapanmış', -300, -60, /OCO penceresi kapandı/],
    ['ufuk dışı', 8 * 1440, 8 * 1440 + 240, /7 günden ileride/],
    ['son başlama geçti', -60, 20, /Son başlama saati geçti/],
    ['kısa pencere', 60, 80, /30 dakikadan kısa/]
  ])('%s pencere: engel metni, ilerlemez', async (_ad, bas, son, metin) => {
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    await ocoGir(ocoYanit(bas, son));
    expect(screen.getByText(metin)).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
  });

  it('doğrulama hatası metni gösterilir, ilerlemez', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    m.ocoValidate.mockResolvedValue({ ok: false, message: 'OCO 1 bulunamadı.' });
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: '1' } });
    fireEvent.click(btn('Doğrula'));
    expect(await screen.findByText('OCO 1 bulunamadı.')).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
  });

  it('sunucu OCO reddi: Gerekçe adımına döner, doğrulama düşer, /nodes yeniden okunur', async () => {
    m.change.mockResolvedValue({
      ok: false,
      blocked: 'node_oco_son_baslama',
      message: 'Son başlama saati geçti.'
    });
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    await ocoGir();
    fireEvent.click(btn('İleri'));
    fireEvent.click(screen.getByRole('checkbox'));
    const once = m.nodes.mock.calls.length;
    fireEvent.click(btn('Talep aç'));
    expect(await screen.findByLabelText('OCO numarası')).toBeTruthy();
    expect(screen.getByText('Son başlama saati geçti.')).toBeTruthy();
    expect(btn('İleri').disabled).toBe(true);
    await waitFor(() => expect(m.nodes.mock.calls.length).toBeGreaterThan(once));
  });

  it.each([
    'node_oco_gerekli',
    'node_oco_okunamadi',
    'node_oco_gecersiz',
    'node_oco_gecti',
    'node_oco_kisa',
    'node_oco_son_baslama',
    'node_oco_ufuk',
    'node_oco_pencere_bekleniyor'
  ])('%s: Gerekçe adımına döner, doğrulama düşer', async (blocked) => {
    m.change.mockResolvedValue({ ok: false, blocked, message: 'Sunucu reddi.' });
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    await ocoGir();
    fireEvent.click(btn('İleri'));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn('Talep aç'));
    expect(await screen.findByLabelText('OCO numarası')).toBeTruthy();
    expect(screen.queryByText(/^Pencere: /)).toBeNull();
    expect(btn('İleri').disabled).toBe(true);
  });

  it('sunucu reddinin bandı numara değişince ve yeni doğrulamada kalkar', async () => {
    m.change.mockResolvedValue({
      ok: false,
      blocked: 'node_oco_son_baslama',
      message: 'Son başlama saati geçti.'
    });
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    await ocoGir();
    fireEvent.click(btn('İleri'));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn('Talep aç'));
    await screen.findByText('Son başlama saati geçti.');
    await ocoGir();
    expect(screen.queryByText('Son başlama saati geçti.')).toBeNull();
    fireEvent.click(btn('İleri'));
    fireEvent.click(btn('Talep aç'));
    await screen.findByText('Son başlama saati geçti.');
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: '1' } });
    expect(screen.queryByText('Son başlama saati geçti.')).toBeNull();
  });

  it('numara değişince uçuştaki eski doğrulamanın sonucu yazılmaz (başarı ve hata)', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    let coz: (v: unknown) => void = () => {};
    m.ocoValidate.mockReturnValueOnce(
      new Promise((r) => {
        coz = r;
      })
    );
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: OCO_NO } });
    fireEvent.click(btn('Doğrula'));
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: '99' } });
    await act(async () => {
      coz(ocoYanit(-10, 240));
    });
    expect(screen.queryByText(/^Pencere: /)).toBeNull();
    expect(btn('İleri').disabled).toBe(true);
    let red: (e: unknown) => void = () => {};
    m.ocoValidate.mockReturnValueOnce(
      new Promise((_, r) => {
        red = r;
      })
    );
    fireEvent.click(btn('Doğrula'));
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: '100' } });
    await act(async () => {
      red(new Error('eski'));
    });
    expect(screen.queryByText(METIN.oco.baglantiHatasi)).toBeNull();
    expect(btn('Doğrula').disabled).toBe(false);
  });

  it('doğrulama istisnası: geçit metni aynen, diğer hata gövdesi gösterilmez', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    m.ocoValidate.mockRejectedValueOnce(
      Object.assign(new Error('Portal yeniden başlıyor.'), { gatewayUnavailable: true })
    );
    fireEvent.change(screen.getByLabelText('OCO numarası'), { target: { value: '1' } });
    fireEvent.click(btn('Doğrula'));
    expect(await screen.findByText('Portal yeniden başlıyor.')).toBeTruthy();
    m.ocoValidate.mockRejectedValueOnce(
      Object.assign(new Error('Ayar eksik.'), { nginxRed: true })
    );
    fireEvent.click(btn('Doğrula'));
    expect(await screen.findByText('Ayar eksik.')).toBeTruthy();
    m.ocoValidate.mockRejectedValueOnce(new Error('<html>ham yanit</html>'));
    fireEvent.click(btn('Doğrula'));
    expect(await screen.findByText(METIN.oco.baglantiHatasi)).toBeTruthy();
    expect(screen.queryByText(/ham yanit/)).toBeNull();
  });

  it('uzun pencere: son başlama pencere sonu değil, açıldıktan sonraki onay süresi', async () => {
    await gerekceAdimi(yanit({ ocoGerekli: true }));
    await ocoGir(ocoYanit(-30 * 1440, 365 * 1440));
    const beklenen = fmtDateTime(Date.now() + 1440 * 60000).slice(0, 10);
    expect(screen.getByText(/^Son başlama: /).textContent).toContain(beklenen);
  });

  it('geçmiş tablosu: onaylı bekleyen rozet ve OCO satırı; OCO suz satırda yok', async () => {
    m.nodes.mockResolvedValue(
      yanit({
        gecmis: [
          talep({
            talepId: 1,
            pencereBekliyor: true,
            ocoNo: OCO_NO,
            ocoPencereBas: iso(60),
            ocoPencereSon: iso(300)
          }),
          talep({ talepId: 2, externalTicketId: 'SR-556' })
        ]
      })
    );
    render(<NodePanel tenantKey="metaco_das_test" />);
    await screen.findByText('Indexer / Node bağlantıları');
    const satir = (no: string) => screen.getByText(new RegExp(no)).closest('tr') as HTMLElement;
    expect(within(satir('SR-555')).getByText('Onaylandı, pencere bekleniyor')).toBeTruthy();
    expect(
      within(satir('SR-555')).getByText(new RegExp(`^OCO ${OCO_NO} · Pencere: `))
    ).toBeTruthy();
    expect(within(satir('SR-556')).queryByText('Onaylandı, pencere bekleniyor')).toBeNull();
    expect(within(satir('SR-556')).queryByText(/^OCO /)).toBeNull();
  });

  it('takip: pencereli ZAMAN_ASIMI ekranda "24 saat" demez', async () => {
    m.changeDetail.mockResolvedValue({
      ok: true,
      talep: talep({
        durum: 'ZAMAN_ASIMI',
        sonucKod: 'TIMEOUT',
        kapandiAt: iso(-1),
        ocoNo: OCO_NO,
        ocoPencereBas: iso(-60),
        ocoPencereSon: iso(-1)
      }),
      smart: null
    });
    render(
      <NodeTakip tenantKey="metaco_das_test" talepId={42} onKapat={vi.fn()} aralikMs={1000} />
    );
    expect(await screen.findByText(METIN.oco.zamanAsimi)).toBeTruthy();
    expect(screen.queryByText(/24 saat/)).toBeNull();
  });

  it('takip: OCO lu talep açıldı metni "24 saat" demez, son başlamayı söyler; OCO suz metin aynı', () => {
    const acildi = { ok: true, ticketId: 9, externalTicketId: 'SR-9', talepId: 7 };
    const son = iso(270);
    const { unmount } = render(
      <NodeTakip
        tenantKey="metaco_das_test"
        talepId={7}
        yeniAcildi={{
          ...acildi,
          oco: {
            ocoNumber: OCO_NO,
            windowStartIso: iso(60),
            windowEndIso: iso(300),
            sonBaslamaIso: son,
            bekleyecek: true
          }
        }}
        onKapat={vi.fn()}
      />
    );
    expect(screen.getByText(METIN.talepAcildiOco('SR-9', fmtDateTime(son)))).toBeTruthy();
    expect(screen.queryByText(/24 saat/)).toBeNull();
    unmount();
    render(
      <NodeTakip tenantKey="metaco_das_test" talepId={7} yeniAcildi={acildi} onKapat={vi.fn()} />
    );
    expect(screen.getByText(/24 saat/)).toBeTruthy();
  });

  it('takip: onaylı bekleyen talep "Onaylandı, pencere bekleniyor", OCO ve pencere görünür', async () => {
    m.changeDetail.mockResolvedValue({
      ok: true,
      talep: {
        talepId: 7,
        grup: UIS,
        lokasyon: 'İstanbul',
        eskiOzet: null,
        yeniOzet: null,
        hedefler: [],
        username: 'u',
        durum: 'BEKLIYOR',
        sonucKod: null,
        smartTicketId: 9,
        externalTicketId: 'SR-9',
        awxServerId: null,
        awxJobId: null,
        esTalepId: null,
        createdAt: iso(-5),
        kapandiAt: null,
        ocoNo: OCO_NO,
        ocoPencereBas: iso(60),
        ocoPencereSon: iso(300)
      },
      smart: {
        status: 'PENDING',
        statusName: 'Tamamlandi',
        sonTarih: iso(270),
        hata: null,
        approvedAt: iso(-1),
        pencereBekliyor: true
      }
    });
    render(<NodeTakip tenantKey="metaco_das_test" talepId={7} onKapat={vi.fn()} aralikMs={1000} />);
    expect((await screen.findAllByText('Onaylandı, pencere bekleniyor')).length).toBeGreaterThan(0);
    expect(screen.getByText(new RegExp(`^OCO ${OCO_NO} · Pencere: `))).toBeTruthy();
    expect(screen.queryByText(/Onay bekliyor/)).toBeNull();
    cleanup();

    // Pencere açıldı, iş geçici bir sebeple başlatılamadı ve yeniden deneniyor.
    m.takip.mockReturnValue({ sonDurum: { status: 'PENDING', errorMessage: 'AWX kapalı' } });
    render(<NodeTakip tenantKey="metaco_das_test" talepId={7} onKapat={vi.fn()} aralikMs={1000} />);
    expect(await screen.findByText('Onaylandı, iş başlatılıyor…')).toBeTruthy();
  });

  it('kapanış metinleri: pencereli ZAMAN_ASIMI "24 saat" demez, onay geldiyse doğrusunu söyler', () => {
    const smart = (onayGeldi?: boolean) =>
      ({
        sum: null,
        degisiklikler: [],
        rollout: [],
        verify: [],
        rollback: [],
        yedek: [],
        hatalar: [],
        smart: { status: 'TIMEOUT', onayGeldi }
      }) as NodeSonuc;
    expect(sonucMetni('ZAMAN_ASIMI', 'TIMEOUT', smart())).toMatch(/24 saat/);
    const yok = sonucMetni('ZAMAN_ASIMI', 'TIMEOUT', smart(), true);
    expect(yok).toMatch(/Portal Smart onayı görmedi/);
    expect(yok).toMatch(/Onay bu sırada verilmiş olabilir/);
    expect(yok).not.toMatch(/onayı gelmedi/);
    expect(yok).not.toMatch(/24 saat/);
    const var_ = sonucMetni('ZAMAN_ASIMI', 'TIMEOUT', smart(true), true);
    expect(var_).toMatch(/Smart onayı alınmıştı/);
    expect(var_).not.toMatch(/onayı gelmedi/);
  });

  it('bekleyen bandı ve talep açıldı metni pencereye göre', () => {
    expect(
      bekleyenMetni({
        talepId: 1,
        externalTicketId: 'SR-1',
        username: 'u',
        createdAt: iso(0),
        durum: 'BEKLIYOR',
        pencereBekliyor: true
      })
    ).toMatch(/^Onaylandı, pencere bekleniyor: Smart #SR-1/);
    expect(METIN.talepAcildiOco('1', 'x')).not.toMatch(/24 saat/);
  });

  it('Smart penceresi: Flow Key değişince önceki akışın alanları şablona yazılamaz', async () => {
    m.smartAyar.mockResolvedValue({
      ok: true,
      smart: {
        enabled: true,
        ocoTest: false,
        flowKey: 'AKIS_1',
        metadataFields: '',
        integrationKeySet: false
      },
      kaynak: 'portal',
      durum: 'portal',
      sifrelemeVar: true
    });
    const yolda = ertelenen();
    m.flowMeta.mockReturnValueOnce(yolda.soz);
    render(<CryptoHubSmartModal open onClose={vi.fn()} />);
    const akis = (await screen.findByDisplayValue('AKIS_1')) as HTMLInputElement;
    fireEvent.click(btn('Alanları Getir'));
    expect(akis.disabled).toBe(true);
    await act(async () => yolda.coz({ ok: true, fields: [{ ElementName: 'KONU' }] }));
    expect([akis.disabled, btn('Otomatik Doldur').disabled]).toEqual([false, false]);
    fireEvent.change(akis, { target: { value: 'AKIS_2' } });
    expect(btn('Otomatik Doldur').disabled).toBe(true);
  });

  it('Smart penceresi: anahtar ve production notu; dokunulmazsa gönderilmez, değişince gider', async () => {
    const ayar = (ocoTest: boolean) => ({
      ok: true,
      smart: { enabled: true, ocoTest, flowKey: '', metadataFields: '', integrationKeySet: false },
      kaynak: 'opsx',
      durum: 'opsx',
      opsxFlowKey: 'F',
      sifrelemeVar: true
    });
    m.smartAyar.mockResolvedValue(ayar(false));
    m.smartAyarKaydet.mockResolvedValue(ayar(false));
    render(<CryptoHubSmartModal open onClose={vi.fn()} />);
    await screen.findByText('Test ortamlarında OCO iste');
    expect(screen.getByText("Production'da OCO zorunludur.")).toBeTruthy();
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(1));
    expect('ocoTest' in m.smartAyarKaydet.mock.calls[0][0]).toBe(false);
    await screen.findByText('Test ortamlarında OCO iste');
    fireEvent.click(screen.getByLabelText('Test ortamlarında OCO iste'));
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(2));
    expect(m.smartAyarKaydet.mock.calls[1][0].ocoTest).toBe(true);
    expect(document.body.textContent).not.toMatch(/OCO.{0,40}sonraki adım/i);
  });
});

// ── U8 ───────────────────────────────────────────────────────────────────────────────
describe('U8 Smart Onayı penceresi', () => {
  const ayar = (ek = {}, smart = {}) => ({
    ok: true,
    smart: { enabled: true, flowKey: '', metadataFields: '', integrationKeySet: false, ...smart },
    kaynak: 'opsx',
    durum: 'opsx',
    opsxFlowKey: 'FLOW_OPENSHIFT',
    sifrelemeVar: true,
    ...ek
  });
  const ac = async (r = ayar(), onKaydedildi = vi.fn()) => {
    m.smartAyar.mockResolvedValue(r);
    render(<CryptoHubSmartModal open onClose={vi.fn()} onKaydedildi={onKaydedildi} />);
    await screen.findByText('Smart onayı istensin');
    return onKaydedildi;
  };

  afterEach(() => {
    kimlik.rol = 'User';
  });

  async function sayfa(
    env: Record<string, unknown>,
    url = '/crypto-hub?t=metaco_das_test',
    bekle: string | RegExp = 'Ortamı değiştir'
  ) {
    m.tenants.mockResolvedValue({
      ok: true,
      apps: [
        {
          app: 'metaco',
          label: 'Metaco',
          domains: [
            {
              domain: 'das',
              label: 'DAS',
              envs: [
                {
                  key: 'metaco_das_test',
                  env: 'test',
                  label: 'Test',
                  production: false,
                  ready: true,
                  open: true,
                  cluster: 'c',
                  namespace: 'n',
                  ...env
                }
              ]
            }
          ]
        }
      ]
    });
    m.actions.mockResolvedValue({ ok: true, actions: [] });
    m.overview.mockResolvedValue({ ok: true, components: [], versions: [] });
    m.nodes.mockResolvedValue(yanit());
    render(
      <MemoryRouter initialEntries={[url]}>
        <CryptoHubPage />
      </MemoryRouter>
    );
    await screen.findByText(bekle);
  }

  it('Picker ekranında da düğme ve pencere var; User görmez', async () => {
    await sayfa({}, '/crypto-hub', /^Hangi uygulamada/);
    expect(screen.queryByRole('button', { name: 'Smart Onayı' })).toBeNull();
    cleanup();
    kimlik.rol = 'Admin';
    await sayfa({}, '/crypto-hub', /^Hangi uygulamada/);
    expect(screen.queryByText('Ortamı değiştir')).toBeNull();
    m.smartAyar.mockResolvedValue(ayar());
    fireEvent.click(btn('Smart Onayı'));
    expect(await screen.findByText('Smart onayı istensin')).toBeTruthy();
  });

  it('kayıt sonrası NodePanel /nodes yeniden okur: sihirbaz bayat metinle kalmaz', async () => {
    kimlik.rol = 'Admin';
    await sayfa(
      { nodeOpen: true },
      '/crypto-hub?t=metaco_das_test&s=node',
      'Indexer / Node bağlantıları'
    );
    const once = m.nodes.mock.calls.length;
    expect(
      screen.queryByText(/test ortamında kapalı: node değişiklikleri onaysız başlar/)
    ).toBeNull();
    m.smartAyar.mockResolvedValue(ayar());
    m.smartAyarKaydet.mockResolvedValue(ayar());
    m.nodes.mockResolvedValue(yanit({ smartMod: 'kapali' }));
    fireEvent.click(btn('Smart Onayı'));
    await screen.findByText('Smart onayı istensin');
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.nodes.mock.calls.length).toBeGreaterThan(once));
    expect(
      await screen.findByText(/test ortamında kapalı: node değişiklikleri onaysız başlar/)
    ).toBeTruthy();
  });

  it("düğme yalnız Admin'de; node-only kullanıcıda ve User'da yok", async () => {
    await sayfa({});
    expect(screen.queryByRole('button', { name: 'Smart Onayı' })).toBeNull();
    cleanup();
    kimlik.rol = 'Admin';
    await sayfa({ nodeOnly: true });
    expect(screen.queryByRole('button', { name: 'Smart Onayı' })).toBeNull();
    cleanup();
    await sayfa({});
    m.smartAyar.mockResolvedValue(ayar());
    fireEvent.click(btn('Smart Onayı'));
    expect(await screen.findByText('Smart onayı istensin')).toBeTruthy();
  });

  it('kaynak ve dört durum görünür; token ekrana gelmez', async () => {
    await ac();
    expect(
      screen.getByText(/Şu an OpsX OpenShift ayarı kullanılıyor \(Flow Key: FLOW_OPENSHIFT\)/)
    ).toBeTruthy();
    cleanup();
    await ac(
      ayar(
        { kaynak: 'crypto', durum: 'kendi' },
        { flowKey: 'F', metadataFields: 'A: b', integrationKeySet: true }
      )
    );
    expect(screen.getByText('Durum: Crypto Hub kendi Smart ayarıyla çalışıyor.')).toBeTruthy();
    const t = screen.getByLabelText('Entegrasyon Anahtarı (opsiyonel)') as HTMLInputElement;
    expect(t.type).toBe('password');
    expect(t.value).toBe('');
    expect(t.placeholder).toBe('Tanımlı — değiştirmek için yeni değeri yazın');
    cleanup();
    await ac(ayar({ durum: 'testte_kapali' }, { enabled: false }));
    expect(screen.getByText('Durum: test ortamlarında Smart kapalı.')).toBeTruthy();
    cleanup();
    await ac(ayar({ durum: 'eksik', kaynak: null, opsxFlowKey: '' }));
    expect(screen.getByText('Durum: eksik — talep açılamaz.')).toBeTruthy();
    expect(screen.getByText('Kullanılabilir bir Smart ayarı yok.')).toBeTruthy();
  });

  it('kapatma açık onay ister; yalnız test ortamı notu görünür', async () => {
    m.smartAyarKaydet.mockResolvedValue(ayar({ durum: 'testte_kapali' }, { enabled: false }));
    const kaydedildi = await ac();
    expect(
      screen.getByText("Yalnız test ortamlarında geçerli; production'da Smart zorunludur.")
    ).toBeTruthy();
    expect(btn('Kaydet').disabled).toBe(false);
    fireEvent.click(screen.getByLabelText('Smart onayı istensin'));
    expect(btn('Kaydet').disabled).toBe(true);
    fireEvent.click(btn('Kaydet'));
    expect(m.smartAyarKaydet).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByLabelText(
        'Test ortamlarında node değişikliklerinin onaysız çalışacağını anlıyorum.'
      )
    );
    const d = btn('Kaydet');
    expect(d.disabled).toBe(false);
    // Tek act: state yazılmadan ikinci tıklama gelir, disabled'a değil ref kapısına çarpar.
    await act(async () => {
      d.click();
      d.click();
    });
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(1));
    expect(m.smartAyarKaydet.mock.calls[0][0]).toEqual({
      enabled: false,
      flowKey: '',
      metadataFields: '',
      integrationKey: ''
    });
    await waitFor(() => expect(kaydedildi).toHaveBeenCalledTimes(1));
  });

  it('bayat pencere: dokunulmayan enabled gövdeye girmez, başkasının kararı ezilmez', async () => {
    m.smartAyarKaydet.mockResolvedValue(ayar());
    await ac(ayar({ durum: 'testte_kapali' }, { enabled: false }));
    fireEvent.change(screen.getByLabelText('Metadata Şablonu'), { target: { value: 'A: b' } });
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(1));
    expect(m.smartAyarKaydet.mock.calls[0][0]).not.toHaveProperty('enabled');
    cleanup();
    m.smartAyarKaydet.mockClear();
    await ac(ayar({ durum: 'testte_kapali' }, { enabled: false }));
    fireEvent.click(screen.getByLabelText('Smart onayı istensin'));
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(1));
    expect(m.smartAyarKaydet.mock.calls[0][0].enabled).toBe(true);
  });

  it('kapatma onayı kayıttan sonra düşer; sonraki kapatma yeniden onay ister', async () => {
    m.smartAyarKaydet.mockResolvedValue(ayar());
    await ac();
    fireEvent.click(screen.getByLabelText('Smart onayı istensin'));
    fireEvent.click(
      screen.getByLabelText(
        'Test ortamlarında node değişikliklerinin onaysız çalışacağını anlıyorum.'
      )
    );
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyar).toHaveBeenCalledTimes(2));
    await screen.findByText('Smart onayı istensin');
    await waitFor(() => expect(btn('Kaydet').disabled).toBe(false));
    fireEvent.click(screen.getByLabelText('Smart onayı istensin'));
    expect(btn('Kaydet').disabled).toBe(true);
  });

  it('anahtarsız sunucuda token alanı kapalı; kayıttan sonra alan temizlenir, yeniden gönderilmez', async () => {
    await ac(ayar({ sifrelemeVar: false }));
    expect(
      (screen.getByLabelText('Entegrasyon Anahtarı (opsiyonel)') as HTMLInputElement).disabled
    ).toBe(true);
    expect(
      screen.getByText('Değer şifreleme anahtarı tanımlı değil; entegrasyon anahtarı kaydedilemez.')
    ).toBeTruthy();
    cleanup();
    m.smartAyar.mockClear();
    m.smartAyarKaydet.mockResolvedValue(ayar());
    await ac();
    const alan = () =>
      screen.getByLabelText('Entegrasyon Anahtarı (opsiyonel)') as HTMLInputElement;
    expect(alan().disabled).toBe(false);
    fireEvent.change(alan(), { target: { value: 'GIZLI-TOKEN' } });
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(1));
    expect(m.smartAyarKaydet.mock.calls[0][0].integrationKey).toBe('GIZLI-TOKEN');
    await waitFor(() => expect(m.smartAyar).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(alan().value).toBe(''));
    fireEvent.click(btn('Kaydet'));
    await waitFor(() => expect(m.smartAyarKaydet).toHaveBeenCalledTimes(2));
    expect(m.smartAyarKaydet.mock.calls[1][0].integrationKey).toBe('');
  });

  it('Flow Key değişince kayıtlı anahtarın silineceği söylenir; yeni anahtar yazılınca uyarı kalkar', async () => {
    await ac(
      ayar(
        { kaynak: 'crypto', durum: 'kendi' },
        { flowKey: 'F', metadataFields: 'A: b', integrationKeySet: true }
      )
    );
    expect(screen.queryByText(/Flow Key değişti/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Smart Flow Key'), { target: { value: 'YENI' } });
    expect(screen.getByText(/Flow Key değişti: kayıtlı anahtar bu kayıtla silinir/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Entegrasyon Anahtarı (opsiyonel)'), {
      target: { value: 'T' }
    });
    expect(screen.queryByText(/Flow Key değişti/)).toBeNull();
  });

  it('çözülemeyen token durumu açıkça söylenir', async () => {
    await ac(
      ayar(
        { kaynak: 'crypto', durum: 'token_cozulemedi' },
        { flowKey: 'F', metadataFields: 'A: b', integrationKeySet: true }
      )
    );
    expect(
      screen.getByText(/kayıtlı entegrasyon anahtarı çözülemedi — talep açılamaz/)
    ).toBeTruthy();
  });

  it('okunamayan ayar kaydedilemez; sunucu reddi görünür', async () => {
    m.smartAyar.mockResolvedValue({
      ok: false,
      message: 'Crypto Hub Smart ayarı okunamadı, lütfen tekrar deneyin.'
    });
    render(<CryptoHubSmartModal open onClose={vi.fn()} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(btn('Kaydet').disabled).toBe(true);
    cleanup();
    m.smartAyarKaydet.mockResolvedValue({
      ok: false,
      blocked: 'crypto_smart_yarim',
      message: 'Flow Key ile metadata şablonu birlikte dolu'
    });
    await ac();
    fireEvent.change(screen.getByLabelText('Smart Flow Key'), { target: { value: 'F' } });
    fireEvent.click(btn('Kaydet'));
    expect(await screen.findByText('Flow Key ile metadata şablonu birlikte dolu')).toBeTruthy();
  });

  it('Alanları Getir + Otomatik Doldur ortak kodla; Önizle taslağı sunucuya gönderir', async () => {
    m.flowMeta.mockResolvedValue({
      ok: true,
      fields: [{ ElementName: 'KONU', Type: 'text', Label: 'Konu' }]
    });
    m.smartAyarOnizle.mockResolvedValue({ ok: true, metadata: { KONU: 'metaco_das_test' } });
    await ac();
    expect(btn('Alanları Getir').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Smart Flow Key'), { target: { value: 'FLOW_CRYPTO' } });
    fireEvent.click(btn('Alanları Getir'));
    await waitFor(() => expect(m.flowMeta).toHaveBeenCalledWith('FLOW_CRYPTO'));
    await waitFor(() => expect(btn('Otomatik Doldur').disabled).toBe(false));
    fireEvent.click(btn('Otomatik Doldur'));
    const s = screen.getByLabelText('Metadata Şablonu') as HTMLTextAreaElement;
    expect(s.value).toContain('KONU');
    fireEvent.click(btn('Önizle'));
    await waitFor(() => expect(m.smartAyarOnizle).toHaveBeenCalledWith(s.value));
    expect(await screen.findByText('metaco_das_test')).toBeTruthy();
  });

  it('kapalıyken ayar okunmaz; yeniden açılışta alan tablosu ve önizleme sıfırlanır, ayar yeniden okunur', async () => {
    const ALAN_BASLIK = 'ElementName (gönderilecek "key" budur)';
    m.flowMeta.mockResolvedValue({
      ok: true,
      fields: [{ ElementName: 'KONU', Type: 'text', Label: 'Konu' }]
    });
    m.smartAyarOnizle.mockResolvedValue({ ok: true, metadata: { KONU: 'metaco_das_test' } });
    m.smartAyar.mockResolvedValue(ayar());
    const onClose = vi.fn();
    const { rerender } = render(<CryptoHubSmartModal open={false} onClose={onClose} />);
    await act(async () => {});
    expect(m.smartAyar).not.toHaveBeenCalled();
    rerender(<CryptoHubSmartModal open onClose={onClose} />);
    await screen.findByText('Smart onayı istensin');
    expect(m.smartAyar).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Smart Flow Key'), { target: { value: 'FLOW_CRYPTO' } });
    fireEvent.click(btn('Alanları Getir'));
    expect(await screen.findByText(ALAN_BASLIK)).toBeTruthy();
    fireEvent.click(btn('Otomatik Doldur'));
    fireEvent.click(btn('Önizle'));
    expect(await screen.findByText('metaco_das_test')).toBeTruthy();
    rerender(<CryptoHubSmartModal open={false} onClose={onClose} />);
    rerender(<CryptoHubSmartModal open onClose={onClose} />);
    await waitFor(() => expect(m.smartAyar).toHaveBeenCalledTimes(2));
    await screen.findByText('Smart onayı istensin');
    expect(screen.queryByText(ALAN_BASLIK)).toBeNull();
    expect(screen.queryByText('metaco_das_test')).toBeNull();
  });
});
