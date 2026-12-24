// src/__tests__/long-job-cancel-panel.test.tsx — "Uzun süren işleri otomatik iptal" ekranı.
//
// Üretim olayı (2026-10-03): iptal AWX'te 403 alıyordu ve bunu yalnızca sunucu logu
// biliyordu. Ekran artık başarısızlığı GÖSTERMELİ. Bu dosya DAVRANIŞ ölçer (fetch sahte):
//   P1 İPTAL EDİLEMEDİ / iptal sonrası hâlâ çalışıyor satırları KIRMIZI; özet bandı söyler
//   P2 yetki rozeti: no_admin → "Admin YOK"; unknown → "ölçülemedi" (YOK DEĞİL)
//   P3 "Şimdi kontrol et (kuru)" POST /dry-run çağırır, sonucu ayrı başlıkla gösterir
//   P4 workflow template seçilebilir; PUT gövdesinde kind:'workflow' + kuyruk seçeneği;
//      kaydetme uyarısı gösterilir (engelleme değil)
//   P5 yapılandırma okunamadı bandı; izleyici başlatılmamışsa kırmızı bant
// Doğrulayıcı turu (2026-10-03):
//   P6 workflow seçilince "alt işlerini de keser" uyarısı; metin "hiçbir zaman" demez
//   P7 "Admin ✓" rozeti token kapsamını ölçemiyorsa "token kapsamı ölçülemedi" der
//   P8 tarama sağlığı bandı (OTOMATİK İPTAL ÇALIŞMIYOR); işsiz deneme satırı "#undefined" yazmaz;
//      "kendiliğinden bitti" etiketi; doğrulanamayan kayıt notu
// İptal token'ı (2026-10-03):
//   P9  yalnız yazılır alan: PUT gövdesi {token}; kayıttan sonra kutu boşalır, değer ekranda hiç görünmez;
//       uyarı metni; tanımlı/değil, sahip, kim/ne zaman, son doğrulama
//   P10 Sil (onaylı) DELETE; Doğrula POST /verify; onaylanmazsa silinmez
//   P11 anahtar yoksa kırmızı not + Kaydet kapalı
//   P12 Durum: İPTAL TOKEN'I GEÇERSİZ bandı + satır rozeti
//   P13 yetki rozeti token sahibini yazar; kayıttan sonra rozetler yeniden ölçülür
//   P14 sunucu adresi değiştiyse satır "ADRES DEĞİŞTİ" der (GEÇERSİZ demez), bağlı adresi ve nedeni yazar
// Okunamayan veri hüküm değildir (2026-12-24):
//   P16-P20 okunamayan ayar "kapalı", okunamayan token "tanımlı değil", okunamayan liste "template yok" DEMEZ;
//       sebep yazılır, "Tekrar dene" yeniden okur
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import LongJobCancelPanel from '@/components/admin/tabs/LongJobCancelPanel';
import { ertelenen } from '@/test/ertelenen';
import { sahteSir } from '@/test/sahteSir';

type Route = (url: string, init?: RequestInit) => unknown;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const CFG = {
  enabled: true,
  thresholdMinutes: 60,
  cancelQueued: false,
  templates: [
    { serverId: 1, templateId: 42, kind: 'job', name: 'nginx_config_audit' },
    { serverId: 1, templateId: 43, kind: 'job', name: 'olculemeyen' }
  ]
};
const TEMPLATES = {
  ok: true,
  servers: [
    {
      serverId: 1,
      serverName: 'awx2',
      ok: true,
      templates: [
        { id: 42, name: 'nginx_config_audit', kind: 'job' },
        { id: 43, name: 'olculemeyen', kind: 'job' },
        { id: 55, name: 'gece_bakim_wf', kind: 'workflow' }
      ]
    }
  ]
};
const job = (over: Record<string, unknown>) => ({
  serverId: 1,
  serverName: 'awx2',
  kind: 'job',
  jobId: 700,
  jobName: 'nginx_config_audit',
  templateId: 42,
  status: 'running',
  started: '2026-10-03T08:00:00Z',
  created: '2026-10-03T08:00:00Z',
  executer: 'ayse',
  url: null,
  ageMinutes: 120,
  decision: 'cancel_failed',
  reason: 'İPTAL EDİLEMEDİ (AWX 403): yetki yok — tekrar denenmiyor',
  problem: true,
  ...over
});
const tick = (over: Record<string, unknown> = {}) => ({
  at: '2026-10-03T10:00:00Z',
  durationMs: 120,
  dryRun: false,
  config: { enabled: true, thresholdMinutes: 60, cancelQueued: false, templateCount: 2 },
  configError: null,
  usingLastGoodConfig: false,
  servers: [
    {
      serverId: 1,
      serverName: 'awx2',
      ok: true,
      error: null,
      running: 3,
      queued: 0,
      truncated: false
    }
  ],
  jobsTotal: 3,
  jobs: [
    job({}),
    job({
      jobId: 701,
      decision: 'still_running',
      reason: 'İPTAL İSTENDİ AMA DURMADI',
      problem: true
    }),
    job({
      jobId: 702,
      templateId: 99,
      jobName: 'envanter',
      decision: 'not_listed',
      reason: 'İzin listesinde değil',
      problem: false
    })
  ],
  attempts: [],
  ...over
});
const STATUS = {
  ok: true,
  instance: 'portal01:1234',
  configError: null,
  usingLastGoodConfig: false,
  lastTick: tick(),
  lastDryRun: null,
  attempts: [
    {
      at: '2026-10-03T10:00:00Z',
      serverName: 'awx2',
      kind: 'job',
      jobId: 700,
      jobName: 'nginx_config_audit',
      outcome: 'failed',
      ok: false,
      message: 'AWX 403',
      teams: 'gonderildi'
    },
    {
      at: '2026-10-03T09:00:00Z',
      serverName: 'awx2',
      kind: 'job',
      jobId: 650,
      jobName: 'nginx_config_audit',
      outcome: 'stopped',
      ok: true,
      message: 'doğrulandı',
      teams: null
    }
  ],
  open: { awaitingVerify: 0, stillRunning: 1, failed: 1 },
  watcher: {
    started: true,
    pollIntervalSeconds: 300,
    inFlight: false,
    lastTickStartedAt: null,
    lastTickFinishedAt: null,
    lastTickError: null
  },
  teamsConfigured: true
};
const PERMS = {
  ok: true,
  permissions: [
    {
      serverId: 1,
      templateId: 42,
      kind: 'job',
      name: 'nginx_config_audit',
      state: 'no_admin',
      message: 'EDEMEZ'
    },
    {
      serverId: 1,
      templateId: 43,
      kind: 'job',
      name: 'olculemeyen',
      state: 'unknown',
      message: 'Ölçülemedi'
    }
  ]
};

const TOKENS = {
  ok: true,
  encryptionKeyConfigured: true,
  readError: null,
  measured: true,
  servers: [
    {
      serverId: 1,
      serverName: 'awx2',
      serverKnown: true,
      defined: false,
      owner: null,
      setBy: null,
      setAt: null,
      lastVerify: null,
      invalid: false,
      invalidInfo: null
    }
  ]
};
const TANIMLI = {
  serverId: 1,
  serverName: 'awx2',
  serverKnown: true,
  defined: true,
  owner: 'denizkaya3',
  ownerIsSuperuser: false,
  setBy: 'admin_ayse',
  setAt: '2026-10-03T09:00:00Z',
  lastVerify: {
    at: '2026-10-03T09:00:00Z',
    ok: true,
    httpStatus: 200,
    result: 'gecerli',
    message: null,
    by: 'admin_ayse'
  },
  invalid: false,
  invalidInfo: null
};
// Kisisel iptal belirteci her kosuda uretilir (repoda sabit belirtec yok).
const SIR = sahteSir('KISISEL-');

let calls: { url: string; method: string; body?: string }[] = [];
function mockFetch(over: Partial<Record<string, Route>> = {}) {
  const routes: Record<string, Route> = {
    'GET /api/ansible/longjob-cancel': () =>
      json({
        ok: true,
        config: CFG,
        configError: null,
        usingLastGoodConfig: false,
        teamsConfigured: true
      }),
    'GET /api/ansible/longjob-cancel/templates': () => json(TEMPLATES),
    'GET /api/ansible/longjob-cancel/status': () => json(STATUS),
    'GET /api/ansible/longjob-cancel/permissions': () => json(PERMS),
    'GET /api/ansible/longjob-cancel/tokens': () => json(TOKENS),
    'POST /api/ansible/longjob-cancel/dry-run': () =>
      json({
        ok: true,
        result: tick({
          dryRun: true,
          jobs: [
            job({
              jobId: 900,
              decision: 'would_cancel',
              reason: 'gerçek taramada İPTAL EDİLİR',
              problem: false
            })
          ]
        })
      }),
    'PUT /api/ansible/longjob-cancel': (_u, init) =>
      json({
        ok: true,
        config: JSON.parse(String(init?.body)),
        permissions: PERMS.permissions,
        warnings: ["1 template'te Portal BAŞKALARININ başlattığı işleri iptal EDEMEZ"]
      }),
    ...over
  };
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      calls.push({ url, method, body: init?.body ? String(init.body) : undefined });
      const r = routes[`${method} ${url.split('?')[0]}`];
      if (!r) {
        return json({ ok: false, message: `rota yok: ${method} ${url}` }, 404);
      }
      return r(url, init) as Response;
    })
  );
}

beforeEach(() => mockFetch());
afterEach(() => vi.unstubAllGlobals());

describe('LongJobCancelPanel', () => {
  it('P1 İPTAL EDİLEMEDİ ve iptal sonrası hâlâ çalışıyor satırları kırmızı; ilgisiz satır kırmızı değil', async () => {
    render(<LongJobCancelPanel summary={[]} />);
    const son = await screen.findByTestId('ljc-tick');
    const kirmizi = son.querySelectorAll('tr[data-problem="1"]');
    expect(kirmizi).toHaveLength(2);
    for (const tr of Array.from(kirmizi)) {
      expect(tr.className).toMatch(/bg-red-50/);
    }
    expect(within(son).getByText('İPTAL EDİLEMEDİ')).toBeInTheDocument();
    expect(within(son).getByText('iptal sonrası hâlâ çalışıyor')).toBeInTheDocument();
    // izin listesinde olmayan iş varsayılan gizli; açılınca kırmızı DEĞİL
    fireEvent.click(within(son).getByText(/işi de göster/));
    const normal = son.querySelector('tr[data-problem="0"]');
    expect(normal?.className || '').not.toMatch(/bg-red/);
    // son denemeler: başarısız satır kırmızı
    const den = screen.getByTestId('ljc-attempts');
    expect(den.querySelector('tr[data-problem="1"]')?.className).toMatch(/bg-red-50/);
    expect(den.querySelector('tr[data-problem="0"]')?.className).not.toMatch(/bg-red/);
    // özet bandı
    expect(
      screen.getByText(/1 iş İPTAL EDİLEMEDİ ve AWX'te çalışmaya devam ediyor/)
    ).toBeInTheDocument();
  });

  it('P2 yetki rozeti: no_admin → "Admin YOK", unknown → "yetki ölçülemedi" (YOK değil)', async () => {
    render(<LongJobCancelPanel summary={[]} />);
    const c42 = await screen.findByTestId('ljc-chip-1:job:42');
    await waitFor(() => expect(within(c42).getByText(/Admin YOK/)).toBeInTheDocument(), {
      timeout: 3000
    });
    const c43 = screen.getByTestId('ljc-chip-1:job:43');
    expect(within(c43).getByText('yetki ölçülemedi')).toBeInTheDocument();
    expect(within(c43).queryByText(/Admin YOK/)).toBeNull();
    expect(
      calls.some(
        (c) => c.url.includes('/permissions?t=') && decodeURIComponent(c.url).includes('1:42:job')
      )
    ).toBe(true);
  });

  it('P3 "Şimdi kontrol et (kuru)" POST /dry-run çağırır ve sonucu ayrı başlıkla gösterir', async () => {
    render(<LongJobCancelPanel summary={[]} />);
    await screen.findByTestId('ljc-tick');
    fireEvent.click(screen.getByText('Şimdi kontrol et (kuru)'));
    const kuru = await screen.findByTestId('ljc-dry');
    expect(within(kuru).getByText(/hiçbir iş iptal EDİLMEDİ/)).toBeInTheDocument();
    expect(within(kuru).getByText('iptal edilirdi (kuru)')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([
      '/api/ansible/longjob-cancel/dry-run'
    ]);
  });

  it('P4 workflow template seçilir; PUT kind:workflow + cancelQueued taşır; yetki uyarısı gösterilir ama kayıt yapılır', async () => {
    render(<LongJobCancelPanel summary={[]} />);
    const wf = await screen.findByLabelText('workflow gece_bakim_wf');
    fireEvent.click(wf);
    fireEvent.click(screen.getByLabelText(/Kuyrukta takılı işler/));
    await waitFor(() =>
      expect((screen.getByTestId('ljc-save') as HTMLButtonElement).disabled).toBe(false)
    );
    fireEvent.click(screen.getByTestId('ljc-save'));
    const m = await screen.findByTestId('ljc-msg');
    expect(m.textContent).toMatch(/Kaydedildi/);
    expect(m.textContent).toMatch(/EDEMEZ/);
    const put = calls.find((c) => c.method === 'PUT');
    const body = JSON.parse(put?.body || '{}');
    expect(body.cancelQueued).toBe(true);
    expect(body.templates).toContainEqual({
      serverId: 1,
      templateId: 55,
      kind: 'workflow',
      name: 'gece_bakim_wf'
    });
  });

  it('P5 yapılandırma okunamadı bandı; izleyici başlatılmamışsa kırmızı bant; config alınamazsa Kaydet kapalı', async () => {
    mockFetch({
      'GET /api/ansible/longjob-cancel': () =>
        json({
          ok: true,
          config: CFG,
          configError: { at: 'x', message: 'Failed to connect' },
          usingLastGoodConfig: true
        }),
      'GET /api/ansible/longjob-cancel/status': () =>
        json({ ...STATUS, watcher: { ...STATUS.watcher, started: false } })
    });
    const { unmount } = render(<LongJobCancelPanel summary={[]} />);
    expect(
      await screen.findByText(/Yapılandırma okunamadı \(DB\): Failed to connect/)
    ).toBeInTheDocument();
    expect(await screen.findByText(/İzleyici BAŞLATILMAMIŞ/)).toBeInTheDocument();
    unmount();

    mockFetch({
      'GET /api/ansible/longjob-cancel': () => json({ ok: false, message: 'DB yok' }, 503)
    });
    render(<LongJobCancelPanel summary={[]} />);
    expect(await screen.findByText('DB yok')).toBeInTheDocument();
    expect((screen.getByTestId('ljc-save') as HTMLButtonElement).disabled).toBe(true);
  });

  it('P16 ayar okunamazsa "kapalı" ve "0 seçili" denmez, alanlar kapalıdır; tekrar denenince ayar gelir', async () => {
    let okunur = false;
    mockFetch({
      'GET /api/ansible/longjob-cancel': () =>
        okunur
          ? json({ ok: true, config: { ...CFG, enabled: true }, configError: null })
          : json({ ok: false, message: 'DB yok' }, 503)
    });
    render(<LongJobCancelPanel summary={[]} />);
    const kutu = await screen.findByTestId('ljc-ayar-hatasi');
    expect(kutu.textContent).toContain('Otomatik iptal ayarı okunamadı');
    expect(screen.getByText('Otomatik iptal: ayar okunamadı')).toBeInTheDocument();
    expect(screen.queryByText('Otomatik iptal kapalı')).toBeNull();
    expect(screen.queryByText(/template seçili$/)).toBeNull();
    const alanlar = () => [
      screen.getByLabelText(/^Otomatik iptal/),
      screen.getByLabelText('Eşik (dakika)'),
      screen.getByLabelText(/Kuyrukta takılı işler/),
      ...screen.getAllByRole('checkbox', { name: /^(workflow )?[a-z_]+$/ })
    ];
    await waitFor(() => expect(alanlar().length).toBeGreaterThan(3));
    expect(alanlar().filter((a) => !(a as HTMLInputElement).disabled)).toEqual([]);
    okunur = true;
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Otomatik iptal AÇIK')).toBeInTheDocument();
    expect(screen.queryByTestId('ljc-ayar-hatasi')).toBeNull();
    expect(screen.getByText(/template seçili$/)).toBeInTheDocument();
    expect(alanlar().filter((a) => (a as HTMLInputElement).disabled)).toEqual([]);
  });

  it('P17 ayar yoldayken "kapalı" denmez', async () => {
    const yolda = ertelenen<Response>();
    mockFetch();
    const asil = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((u: RequestInfo | URL, i?: RequestInit) =>
        String(u) === '/api/ansible/longjob-cancel' ? yolda.soz : asil(u, i)
      )
    );
    render(<LongJobCancelPanel summary={[]} />);
    expect(await screen.findByText('Otomatik iptal: ayar okunuyor…')).toBeInTheDocument();
    expect(screen.queryByText('Otomatik iptal kapalı')).toBeNull();
    // Yavas ayar durumu bekletmez.
    expect(await screen.findByText(/İzleyici çalışıyor/)).toBeInTheDocument();
    await act(async () =>
      yolda.coz(json({ ok: true, config: CFG, configError: null }) as unknown as Response)
    );
    expect(await screen.findByText(/^Otomatik iptal (AÇIK|kapalı)$/)).toBeInTheDocument();
  });

  it('P18 template listesi okunamazsa eksik olan söylenir; sunucusu okunamayan kartta "template yok" yazmaz', async () => {
    let okunur = false;
    mockFetch({
      'GET /api/ansible/longjob-cancel/templates': () =>
        okunur
          ? json({
              ok: true,
              servers: [
                { serverId: 1, serverName: 'awx2', ok: true, templates: [] },
                { serverId: 2, serverName: 'awx9', ok: false, error: 'ag koptu', templates: [] }
              ]
            })
          : json({ ok: false, message: 'AWX yanıt vermedi' }, 502)
    });
    const ozet = [
      {
        serverId: 1,
        serverName: 'awx2',
        ok: true,
        templates: [{ id: 5, name: 'ozetten_gelen' }] as never[]
      }
    ];
    const { unmount } = render(<LongJobCancelPanel summary={ozet} />);
    const kutu = await screen.findByTestId('ljc-sablon-hatasi');
    expect(kutu.textContent).toContain("Workflow template'leri okunamadı");
    expect(kutu.textContent).toContain('AWX yanıt vermedi');
    expect(screen.getByText('ozetten_gelen')).toBeInTheDocument();
    okunur = true;
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText(/ag koptu/)).toBeInTheDocument();
    expect(screen.queryByTestId('ljc-sablon-hatasi')).toBeNull();
    // Yalniz okunan ve bos olan sunucu "template yok" der.
    expect(screen.getAllByText('template yok')).toHaveLength(1);
    unmount();
    // Istegin kendisi koparsa da ayni kutu; ozet de yoksa listenin tamami okunamamistir.
    mockFetch({
      'GET /api/ansible/longjob-cancel/templates': () => {
        throw new Error('istek koptu');
      }
    });
    render(<LongJobCancelPanel summary={[]} />);
    const tumu = await screen.findByTestId('ljc-sablon-hatasi');
    expect(tumu.textContent).toContain('Template listesi okunamadı');
    expect(tumu.textContent).toContain('istek koptu');
  });

  it('P19 iptal token\'ı: kayıt ölçülemediyse "tanımlı değil" denmez; durum okunamazsa tekrar denenir', async () => {
    let yanit = () => json({ ok: false, message: 'DB yok' }, 503);
    mockFetch({ 'GET /api/ansible/longjob-cancel/tokens': () => yanit() });
    render(<LongJobCancelPanel summary={[]} />);
    const kutu = await screen.findByTestId('ljc-token-hatasi');
    expect(kutu.textContent).toContain("İptal token'ı durumu okunamadı");
    expect(kutu.textContent).toContain('DB yok');
    expect(screen.queryByText(/durumu okunuyor/)).toBeNull();
    yanit = () =>
      json({
        ...TOKENS,
        measured: false,
        readError: { at: '2026-10-03T09:00:00Z', message: 'baglanti yok' }
      });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    const satir = await screen.findByTestId('ljc-token-row-1');
    expect(within(satir).getByText('ölçülemedi')).toBeInTheDocument();
    expect(within(satir).queryByText('tanımlı değil')).toBeNull();
    expect(screen.queryByTestId('ljc-token-hatasi')).toBeNull();
    expect(screen.getByText(/tanımlı olup olmadığı ÖLÇÜLEMEDİ/)).toBeInTheDocument();
  });

  it("P19b iptal token'ı: doğrulamadan sonraki okuma düşerse satırlar kalır, eski olduğu yazılır", async () => {
    let okunur = true;
    mockFetch({
      'GET /api/ansible/longjob-cancel/tokens': () =>
        okunur
          ? json({ ...TOKENS, servers: [TANIMLI] })
          : json({ ok: false, message: 'ag koptu' }, 503),
      'POST /api/ansible/longjob-cancel/tokens/1/verify': () =>
        json({ ok: true, result: { ok: true, owner: 'svc_iptal' } })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const satir = await screen.findByTestId('ljc-token-row-1');
    okunur = false;
    fireEvent.click(within(satir).getByRole('button', { name: 'Doğrula' }));
    const kutu = await screen.findByTestId('ljc-token-hatasi');
    expect(kutu.textContent).toContain('tazelenemedi; bilgi önceki okumadan');
    expect(screen.getByTestId('ljc-token-row-1')).toBeInTheDocument();
  });

  it('P20 durum tazelenemezse eldeki bilginin eski olduğu yazılır', async () => {
    let okunur = true;
    mockFetch({
      'GET /api/ansible/longjob-cancel/status': () =>
        okunur ? json(STATUS) : json({ ok: false, message: 'ag koptu' }, 503)
    });
    render(<LongJobCancelPanel summary={[]} />);
    expect(await screen.findByText(/İzleyici çalışıyor/)).toBeInTheDocument();
    okunur = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(
      await screen.findByText('Durum tazelenemedi; bilgi önceki okumadan: ag koptu')
    ).toBeInTheDocument();
    expect(screen.getByText(/İzleyici çalışıyor/)).toBeInTheDocument();
  });

  it('P6 workflow seçilince alt işleri de keser uyarısı çıkar; açıklama "hiçbir zaman" demez', async () => {
    render(<LongJobCancelPanel summary={[]} />);
    const wf = await screen.findByLabelText('workflow gece_bakim_wf');
    expect(screen.queryByTestId('ljc-wf-warning')).toBeNull();
    fireEvent.click(wf);
    const uyari = await screen.findByTestId('ljc-wf-warning');
    expect(uyari.textContent).toMatch(/gece_bakim_wf/);
    expect(uyari.textContent).toMatch(/tüm alt işlerini de keser/);
    expect(document.body.textContent || '').not.toMatch(/hiçbir zaman/);
  });

  it('P7 Admin ✓ rozeti: token kapsamı ölçülemiyorsa bunu söyler; write ise söylemez', async () => {
    mockFetch({
      'GET /api/ansible/longjob-cancel/permissions': () =>
        json({
          ok: true,
          permissions: [
            {
              serverId: 1,
              templateId: 42,
              kind: 'job',
              name: 'nginx_config_audit',
              state: 'admin',
              tokenScope: 'unknown',
              message: 'x'
            },
            {
              serverId: 1,
              templateId: 43,
              kind: 'job',
              name: 'olculemeyen',
              state: 'admin',
              tokenScope: 'write',
              message: 'y'
            }
          ]
        })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const c42 = await screen.findByTestId('ljc-chip-1:job:42');
    await waitFor(() => expect(within(c42).getByText('Admin ✓')).toBeInTheDocument(), {
      timeout: 3000
    });
    expect(within(c42).getByText('token kapsamı ölçülemedi')).toBeInTheDocument();
    const c43 = screen.getByTestId('ljc-chip-1:job:43');
    expect(within(c43).getByText('Admin ✓')).toBeInTheDocument();
    expect(within(c43).queryByText('token kapsamı ölçülemedi')).toBeNull();
  });

  it('P8 tarama sağlığı bandı; işsiz deneme satırı "#undefined" yazmaz; kendiliğinden bitti etiketi; doğrulanamayan kayıt notu', async () => {
    mockFetch({
      'GET /api/ansible/longjob-cancel/status': () =>
        json({
          ...STATUS,
          lastTick: tick({ verify: { asked: 1, measured: 0, unmeasured: 1 } }),
          scanHealth: [
            {
              serverId: 1,
              serverName: 'awx2',
              kind: 'workflow',
              fails: 3,
              since: 'x',
              alerted: true,
              lastError: 'AWX HTTP 401: Invalid token.',
              threshold: 3
            }
          ],
          open: { ...STATUS.open, scanFailing: 1 },
          attempts: [
            {
              at: '2026-10-03T10:05:00Z',
              serverName: 'awx2',
              kind: 'workflow',
              outcome: 'scan_failed',
              ok: false,
              message: 'OTOMATİK İPTAL ÇALIŞMIYOR',
              teams: 'gonderildi'
            },
            {
              at: '2026-10-03T10:00:00Z',
              serverName: 'awx2',
              kind: 'job',
              jobId: 650,
              jobName: 'nginx_config_audit',
              outcome: 'finished',
              ok: true,
              message: 'kendiliğinden bitti',
              teams: null
            }
          ]
        })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const band = await screen.findByTestId('ljc-scan-failing');
    expect(band.textContent).toMatch(/OTOMATİK İPTAL ÇALIŞMIYOR/);
    expect(band.textContent).toMatch(/awx2 workflow job listesi 3 taramadır okunamıyor/);
    expect(band.textContent).toMatch(/401/);
    const den = screen.getByTestId('ljc-attempts');
    expect(den.textContent).not.toMatch(/#undefined/);
    expect(den.textContent).toMatch(/workflow job listesi/);
    expect(within(den).getByText('TARANAMIYOR — otomatik iptal çalışmıyor')).toBeInTheDocument();
    expect(within(den).getByText('kendiliğinden bitti (iptal doğrulanamadı)')).toBeInTheDocument();
    expect(den.querySelector('tr[data-problem="1"]')?.className).toMatch(/bg-red-50/);
    expect(screen.getByTestId('ljc-unverified').textContent).toMatch(/1 iptal kaydı doğrulanamadı/);
  });
  it("P9 iptal token'ı yalnız yazılır: PUT {token}; kayıttan sonra kutu boşalır ve değer ekranda görünmez", async () => {
    let tanimli = false;
    mockFetch({
      'GET /api/ansible/longjob-cancel/tokens': () =>
        json({ ...TOKENS, servers: [tanimli ? TANIMLI : TOKENS.servers[0]] }),
      'PUT /api/ansible/longjob-cancel/tokens/1': () => {
        tanimli = true;
        return json({ ok: true, owner: 'denizkaya3', ownerIsSuperuser: false, token: TANIMLI });
      }
    });
    render(<LongJobCancelPanel summary={[]} />);
    const sec = await screen.findByTestId('ljc-token-section');
    expect(within(sec).getByTestId('ljc-token-warning').textContent).toBe(
      'Kişisel token geçici çözümdür; Portal servis kullanıcısına template Admin rolü verilince silin.'
    );
    const row = await within(sec).findByTestId('ljc-token-row-1');
    expect(within(row).getByText('tanımlı değil')).toBeInTheDocument();
    const input = within(row).getByLabelText("awx2 iptal token'ı") as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: SIR } });
    fireEvent.click(within(row).getByText('Kaydet'));
    const m = await screen.findByTestId('ljc-token-msg-1');
    expect(m.textContent).toMatch(/token sahibi denizkaya3/);
    const put = calls.find(
      (c) => c.method === 'PUT' && c.url === '/api/ansible/longjob-cancel/tokens/1'
    );
    expect(JSON.parse(put?.body || '{}')).toEqual({ token: SIR });
    expect(put?.url).not.toContain(SIR);
    await waitFor(() =>
      expect(within(screen.getByTestId('ljc-token-row-1')).getByText('tanımlı')).toBeInTheDocument()
    );
    const row2 = screen.getByTestId('ljc-token-row-1');
    expect((within(row2).getByLabelText("awx2 iptal token'ı") as HTMLInputElement).value).toBe('');
    expect(row2.textContent).toMatch(/Token sahibi: denizkaya3/);
    expect(row2.textContent).toMatch(/giren: admin_ayse/);
    expect(row2.textContent).toMatch(/son doğrulama: geçerli/);
    expect(document.body.innerHTML).not.toContain(SIR);
  });

  it('P10 Sil onaylanırsa DELETE, onaylanmazsa hiçbir şey; Doğrula POST /verify', async () => {
    mockFetch({
      'GET /api/ansible/longjob-cancel/tokens': () => json({ ...TOKENS, servers: [TANIMLI] }),
      'DELETE /api/ansible/longjob-cancel/tokens/1': () => json({ ok: true, deleted: true }),
      'POST /api/ansible/longjob-cancel/tokens/1/verify': () =>
        json({
          ok: true,
          result: {
            ok: false,
            measured: true,
            owner: 'denizkaya3',
            httpStatus: 401,
            message: "İPTAL TOKEN'I GEÇERSİZ (AWX 401)"
          },
          token: TANIMLI
        })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const row = await screen.findByTestId('ljc-token-row-1');
    fireEvent.click(within(row).getByText('Sil'));
    // Portal ici onay penceresi (2026-11-08; eskiden window.confirm): Iptal -> silme yok.
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'İptal' })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(row).getByText('Sil'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sil' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.url === '/api/ansible/longjob-cancel/tokens/1')
      ).toBe(true)
    );
    await waitFor(() =>
      expect(
        (within(screen.getByTestId('ljc-token-row-1')).getByText('Doğrula') as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
    fireEvent.click(within(screen.getByTestId('ljc-token-row-1')).getByText('Doğrula'));
    await waitFor(() =>
      expect(screen.getByTestId('ljc-token-msg-1').textContent).toMatch(/İPTAL TOKEN'I GEÇERSİZ/)
    );
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url === '/api/ansible/longjob-cancel/tokens/1/verify'
      )
    ).toBe(true);
  });

  it('P11 şifreleme anahtarı yoksa kırmızı not ve Kaydet kapalı', async () => {
    mockFetch({
      'GET /api/ansible/longjob-cancel/tokens': () =>
        json({ ...TOKENS, encryptionKeyConfigured: false })
    });
    render(<LongJobCancelPanel summary={[]} />);
    expect((await screen.findByTestId('ljc-token-nokey')).textContent).toMatch(
      /ENV_OVERRIDES_ENCRYPTION_KEY tanımlı değil/
    );
    const row = screen.getByTestId('ljc-token-row-1');
    expect((within(row).getByLabelText("awx2 iptal token'ı") as HTMLInputElement).disabled).toBe(
      true
    );
    expect((within(row).getByText('Kaydet') as HTMLButtonElement).disabled).toBe(true);
  });

  it("P12 Durum: İPTAL TOKEN'I GEÇERSİZ bandı ve token satırında rozet", async () => {
    const gecersiz = {
      ...TANIMLI,
      invalid: true,
      invalidInfo: { at: 'x', httpStatus: 401, message: 'AWX 401' }
    };
    mockFetch({
      'GET /api/ansible/longjob-cancel/tokens': () => json({ ...TOKENS, servers: [gecersiz] }),
      'GET /api/ansible/longjob-cancel/status': () =>
        json({
          ...STATUS,
          cancelTokens: { measured: true, readError: null, tokens: [gecersiz] },
          open: { ...STATUS.open, tokenInvalid: 1 }
        })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const band = await screen.findByTestId('ljc-token-invalid');
    expect(band.textContent).toMatch(/İPTAL TOKEN'I GEÇERSİZ/);
    expect(band.textContent).toContain('awx2 (denizkaya3)');
    const row = await screen.findByTestId('ljc-token-row-1');
    expect(within(row).getByText("İPTAL TOKEN'I GEÇERSİZ")).toBeInTheDocument();
  });

  it('P13 yetki rozeti token sahibini yazar; token kaydedilince rozetler yeniden ölçülür', async () => {
    let n = 0;
    mockFetch({
      'GET /api/ansible/longjob-cancel/permissions': () => {
        n++;
        return json({
          ok: true,
          permissions: [
            {
              serverId: 1,
              templateId: 42,
              kind: 'job',
              name: 'nginx_config_audit',
              state: 'admin',
              tokenScope: 'unknown',
              via: 'cancel_token',
              tokenOwner: 'denizkaya3',
              message: 'x'
            },
            {
              serverId: 1,
              templateId: 43,
              kind: 'job',
              name: 'olculemeyen',
              state: 'no_admin',
              via: 'cancel_token',
              tokenOwner: 'denizkaya3',
              message: 'y'
            }
          ]
        });
      },
      'PUT /api/ansible/longjob-cancel/tokens/1': () =>
        json({ ok: true, owner: 'denizkaya3', token: TANIMLI })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const c42 = await screen.findByTestId('ljc-chip-1:job:42');
    await waitFor(() => expect(within(c42).getByText("denizkaya3 token'ı")).toBeInTheDocument(), {
      timeout: 3000
    });
    const c43 = screen.getByTestId('ljc-chip-1:job:43');
    expect(c43.textContent).toContain('Admin YOK (denizkaya3)');
    const once = n;
    const row = await screen.findByTestId('ljc-token-row-1');
    fireEvent.change(within(row).getByLabelText("awx2 iptal token'ı"), {
      target: { value: SIR }
    });
    fireEvent.click(within(row).getByText('Kaydet'));
    await waitFor(() => expect(n).toBeGreaterThan(once), { timeout: 3000 });
  });

  it('P14 sunucunun AWX adresi değiştiyse satır "ADRES DEĞİŞTİ" der, bağlı adresi ve nedeni gösterir (GEÇERSİZ demez)', async () => {
    const msg =
      "İPTAL TOKEN'I BU AWX ADRESİ İÇİN KAYDEDİLMEDİ (denizkaya3): token https://awx-eski.example/api/v2 adresi için girildi, sunucu şimdi https://awx-yeni.example/api/v2 adresini gösteriyor";
    const degisti = {
      ...TANIMLI,
      invalid: true,
      boundTo: 'https://awx-eski.example/api/v2',
      addressChanged: true,
      addressMessage: msg
    };
    mockFetch({
      'GET /api/ansible/longjob-cancel/tokens': () => json({ ...TOKENS, servers: [degisti] })
    });
    render(<LongJobCancelPanel summary={[]} />);
    const row = await screen.findByTestId('ljc-token-row-1');
    expect(within(row).getByTestId('ljc-token-invalid-1').textContent).toBe(
      'ADRES DEĞİŞTİ — token gönderilmiyor'
    );
    expect(row.textContent).toContain('bağlı AWX adresi: https://awx-eski.example/api/v2');
    expect(within(row).getByTestId('ljc-token-address-1').textContent).toBe(msg);
    expect(row.textContent).not.toMatch(/İPTAL TOKEN'I GEÇERSİZ/);
  });
});

// BİÇİM DENETİMİ (2026-10-23): gerçek tarayıcı taraması "ok:true ama alan yok" yanıtında
// Admin sayfasının ÇÖKTÜĞÜNÜ buldu (`status.open.stillRunning`). Panel artık okunamadı der.
describe('yarım durum yanıtı', () => {
  it('P-B1 ok:true ama `open` yok: panel çökmez, durum okunamadı yazılır', async () => {
    mockFetch({ 'GET /api/ansible/longjob-cancel/status': () => json({ ok: true }) });
    render(<LongJobCancelPanel summary={[]} />);
    expect(
      await screen.findByText(/Durum alınamadı: sunucu yanıtında beklenen alanlar yok/)
    ).toBeTruthy();
  });
});
