// src/components/self_service/__tests__/taleplerim-sayac.test.tsx — "Taleplerim" kartinda Smart
// onayi zaman asimi sayaci (2026-10-15).
//
// Kullanici: "Smart onayinda beklerken bir zaman asimi sayaci olsun ... cita figuru sayacin basinda
// yurusun sonuna dogru kosmaya baslasin."
//   TS1 PENDING talepte kompakt sayac var (kalan sure SUNUCU saatine gore); LAUNCHED ve LAUNCHING
//       talepte yok; genel sure siniri varken ust bilgi "Süre sınırı yok" DEMEZ
//   TS4 OpsX production (deadlineKaynak 'islem') talebi varken de "Süre sınırı yok" DENMEZ
//   TS2 son tarihi olmayan bekleyen talep: sayac gecen sureyi gosterir, ust bilgi "Süre sınırı yok"
//   TS3 (2026-10-15 denetim) daralt / genislet: kartlar yenileme yaniti gelmeden saklanmis yanitla
//       kurulur; kalan sure yine gercek kalan, taze yanit gelince de kaymaz
//   TS5 okunamayan talep ayrintisi bos kalmaz: sebep + "Tekrar dene"; hata baska talebe tasinmaz
//   TS6 okunamayan is ciktisi: ayni; gec biten okuma, sonra acilan talebin gostergesini kapatmaz
//   TS7 canli takip (3 sn) ciktiyi okuyunca okuma hatasi kalkar
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, act } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({
  smartTicketsMine: vi.fn(),
  smartTicketDetail: vi.fn(),
  ssJobStatus: vi.fn(),
  cancelSmartTicket: vi.fn()
}));
vi.mock('@/api/ansibleApi', () => ({ ansibleApi: api }));
import RequestsSidePanel from '../RequestsSidePanel';

const SUNUCU = '2026-10-15T08:20:19.000Z';
// Istemci saati sunucudan 10 dk GERIDE: kayma duzeltilmezse "Kalan 19:41" gorunurdu.
const ISTEMCI = Date.parse(SUNUCU) - 10 * 60_000;

const talep = (o: Record<string, unknown>) => ({
  createdAt: '2026-10-15T08:00:00.000Z',
  smartStateName: null,
  jobId: null,
  errorMessage: null,
  resolvedAt: null,
  externalTicketId: null,
  deadline: null,
  deadlineKaynak: null,
  ...o
});

const kart = (ad: string) => screen.getByText(ad).closest('.rounded-lg') as HTMLElement;

beforeEach(() => {
  for (const f of Object.values(api)) {
    f.mockReset();
  }
  try {
    window.localStorage.clear();
  } catch {
    /* yoksay */
  }
  // Yalniz Date sahte: setInterval / setTimeout gercek kalir (findBy* calissin), saat donuk.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(ISTEMCI));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Taleplerim zaman asimi sayaci', () => {
  it('TS1 PENDING talepte kompakt sayac var; LAUNCHED ve LAUNCHING talepte yok', async () => {
    api.smartTicketsMine.mockResolvedValue({
      ok: true,
      serverNow: SUNUCU,
      tickets: [
        talep({
          id: 1,
          status: 'PENDING',
          templateName: 'JBoss restart',
          deadline: '2026-10-15T08:30:00.000Z',
          deadlineKaynak: 'genel'
        }),
        talep({
          id: 2,
          status: 'LAUNCHED',
          templateName: 'Log temizle',
          jobId: 55,
          resolvedAt: '2026-10-15T08:05:00.000Z'
        }),
        // LAUNCHING'de sunucu deadline doner (sozlesme) ama poller sureyi uygulamaz -> sayac yok.
        talep({
          id: 3,
          status: 'LAUNCHING',
          templateName: 'Disk temizle',
          deadline: '2026-10-15T08:30:00.000Z',
          deadlineKaynak: 'genel'
        })
      ]
    });
    render(<RequestsSidePanel />);
    await screen.findByText('JBoss restart');

    const bekleyen = kart('JBoss restart');
    const sayac = within(bekleyen).getByRole('timer');
    expect(sayac).toHaveClass('sbs--kompakt');
    expect(within(sayac).getByTestId('sbs-metin').textContent).toBe('Kalan 09:41');
    expect(sayac).toHaveAttribute('data-evre', 'yuru'); // 30 dk'lik surede kalan 09:41 > %25 (7:30)
    expect(screen.getAllByRole('timer')).toHaveLength(1);
    expect(within(kart('Log temizle')).queryByRole('timer')).toBeNull();
    expect(within(kart('Disk temizle')).queryByRole('timer')).toBeNull();

    expect(screen.getByText(/Süre sınırı var/)).toBeTruthy();
    expect(screen.queryByText(/Süre sınırı yok/)).toBeNull();
  });

  it('TS4 OpsX production talebi (islem kurali, 15 dk): ust bilgi "Süre sınırı yok" DEMEZ', async () => {
    api.smartTicketsMine.mockResolvedValue({
      ok: true,
      serverNow: SUNUCU,
      tickets: [
        talep({
          id: 6,
          status: 'PENDING',
          templateName: 'OpsX: restart',
          deadline: '2026-10-15T08:30:00.000Z',
          deadlineKaynak: 'islem'
        })
      ]
    });
    render(<RequestsSidePanel />);
    await screen.findByText('OpsX: restart');
    expect(within(kart('OpsX: restart')).getByRole('timer')).toHaveAttribute('data-kip', 'geri');
    expect(screen.getByText(/Süre sınırı var/)).toBeTruthy();
    expect(screen.queryByText(/Süre sınırı yok/)).toBeNull();
  });

  it('TS2 son tarihi olmayan bekleyen talep: gecen sure, "Süre sınırı yok"', async () => {
    api.smartTicketsMine.mockResolvedValue({
      ok: true,
      serverNow: SUNUCU,
      tickets: [talep({ id: 4, status: 'PENDING', templateName: 'WAS restart' })]
    });
    render(<RequestsSidePanel />);
    await screen.findByText('WAS restart');
    const sayac = within(kart('WAS restart')).getByRole('timer');
    expect(sayac).toHaveAttribute('data-kip', 'sinirsiz');
    expect(within(sayac).getByTestId('sbs-metin').textContent).toBe('Bekliyor 20 dk');
    expect(screen.getByText(/Süre sınırı yok/)).toBeTruthy();
  });

  it('TS3 daralt / genislet: saklanmis yanitla kurulan sayac gercek kalani gosterir', async () => {
    const bekleyen = talep({
      id: 5,
      status: 'PENDING',
      templateName: 'JBoss restart',
      deadline: '2026-10-15T08:30:00.000Z',
      deadlineKaynak: 'genel'
    });
    api.smartTicketsMine.mockResolvedValueOnce({
      ok: true,
      serverNow: SUNUCU,
      tickets: [bekleyen]
    });
    render(<RequestsSidePanel />);
    await screen.findByText('JBoss restart');
    const metin = () =>
      within(within(kart('JBoss restart')).getByRole('timer')).getByTestId('sbs-metin').textContent;
    expect(metin()).toBe('Kalan 09:41');

    fireEvent.click(screen.getByTitle('Daralt'));
    vi.setSystemTime(new Date(ISTEMCI + 14_000)); // 14 sn daraltilmis
    // Genisletince yenileme istenir; yaniti BILEREK bekletilir - kartlar once saklanmis yanitla cizilir.
    let yanitla: (v: unknown) => void = () => {};
    api.smartTicketsMine.mockReturnValueOnce(new Promise((r) => (yanitla = r)));
    fireEvent.click(screen.getByTitle("Taleplerim'i genişlet"));
    await screen.findByText('JBoss restart');
    expect(metin()).toBe('Kalan 09:27');

    // Taze yanit (sunucu saati de 14 sn ilerledi): sayi degismez.
    await act(async () => {
      yanitla({ ok: true, serverNow: '2026-10-15T08:20:33.000Z', tickets: [bekleyen] });
    });
    expect(metin()).toBe('Kalan 09:27');
  });
});

describe('Taleplerim ayrintisi ve is ciktisi', () => {
  const ayrinti = (ek: Record<string, unknown> = {}) => ({
    ok: true,
    templateName: 'JBoss restart',
    extraVars: { hedef: 'web-01' },
    awxServerId: 3,
    ...ek
  });
  const ac = async (...adlar: string[]) => {
    api.smartTicketsMine.mockResolvedValue({
      ok: true,
      serverNow: SUNUCU,
      tickets: adlar.map((templateName, i) =>
        talep({ id: i + 1, status: 'LAUNCHED', templateName, jobId: 50 + i })
      )
    });
    render(<RequestsSidePanel />);
    await screen.findByText(adlar[0]);
  };
  const tikla = (ad: string) => fireEvent.click(screen.getByText(ad));
  const tekrar = () => fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));

  it('TS5 okunamayan ayrinti sebebiyle gorunur; tekrar denenir, baska talebe tasinmaz', async () => {
    api.smartTicketDetail
      .mockResolvedValueOnce({ ok: false, message: 'Kayıt okunamadı (örnek).' })
      .mockResolvedValue(ayrinti());
    await ac('JBoss restart', 'Log temizle');
    tikla('JBoss restart');
    const kutu = await screen.findByTestId('talep-detay-hatasi');
    expect(kutu.textContent).toMatch(/Kayıt okunamadı \(örnek\)\./);
    tikla('Log temizle');
    expect(await screen.findByText(/web-01/)).toBeTruthy();
    expect(screen.queryByTestId('talep-detay-hatasi')).toBeNull();

    api.smartTicketDetail.mockReset().mockRejectedValueOnce(new Error('ağ yok'));
    tikla('JBoss restart');
    expect((await screen.findByTestId('talep-detay-hatasi')).textContent).toMatch(/ağ yok/);
    api.smartTicketDetail.mockResolvedValueOnce(ayrinti());
    tekrar();
    expect(await screen.findByText(/web-01/)).toBeTruthy();
    expect(screen.queryByTestId('talep-detay-hatasi')).toBeNull();
  });

  it('TS5b once acilan talebin gec gelen hatasi, acik olanin sebebini ve gostergesini silmez', async () => {
    const [ilk, ikinci] = [ertelenen(), ertelenen()];
    api.smartTicketDetail.mockReturnValueOnce(ilk.soz).mockReturnValueOnce(ikinci.soz);
    await ac('JBoss restart', 'Log temizle');
    tikla('JBoss restart');
    tikla('Log temizle');
    await act(async () => ikinci.coz({ ok: false, message: 'Yetkiniz yok.' }));
    await act(async () => ilk.dusur(new Error('ilk talebin hatasi')));
    expect(screen.getByTestId('talep-detay-hatasi').textContent).toMatch(/Yetkiniz yok\./);
  });

  it('TS6 okunamayan is ciktisi sebebiyle gorunur; gec biten okuma baskasinin yerine gecmez', async () => {
    api.smartTicketDetail.mockResolvedValue(ayrinti());
    const ilk = ertelenen();
    const ikinci = ertelenen();
    api.ssJobStatus.mockImplementation((_s: number, is: number) =>
      is === 50 ? ilk.soz : ikinci.soz
    );
    await ac('JBoss restart', 'Log temizle');
    const ciktiAc = async (ad: string) => {
      tikla(ad);
      fireEvent.click(await screen.findByRole('button', { name: 'Job Çıktısını Gör' }));
    };
    await ciktiAc('JBoss restart');
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await ciktiAc('Log temizle');
    // Ilk talebin gec gelen hatasi ikinci talebin penceresine yazilmaz, gostergesini kapatmaz.
    await act(async () => ilk.dusur(new Error('ilk isin hatasi')));
    expect(screen.queryByText('ilk isin hatasi')).toBeNull();
    expect(document.querySelectorAll('.animate-spin').length).toBeGreaterThan(0);
    await act(async () => ikinci.coz({ ok: false, message: 'AWX yanıt vermedi.' }));
    const kutu = await screen.findByTestId('job-ciktisi-hatasi');
    expect(kutu.textContent).toMatch(/Job çıktısı okunamadı.*AWX yanıt vermedi\./);
    // Yeniden okunurken onceki sebep degil gosterge cizilir.
    const yeniden = ertelenen();
    api.ssJobStatus.mockReturnValueOnce(yeniden.soz);
    tekrar();
    expect(screen.queryByTestId('job-ciktisi-hatasi')).toBeNull();
    expect(document.querySelectorAll('.animate-spin').length).toBeGreaterThan(0);
    await act(async () => yeniden.coz({ ok: true, status: 'successful', output: 'PLAY RECAP' }));
    expect(screen.getAllByText(/PLAY RECAP/).length).toBeGreaterThan(0);
    expect(document.querySelectorAll('.animate-spin')).toHaveLength(0);
    expect(api.ssJobStatus).toHaveBeenLastCalledWith(3, 51);
  });

  it('TS6b onceki isin gec gelen hatasi, acik pencerenin sebebini silmez', async () => {
    api.smartTicketDetail.mockResolvedValue(ayrinti());
    const ilk = ertelenen();
    api.ssJobStatus
      .mockReturnValueOnce(ilk.soz)
      .mockResolvedValue({ ok: false, message: 'AWX yanıt vermedi.' });
    await ac('JBoss restart', 'Log temizle');
    tikla('JBoss restart');
    fireEvent.click(await screen.findByRole('button', { name: 'Job Çıktısını Gör' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    tikla('Log temizle');
    fireEvent.click(await screen.findByRole('button', { name: 'Job Çıktısını Gör' }));
    expect(await screen.findByTestId('job-ciktisi-hatasi')).toBeTruthy();
    await act(async () => ilk.dusur(new Error('ilk isin hatasi')));
    expect(screen.getByTestId('job-ciktisi-hatasi').textContent).toMatch(/AWX yanıt vermedi\./);
  });

  it('TS7 canli takip ciktiyi okuyunca onceki okuma hatasi kalkar', async () => {
    const araliklar = vi.spyOn(window, 'setInterval');
    api.smartTicketDetail.mockResolvedValue(ayrinti());
    api.ssJobStatus
      .mockResolvedValueOnce({ ok: false, message: 'AWX yanıt vermedi.' })
      .mockResolvedValue({ ok: true, status: 'running', output: 'TASK [kur]' });
    await ac('JBoss restart');
    tikla('JBoss restart');
    fireEvent.click(await screen.findByRole('button', { name: 'Job Çıktısını Gör' }));
    expect(await screen.findByTestId('job-ciktisi-hatasi')).toBeTruthy();
    const yokla = araliklar.mock.calls.filter((c) => c[1] === 3000).at(-1)?.[0] as () => unknown;
    araliklar.mockRestore();
    await act(async () => yokla());
    expect(screen.getAllByText(/TASK \[kur\]/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('job-ciktisi-hatasi')).toBeNull();
  });
});
