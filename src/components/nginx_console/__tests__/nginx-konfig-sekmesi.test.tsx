// @vitest-environment jsdom
// Nginx Hub › Konfigurasyon sekmesi (2026-11-27, kapsam PR-2; NginxConsolePage ConfigTab dal dusuk).
//   NK1 sunucu listesi: servis gruplari, arama, secim, envanter uyarisi; liste okunamadi
//   NK2 dokum yenileme: secili, tum filo onayi, 20 ustu onay; is bitince liste ve agac BIR KEZ yenilenir
//   NK3 agac: dokum bilgisi, klasor ac / kapa, dokumsuz sunucu; okunamayan agac onceki sunucunun agacini gostermez
//   NK4 publish: onay penceresinde hedefler ve fark, iki sunucuya yayin, is bitince dosya yeniden okunur
//   NK5 publish hatalari: on kontrol cakismasi (force), baslatilamadi, ag hatasi, buyuk dosya farki
//   NK6 yeni dosya: yol dogrulama, baska sunucudan kopya, create publish
//   NK7 diger sunucularda: karsilastirma penceresi; okunamazsa bildirilir
//   NK8 gecmis: surumler, fark, su ankiyle, bu surume don; okunamayan gecmis "kayit yok" demez
//   NK9 salt okunur kullanici: yenileme, yeni dosya, yayin ve geri donus yok
//   NK10 Instances'tan acilan sunucu Konfigurasyon'da secili gelir (soldaki listede grubu acik)
// Sunucu > namespace > uygulama (2026-12-23; kullanici: "konfigürasyon -> sunucu -> namespace -> uygulama adı"):
//   NK11 uygulama secilince kendi conf'u acilir; yer adreste ve basliktadir; arama; dosya agacina gecis
//   NK12 paylasilan baglanti ayni yeri acar; dokum yenilenince yazilan taslak kalir
//   NK13 uygulama o sunucuda yoksa ve conf icerigi okunamadiysa ekran bunu yazar; sunucu degisince uygulama kalir
//   NK14 gec gelen yanit baska sunucunun ya da uygulamanin altinda gosterilmez; okunamayan dosya bildirilir
//   NK15 baska sekmeye gidip donunce secim kalir; SPA listesindeki sunucu adi uygulamanin yerini acar
//   NK16 sekme adresten okunur: taninmayan / kapali sekme, eski ?tab=spa, menuden yeniden giris
//   NK17 kaynak notu dogrudan acilista da "son tarama" yazar; liste okunmadan "tarama kaydi yok" denmez
//   NK18 yayin bitince: baska dosyaya gecildiyse acik dosya kalir; ayni dosyada yazmaya devam edildiyse taslak kalir
//   NK19 Degisiklikler sekmesi: okunamayan liste "Kayıt yok." demez; suzgec degisince eski yanit yazilmaz
//   NK20 publish penceresi: karsilastirma okunamazsa sebep yazilir; bu arada baska yer secilirse pencere acilmaz
// proxy_pass ile giden uygulamalar (2026-12-25):
//   NK21 ayni gorunumde, etiketli; dosya uygulamanin gectigi satirda acilir; baglanamayan hedefler listelenir
//   NK22 envanter okunamazsa "yok" denmez, sebep ve tekrar dene; bulunamayan uygulama baglanamayanlara yonlendirir
//   NK23 buyuk dokum: uygulamalarin nereden bulundugu ve gecmisin neden bos oldugu yazilir
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { render } from '@/test/test-utils';
import NginxConsolePage from '@/components/nginx_console/NginxConsolePage';
import type { NcChange, NcFile, NcHost, NcTree, NcTreeFile } from '@/api/nginxConsoleApi';

const api = vi.hoisted(() => ({
  hosts: vi.fn(),
  tree: vi.fn(),
  file: vi.fn(),
  compare: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  jobStatus: vi.fn(),
  history: vi.fn(),
  blob: vi.fn(),
  changes: vi.fn(),
  addJob: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  rol: 'Admin',
  kapali: new Set<string>()
}));
vi.mock('@/api/nginxConsoleApi', async (orig) => {
  const gercek = await orig<typeof import('@/api/nginxConsoleApi')>();
  return {
    ...gercek,
    nginxConsoleApi: {
      ...gercek.nginxConsoleApi,
      hosts: api.hosts,
      tree: api.tree,
      file: api.file,
      compare: api.compare,
      push: api.push,
      refresh: api.refresh,
      jobStatus: api.jobStatus,
      history: api.history,
      blob: api.blob,
      changes: api.changes
    }
  };
});
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { username: 'yonetici', role: api.rol },
    canSee: (k: string) => !api.kapali.has(k)
  })
}));
// SPA listesi agir ve kendi testleri var; burada yalniz sayfaya verdigi adres denenir.
vi.mock('@/components/nginx_console/NginxSpaBirlesik', () => ({
  default: ({ onOpen }: { onOpen: (host: string, ns?: string, app?: string) => void }) => (
    <button type="button" onClick={() => onOpen('ORNGXP02', 'ns-prod', 'wf-b')}>
      SPA satırındaki sunucu
    </button>
  )
}));
vi.mock('@/contexts/JobTrackerContext', () => ({ useJobTracker: () => ({ addJob: api.addJob }) }));
vi.mock('@/hooks/useToast', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useToast')>()),
  toast: api.toast
}));

const IKI_SAAT_ONCE = new Date(Date.now() - 2 * 3600000).toISOString();
const sunucu = (host: string, o: Partial<NcHost> = {}): NcHost => ({
  host,
  env: 'prod',
  location: null,
  service: 'WEBFORMS',
  services: ['WEBFORMS'],
  nginxVersion: '1.24.0',
  prefix: '/usr/nginx',
  configCount: 3,
  ip: null,
  dumpedAt: IKI_SAAT_ONCE,
  seenAt: IKI_SAAT_ONCE,
  nginxT: 'ok',
  fileCount: 2,
  certCount: 0,
  certMinDays: null,
  ...o
});
const SUNUCULAR: NcHost[] = [
  sunucu('ORNGXP01', {
    ip: '192.0.2.11',
    certMinDays: 20,
    services: ['WEBFORMS', 'ODEME', 'too_many'],
    etiket: { mod: 'ekle', etiketler: ['ODEME'], oto: ['WEBFORMS'] }
  }),
  sunucu('ORNGXP02', { nginxT: 'fail' }),
  sunucu('ORNGXP03', { dumpedAt: null, seenAt: null, nginxT: null }),
  sunucu('ORNGXP04'),
  sunucu('ORNGXP06'),
  sunucu('ORNGXT05', { env: 'test', service: 'API', services: ['API'] })
];
// 20 ustu secim onayi icin dokumsuz bir grup (yayin hedeflerine girmez)
const YUK = Array.from({ length: 21 }, (_, i) =>
  sunucu(`ORYUKT${String(i + 10)}`, { service: 'YUK', services: ['YUK'], dumpedAt: null })
);

const DOSYA = '/usr/nginx/conf.d/application-confs/odeme.conf';
const NGINX_CONF = '/usr/nginx/conf/nginx.conf';
const SHA = 'aaaaaaaaaa111111';
const SHA_ESKI = 'bbbbbbbbbb222222';
const SHA_ILK = 'cccccccccc333333';
const ICERIK = 'server {\n  listen 80;\n}\n';
const ICERIK2 = 'server {\n  listen 8080;\n}\n';

const agac = (host = 'ORNGXP01', o: Partial<NcTree> = {}): NcTree => ({
  ok: true,
  host,
  dumped: true,
  dumpedAt: IKI_SAAT_ONCE,
  prefix: '/usr/nginx',
  nginxT: { status: 'ok', output: 'syntax is ok' },
  fileCount: 2,
  certs: [],
  tree: {
    name: 'nginx',
    path: '/usr/nginx',
    dirs: [
      {
        name: 'conf.d',
        path: '/usr/nginx/conf.d',
        files: [],
        dirs: [
          {
            name: 'application-confs',
            path: '/usr/nginx/conf.d/application-confs',
            dirs: [],
            files: [
              { name: 'odeme.conf', path: DOSYA, size: 2048, mtime: '2026-11-20', sha256: SHA }
            ]
          }
        ]
      }
    ],
    files: [
      {
        name: 'nginx.conf',
        path: '/usr/nginx/conf/nginx.conf',
        size: 512,
        mtime: '2026-11-01',
        sha256: 'dddddddddd444444'
      }
    ]
  },
  ...o
});
const dosya = (o: Partial<NcFile> = {}): NcFile => ({
  ok: true,
  host: 'ORNGXP01',
  path: DOSYA,
  sha256: SHA,
  size: 2048,
  mtime: '2026-11-20 10:00',
  content: ICERIK,
  tooLarge: false,
  ...o
});
const surum = (o: Partial<NcChange>): NcChange => ({
  id: 1,
  host: 'ORNGXP01',
  path: DOSYA,
  oldSha256: null,
  newSha256: null,
  size: 1024,
  fileMtime: null,
  fileOwner: null,
  source: 'server',
  requester: null,
  jobId: null,
  seenAt: IKI_SAAT_ONCE,
  dumpTime: IKI_SAAT_ONCE,
  pending: false,
  hasOld: false,
  hasNew: false,
  ...o
});

const editor = () => document.querySelector('section textarea') as HTMLTextAreaElement;
const dugme = (ad: string | RegExp) => screen.getByRole('button', { name: ad });
const dugmeYok = (ad: string | RegExp) =>
  expect(screen.queryByRole('button', { name: ad })).toBeNull();
const pencere = (ad: string | RegExp) => screen.getByRole('dialog', { name: ad });
const sonIs = () =>
  api.addJob.mock.calls.at(-1)![0] as { title: string; fetchStatus: () => Promise<unknown> };
const satirKutusu = (host: string) =>
  dugme(new RegExp(`^${host}`)).parentElement!.querySelector(
    'input[type="checkbox"]'
  ) as HTMLInputElement;

async function ac(giris = '/nginx-console?tab=config') {
  render(<NginxConsolePage />, { initialEntries: [giris] });
  await screen.findByRole('button', { name: /^WEBFORMS\d+$/ });
}
const grupAc = (ad: string) => fireEvent.click(dugme(new RegExp(`^${ad}\\d+$`)));
async function sunucuSec(host: string) {
  fireEvent.click(dugme(new RegExp(`^${host}`)));
  await waitFor(() => expect(api.tree).toHaveBeenCalledWith(host));
}
async function dosyaAc() {
  fireEvent.click(await screen.findByRole('button', { name: /^application-confs/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^odeme\.conf/ }));
  await waitFor(() => expect(editor().value).toBe(ICERIK));
}
const yaz = (deger: string) => fireEvent.change(editor(), { target: { value: deger } });

beforeEach(() => {
  vi.clearAllMocks();
  api.rol = 'Admin';
  api.kapali.clear();
  api.hosts.mockResolvedValue({
    ok: true,
    hosts: SUNUCULAR,
    consoleDir: '/sw',
    inventoryError: ''
  });
  api.tree.mockImplementation(async (h: string) => agac(h));
  api.file.mockResolvedValue(dosya());
  api.compare.mockResolvedValue({ ok: true, path: DOSYA, rows: [], variants: 1 });
  api.jobStatus.mockResolvedValue({ ok: true, status: 'successful', output: '' });
  api.history.mockResolvedValue({ ok: true, versions: [] });
  api.changes.mockResolvedValue({ ok: true, changes: [] });
});

describe('Nginx Hub › Konfigürasyon', () => {
  it('NK1 sunucu listesi: servis grupları, arama, seçim, envanter uyarısı', async () => {
    api.hosts.mockResolvedValue({
      ok: true,
      hosts: SUNUCULAR,
      consoleDir: '/sw',
      inventoryError: 'zaman aşımı'
    });
    await ac();
    expect(
      screen.getByText('Envanter okunamadı (zaman aşımı); yalnız dokumu olan sunucular listelendi.')
    ).toBeTruthy();
    // gruplar ada gore sirali, kapali gelir
    const api_ = dugme(/^API\d+$/);
    const web = dugme(/^WEBFORMS\d+$/);
    expect(api_.compareDocumentPosition(web) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(web.textContent).toBe('WEBFORMS5');
    dugmeYok(/^ORNGXP01/);
    grupAc('WEBFORMS');
    expect(dugme(/^ORNGXP01/)).toBeTruthy();
    expect(screen.getByTitle('ORNGXP01 · 192.0.2.11 · nginx 1.24.0')).toBeTruthy();
    expect(
      screen.getByTitle(/^dokum 2 sa önce · nginx -t ok · en yakın sertifika 20 gün$/)
    ).toBeTruthy();
    expect(screen.getByTitle(/^dokum 2 sa önce · nginx -t fail$/)).toBeTruthy();
    expect(screen.getByTitle('dokum yok — Yenile')).toBeTruthy();
    grupAc('WEBFORMS');
    dugmeYok(/^ORNGXP01/);

    // arama: ortam, servis, sunucu adi (aramada gruplar acik gelir)
    const ara = screen.getByRole('textbox', { name: 'Sunucu ara' });
    fireEvent.change(ara, { target: { value: 'tes' } }); // ortamin bir parcasi
    expect(dugme(/^ORNGXT05/)).toBeTruthy();
    dugmeYok(/^WEBFORMS\d+$/);
    fireEvent.change(ara, { target: { value: 'WebForms' } });
    expect(dugme(/^ORNGXP02/)).toBeTruthy();
    dugmeYok(/^API\d+$/);
    fireEvent.change(ara, { target: { value: 'p04' } });
    expect(dugme(/^ORNGXP04/)).toBeTruthy();
    dugmeYok(/^ORNGXP02/);
    fireEvent.change(ara, { target: { value: 'boyle-biri-yok' } });
    expect(screen.getByText('Aramaya uyan sunucu yok.')).toBeTruthy();
    fireEvent.change(ara, { target: { value: '' } });

    // secim: grup kutusu tumunu secer / birakir; satir kutusu tek tek; Temizle
    const grupKutulari = screen.getAllByRole('checkbox', { name: 'servisin tüm sunucularını seç' });
    fireEvent.click(grupKutulari[1]);
    expect(dugme('Seçilileri yenile (5)')).toBeTruthy();
    expect((grupKutulari[1] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(grupKutulari[1]);
    expect((dugme('Seçilileri yenile') as HTMLButtonElement).disabled).toBe(true);
    dugmeYok('Temizle');
    grupAc('WEBFORMS');
    fireEvent.click(satirKutusu('ORNGXP01'));
    expect(dugme('Seçilileri yenile (1)')).toBeTruthy();
    fireEvent.click(satirKutusu('ORNGXP01'));
    expect((dugme('Seçilileri yenile') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(satirKutusu('ORNGXP02'));
    fireEvent.click(dugme('Temizle'));
    expect((dugme('Seçilileri yenile') as HTMLButtonElement).disabled).toBe(true);
    expect(api.tree).not.toHaveBeenCalled(); // kutu isaretlemek sunucuyu acmaz
  });

  it('NK1b sunucu listesi okunamadı: hata yazılır', async () => {
    api.hosts.mockResolvedValueOnce({ ok: false, message: 'liste ucu 500' });
    render(<NginxConsolePage />, { initialEntries: ['/nginx-console?tab=config'] });
    expect(await screen.findByText('liste ucu 500')).toBeTruthy();
    expect(screen.queryByText('Sunucu yok.')).toBeNull();
    // Sayisi bilinmeyen filo icin onay "(0 sunucu)" yazmaz.
    fireEvent.click(dugme('Tüm filo'));
    expect(screen.getByRole('dialog').textContent).toMatch(/dokumu alınacak ?\. Sunucu başına/);
  });

  it('NK1c sunucu listesi ağ hatası ve mesajsız red', async () => {
    api.hosts.mockRejectedValueOnce(new Error('ağ yok'));
    const { unmount } = render(<NginxConsolePage />, {
      initialEntries: ['/nginx-console?tab=config']
    });
    expect(await screen.findByText('ağ yok')).toBeTruthy();
    unmount();
    api.hosts.mockResolvedValueOnce({ ok: false });
    render(<NginxConsolePage />, { initialEntries: ['/nginx-console?tab=config'] });
    expect(await screen.findByText('Sunucu listesi alınamadı.')).toBeTruthy();
  });

  it('NK2 döküm yenileme: seçili, tüm filo onayı, 20 üstü onay; iş bitince liste ve ağaç bir kez yenilenir', async () => {
    api.hosts.mockResolvedValue({ ok: true, hosts: [...SUNUCULAR, ...YUK], inventoryError: '' });
    api.refresh.mockResolvedValue({
      ok: true,
      jobId: 41,
      status: 'pending',
      awxServerId: 3,
      hosts: []
    });
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    fireEvent.click(satirKutusu('ORNGXP01'));
    fireEvent.click(satirKutusu('ORNGXP02'));
    fireEvent.click(dugme('Seçilileri yenile (2)'));
    await waitFor(() => expect(api.refresh).toHaveBeenCalledWith(['ORNGXP01', 'ORNGXP02'], false));
    expect(api.toast.success).toHaveBeenCalledWith(
      'Dokum başlatıldı (job 41) — bitince liste kendini yeniler.'
    );
    await waitFor(() => expect(api.addJob).toHaveBeenCalledTimes(1));
    expect(sonIs().title).toBe('Nginx dokum · 2 sunucu #41');
    const listeOnce = api.hosts.mock.calls.length;
    const agacOnce = api.tree.mock.calls.length;
    api.jobStatus.mockResolvedValueOnce({ ok: true, status: 'running', output: 'TASK' });
    await expect(sonIs().fetchStatus()).resolves.toEqual({
      status: 'running',
      output: 'TASK',
      result: undefined
    });
    expect(api.hosts.mock.calls).toHaveLength(listeOnce);
    await act(async () => {
      await sonIs().fetchStatus();
      await sonIs().fetchStatus();
    });
    expect(api.jobStatus).toHaveBeenCalledWith(3, 41);
    await waitFor(() => expect(api.hosts.mock.calls).toHaveLength(listeOnce + 1));
    expect(api.tree.mock.calls).toHaveLength(agacOnce + 1);
    api.jobStatus.mockResolvedValueOnce({ ok: false, message: 'AWX yanıt vermedi' });
    await expect(sonIs().fetchStatus()).rejects.toThrow('AWX yanıt vermedi');
    api.jobStatus.mockResolvedValueOnce({ ok: false });
    await expect(sonIs().fetchStatus()).rejects.toThrow('Durum okunamadı.');

    // tum filo: Portal ici onay; Iptal hicbir sey baslatmaz
    fireEvent.click(dugme('Tüm filo'));
    const onay = pencere('Tüm filoyu yenile');
    expect(within(onay).getByText('27').tagName).toBe('B');
    fireEvent.click(within(onay).getByRole('button', { name: 'İptal' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.refresh).toHaveBeenCalledTimes(1);
    api.refresh.mockResolvedValueOnce({ ok: true, jobId: 42, status: 'pending', awxServerId: 3 });
    fireEvent.click(dugme('Tüm filo'));
    fireEvent.click(within(pencere('Tüm filoyu yenile')).getByRole('button', { name: 'Başlat' }));
    await waitFor(() => expect(api.refresh).toHaveBeenLastCalledWith([], true));
    await waitFor(() => expect(sonIs().title).toBe('Nginx dokum · TÜM filo #42'));
    const agacTum = api.tree.mock.calls.length;
    await act(async () => {
      await sonIs().fetchStatus();
    });
    await waitFor(() => expect(api.tree.mock.calls).toHaveLength(agacTum + 1));

    // 20 ustu secim onay ister
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'servisin tüm sunucularını seç' })[2]);
    fireEvent.click(dugme('Seçilileri yenile (23)'));
    const yirmi = pencere('23 sunucuyu yenile');
    expect(within(yirmi).getByText('23 sunucunun dokumu alınacak. Devam edilsin mi?')).toBeTruthy();
    fireEvent.click(within(yirmi).getByRole('button', { name: 'Başlat' }));
    await waitFor(() => expect(api.refresh).toHaveBeenCalledTimes(3));
    expect(api.refresh.mock.calls[2][0]).toHaveLength(23);
    expect(api.refresh.mock.calls[2][1]).toBe(false);
    // acik sunucu listede degilse is bitince agac yenilenmez
    const agac23 = api.tree.mock.calls.length;
    fireEvent.click(dugme('Temizle'));
    fireEvent.click(satirKutusu('ORNGXP02'));
    api.refresh.mockResolvedValueOnce({ ok: true, jobId: 44, status: 'pending', awxServerId: 3 });
    fireEvent.click(dugme('Seçilileri yenile (1)'));
    await waitFor(() => expect(sonIs().title).toBe('Nginx dokum · 1 sunucu #44'));
    await act(async () => {
      await sonIs().fetchStatus();
    });
    expect(api.tree.mock.calls).toHaveLength(agac23);

    // tek sunucu Yenile (agac paneli); baslatilamadi / ag hatasi / is numarasiz
    api.refresh.mockResolvedValueOnce({ ok: false, message: 'AWX şablonu yok' });
    fireEvent.click(dugme('Yenile'));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('AWX şablonu yok'));
    expect(api.refresh).toHaveBeenLastCalledWith(['ORNGXP01'], false);
    api.refresh.mockResolvedValueOnce({ ok: false });
    fireEvent.click(dugme('Yenile'));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('Başlatılamadı.'));
    api.refresh.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(dugme('Yenile'));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('ağ yok'));
    const isSayisi = api.addJob.mock.calls.length;
    api.refresh.mockResolvedValueOnce({ ok: true, jobId: null, status: null, awxServerId: 3 });
    fireEvent.click(dugme('Yenile'));
    await waitFor(() =>
      expect(api.toast.success).toHaveBeenLastCalledWith(expect.stringMatching(/job null/))
    );
    expect(api.addJob.mock.calls).toHaveLength(isSayisi);
  });

  it('NK3 ağaç: döküm bilgisi, klasör aç / kapa, dökümsüz sunucu; okunamayan ağaç önceki sunucunun ağacını göstermez', async () => {
    let p04Duzeldi = false;
    api.tree.mockImplementation(async (h: string) => {
      if (h === 'ORNGXP02') {
        return agac(h, { nginxT: { status: 'fail', output: 'emerg: unknown directive' } });
      }
      if (h === 'ORNGXP03') {
        return { ok: true, host: h, dumped: false, message: 'Bu sunucunun dokumu yok — Yenile.' };
      }
      if (h === 'ORNGXP04' && !p04Duzeldi) {
        throw new Error('HTTP 502');
      }
      return agac(h);
    });
    await ac();
    expect(screen.getByText('Soldan bir sunucu seçin.')).toBeTruthy();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    expect(await screen.findByText(/\(2 sa önce\)/)).toBeTruthy();
    const pill = screen.getByText('nginx -t ok');
    expect(pill.closest('[title]')?.getAttribute('title')).toBe('syntax is ok');
    expect(screen.getByText('2 dosya · 0 sertifika')).toBeTruthy();
    const servis = screen.getByText(/^servis WEBFORMS, ODEME \(elle\)$/);
    expect(servis.getAttribute('title')).toBe('Elle etiket (Envanter) · conf.d: WEBFORMS');
    expect(dugme(/^ORNGXP01/).getAttribute('aria-current')).toBe('true');
    // derinlik 2 klasor kapali gelir; acilip kapanir
    expect(dugme(/^nginx\.conf/)).toBeTruthy();
    dugmeYok(/^odeme\.conf/);
    fireEvent.click(dugme(/^application-confs/));
    expect(within(dugme(/^odeme\.conf/)).getByText('odeme.conf').title).toBe(
      `${DOSYA} · 2.0 KB · 2026-11-20 · sha aaaaaaaaaa`
    );
    fireEvent.click(dugme(/^application-confs/));
    dugmeYok(/^odeme\.conf/);
    fireEvent.click(dugme(/^conf\.d/));
    dugmeYok(/^application-confs/);

    await sunucuSec('ORNGXP02');
    expect(await screen.findByText('nginx -t fail')).toBeTruthy();
    await sunucuSec('ORNGXP03');
    expect(await screen.findByText('Bu sunucunun dokumu yok — Yenile.')).toBeTruthy();
    expect((dugme('Yeni dosya') as HTMLButtonElement).disabled).toBe(true);

    await sunucuSec('ORNGXP01');
    await screen.findByRole('button', { name: /^nginx\.conf/ });
    await sunucuSec('ORNGXP04');
    const hata = await screen.findByTestId('nc-agac-hata');
    expect(hata.textContent).toBe('Konfigürasyon ağacı okunamadıHTTP 502Tekrar dene');
    dugmeYok(/^nginx\.conf/);
    expect((dugme('Yeni dosya') as HTMLButtonElement).disabled).toBe(true);
    p04Duzeldi = true;
    fireEvent.click(within(hata).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByRole('button', { name: /^nginx\.conf/ })).toBeTruthy();
    expect(screen.queryByTestId('nc-agac-hata')).toBeNull();
    // Sunucunun reddi (yanıtta `host` yok) boş panel değil, sebebiyle hatadır.
    api.tree.mockResolvedValueOnce({ ok: false, message: 'Geçersiz sunucu adı.' });
    await sunucuSec('ORNGXP01');
    expect((await screen.findByTestId('nc-agac-hata')).textContent).toContain(
      'Geçersiz sunucu adı.'
    );
  });

  it('NK4 publish: onay penceresinde hedefler ve fark, iki sunucuya yayın, iş bitince dosya yeniden okunur', async () => {
    api.compare.mockResolvedValue({
      ok: true,
      path: DOSYA,
      variants: 2,
      rows: [
        { host: 'ORNGXP01', exists: true, sha256: SHA, size: 2048, mtime: null },
        { host: 'ORNGXP02', exists: true, sha256: SHA_ESKI, size: 2000, mtime: null },
        { host: 'ORNGXP04', exists: true, sha256: SHA, size: 2048, mtime: null },
        { host: 'ORNGXP06', exists: false, sha256: null, size: null, mtime: null }
      ]
    });
    api.push.mockResolvedValue({ ok: true, jobId: 77, status: 'pending', awxServerId: 3 });
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    expect(screen.getByText('Ağaçtan bir dosya seçin ya da "Yeni dosya" oluşturun.')).toBeTruthy();
    await dosyaAc();
    expect(api.file).toHaveBeenCalledWith('ORNGXP01', DOSYA);
    expect(screen.getAllByText('odeme.conf').length).toBeGreaterThan(0);
    expect(screen.getByText('sha aaaaaaaaaa').parentElement!.textContent).toBe(
      `${DOSYA}sha aaaaaaaaaa2.0 KBdeğişim 2026-11-20 10:00`
    );
    expect((dugme('Yayınla (Publish)') as HTMLButtonElement).disabled).toBe(true);
    expect((dugme('Geri al') as HTMLButtonElement).disabled).toBe(true);

    yaz(ICERIK2);
    expect(screen.getByText("değişti — push'lanmadı")).toBeTruthy();
    fireEvent.click(dugme('Geri al'));
    expect(editor().value).toBe(ICERIK);
    expect(screen.queryByText("değişti — push'lanmadı")).toBeNull();
    yaz(ICERIK2);

    fireEvent.click(dugme('Yayınla (Publish)'));
    const onay = await screen.findByRole('dialog', { name: 'Publish · değişiklik' });
    expect(api.compare).toHaveBeenCalledWith(DOSYA, [
      'ORNGXP01',
      'ORNGXP02',
      'ORNGXP04',
      'ORNGXP06'
    ]);
    expect(within(onay).getByText('— WEBFORMS grubu')).toBeTruthy();
    const kutu = (h: string) =>
      within(onay).getByRole('checkbox', { name: new RegExp(`^${h}`) }) as HTMLInputElement;
    expect(kutu('ORNGXP01').checked).toBe(true);
    expect(kutu('ORNGXP02').checked).toBe(false);
    expect(within(onay).queryByRole('checkbox', { name: /ORNGXP03/ })).toBeNull(); // dokumsuz
    expect(kutu('ORNGXP02').closest('label')!.textContent).toBe('ORNGXP02farklı');
    expect(kutu('ORNGXP02').closest('label')!.getAttribute('title')).toBe(
      'sha bbbbbbbbbb (FARKLI sürüm)'
    );
    expect(kutu('ORNGXP04').closest('label')!.textContent).toBe('ORNGXP04aynı');
    expect(kutu('ORNGXP04').closest('label')!.getAttribute('title')).toBe('sha aaaaaaaaaa (aynı)');
    expect(kutu('ORNGXP06').closest('label')!.textContent).toBe('ORNGXP06yok');
    expect(kutu('ORNGXP06').closest('label')!.getAttribute('title')).toBe('dosya bu sunucuda yok');
    expect(kutu('ORNGXP01').closest('label')!.textContent).toBe('ORNGXP01');
    expect(within(onay).getByText(/"farklı": o sunucudaki dosya/)).toBeTruthy();
    expect(within(onay).getByText('+1')).toBeTruthy();
    expect(within(onay).getByText('−1')).toBeTruthy();
    expect(within(onay).getByText('- listen 80;').getAttribute('style')).toContain(
      '--status-danger'
    );
    expect(within(onay).getByText('+ listen 8080;').getAttribute('style')).toContain(
      '--status-success'
    );
    expect(within(onay).getByText('server {').getAttribute('style')).toBeNull();

    fireEvent.click(kutu('ORNGXP01'));
    expect(
      (within(onay).getByRole('button', { name: 'Yayınla (0 sunucu)' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    fireEvent.click(kutu('ORNGXP01'));
    fireEvent.click(kutu('ORNGXP02'));
    fireEvent.click(within(onay).getByRole('button', { name: 'Yayınla (2 sunucu)' }));
    await waitFor(() =>
      expect(api.push).toHaveBeenCalledWith({
        hosts: ['ORNGXP01', 'ORNGXP02'],
        path: DOSYA,
        mode: 'update',
        content: ICERIK2,
        expectedSha: { ORNGXP01: SHA, ORNGXP02: SHA_ESKI },
        force: false
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.toast.success).toHaveBeenCalledWith(
      'Publish başlatıldı (job 77, 2 sunucu) — sonuç iş penceresinde; bitince dosya yeniden okunur.'
    );
    expect(sonIs().title).toBe('Nginx publish · odeme.conf → 2 sunucu #77');
    const [agac0, dosya0, liste0] = [api.tree, api.file, api.hosts].map((f) => f.mock.calls.length);
    api.file.mockResolvedValue(dosya({ content: ICERIK2, sha256: 'eeeeeeeeee555555' }));
    await act(async () => {
      await sonIs().fetchStatus();
    });
    await waitFor(() => expect(api.hosts.mock.calls).toHaveLength(liste0 + 1));
    expect(api.tree.mock.calls).toHaveLength(agac0 + 1);
    expect(api.file.mock.calls).toHaveLength(dosya0 + 1);
    await waitFor(() => expect(screen.getByText('sha eeeeeeeeee')).toBeTruthy());
    expect(screen.queryByText("değişti — push'lanmadı")).toBeNull();
  });

  it('NK20 publish penceresi: karşılaştırma okunamazsa önceki sonuç kalmaz, sebep yazılır, tekrar denenir', async () => {
    const satirlar = {
      ok: true,
      path: DOSYA,
      variants: 2,
      rows: [
        { host: 'ORNGXP01', exists: true, sha256: SHA, size: 2048, mtime: null },
        { host: 'ORNGXP02', exists: true, sha256: SHA_ESKI, size: 2000, mtime: null }
      ]
    };
    api.compare
      .mockResolvedValueOnce(satirlar)
      .mockResolvedValueOnce({ ok: false, message: 'HTTP 403' })
      .mockResolvedValueOnce(satirlar);
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await dosyaAc();
    yaz(ICERIK2);
    const pencereAc = async () => {
      fireEvent.click(dugme('Yayınla (Publish)'));
      return screen.findByRole('dialog', { name: 'Publish · değişiklik' });
    };
    const ikinci = (p: HTMLElement) =>
      within(p)
        .getByRole('checkbox', { name: /^ORNGXP02/ })
        .closest('label')!.textContent;
    let onay = await pencereAc();
    expect(ikinci(onay)).toBe('ORNGXP02farklı');
    expect(within(onay).queryByTestId('yayin-karsilastirma-hatasi')).toBeNull();
    fireEvent.click(within(onay).getByRole('button', { name: 'İptal' }));
    onay = await pencereAc();
    expect(ikinci(onay)).toBe('ORNGXP02');
    const kutu = within(onay).getByTestId('yayin-karsilastirma-hatasi');
    expect(kutu.textContent).toContain('aynı mı farklı mı bilinmiyor');
    expect(kutu.textContent).toContain('HTTP 403');
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(ikinci(onay)).toBe('ORNGXP02farklı'));
    expect(within(onay).queryByTestId('yayin-karsilastirma-hatasi')).toBeNull();
  });

  it('NK20b publish penceresi: karşılaştırma sürerken başka dosya ya da sunucu seçilirse açılmaz', async () => {
    let coz: (v: unknown) => void = () => {};
    const yayinla = () => {
      api.compare.mockImplementationOnce(() => new Promise((r) => (coz = r)));
      yaz(ICERIK2);
      fireEvent.click(dugme('Yayınla (Publish)'));
    };
    const yanitGelir = () =>
      act(async () => coz({ ok: true, path: DOSYA, variants: 1, rows: [] }) as undefined);
    api.file.mockImplementation(async (h: string, p: string) =>
      dosya({ host: h, path: p, content: `${h} ${p}` })
    );
    const acilir = (h: string, p: string) =>
      waitFor(() => expect(editor().value).toBe(`${h} ${p}`));
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    fireEvent.click(await screen.findByRole('button', { name: /^application-confs/ }));
    fireEvent.click(dugme(/^odeme\.conf/));
    await acilir('ORNGXP01', DOSYA);
    yayinla();
    // En dar an: yanit, yeni dosya ekrana cizilir cizilmez gelir.
    let geldi = false;
    const gozlemci = new MutationObserver(() => {
      if (!geldi && editor().value === `ORNGXP01 ${NGINX_CONF}`) {
        geldi = true;
        coz({ ok: true, path: DOSYA, variants: 1, rows: [] });
      }
    });
    gozlemci.observe(document.body, { childList: true, subtree: true, characterData: true });
    fireEvent.click(dugme(/^nginx\.conf/));
    await waitFor(() => expect(geldi).toBe(true));
    gozlemci.disconnect();
    await yanitGelir();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Baska sunucuda ayni yol: hedef sunucu eskisi olarak kalmasin.
    yayinla();
    await sunucuSec('ORNGXP02');
    fireEvent.click(await screen.findByRole('button', { name: /^nginx\.conf/ }));
    await acilir('ORNGXP02', NGINX_CONF);
    await yanitGelir();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('NK5 publish hataları: ön kontrol çakışması (force), başlatılamadı, ağ hatası, büyük dosya farkı', async () => {
    api.compare.mockRejectedValueOnce(new Error('karşılaştırma ucu düştü'));
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await dosyaAc();
    yaz(ICERIK2);
    fireEvent.click(dugme('Yayınla (Publish)'));
    const onay = await screen.findByRole('dialog', { name: 'Publish · değişiklik' });
    // karsilastirma okunamadi: pencere yine acilir, diger sunucularda durum yazmaz, sebep yazar
    expect(within(onay).getByTestId('yayin-karsilastirma-hatasi').textContent).toContain(
      'karşılaştırma ucu düştü'
    );
    expect(
      within(onay)
        .getByRole('checkbox', { name: /^ORNGXP02/ })
        .closest('label')!.textContent
    ).toBe('ORNGXP02');

    api.push
      .mockResolvedValueOnce({
        ok: false,
        jobId: null,
        status: null,
        awxServerId: 3,
        message: 'ORNGXP01: sunucudaki sürüm değişti',
        conflicts: [{ host: 'ORNGXP01', reason: 'sha' }]
      })
      .mockResolvedValueOnce({ ok: true, jobId: 78, status: 'pending', awxServerId: 3 });
    fireEvent.click(within(onay).getByRole('button', { name: 'Yayınla (1 sunucu)' }));
    const uyari = await screen.findByRole('dialog', { name: 'Ön kontrol uyarısı' });
    expect(within(uyari).getByText('ORNGXP01: sunucudaki sürüm değişti')).toBeTruthy();
    expect(within(uyari).getByText(/Force ile sunucudaki mevcut hal üzerine yazılır/)).toBeTruthy();
    fireEvent.click(within(uyari).getByRole('button', { name: 'Yine de yayınla (force)' }));
    await waitFor(() => expect(api.push).toHaveBeenCalledTimes(2));
    expect(api.push.mock.calls[1][0]).toMatchObject({
      force: true,
      expectedSha: { ORNGXP01: SHA }
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sonIs().title).toBe('Nginx publish · odeme.conf → ORNGXP01 #78');

    // baslatilamadi (cakismasiz) ve ag hatasi: pencere acik kalir, hata bildirilir
    fireEvent.click(dugme('Yayınla (Publish)'));
    const onay2 = await screen.findByRole('dialog', { name: 'Publish · değişiklik' });
    api.push.mockResolvedValueOnce({
      ok: false,
      jobId: null,
      status: null,
      awxServerId: 3,
      message: 'kilit alınamadı'
    });
    fireEvent.click(within(onay2).getByRole('button', { name: 'Yayınla (1 sunucu)' }));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('kilit alınamadı'));
    api.push.mockResolvedValueOnce({
      ok: false,
      jobId: null,
      status: null,
      awxServerId: 3,
      conflicts: []
    });
    fireEvent.click(within(onay2).getByRole('button', { name: 'Yayınla (1 sunucu)' }));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('Publish başlatılamadı.'));
    api.push.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(within(onay2).getByRole('button', { name: 'Yayınla (1 sunucu)' }));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('ağ yok'));
    expect(pencere('Publish · değişiklik')).toBeTruthy();
    fireEvent.click(within(onay2).getByRole('button', { name: 'İptal' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // birbirinden uzak iki degisiklik: aralar "…" ile kisalir
    const uzun = Array.from({ length: 12 }, (_, i) => `satir ${i}`).join('\n');
    api.file.mockResolvedValueOnce(dosya({ content: uzun }));
    fireEvent.click(dugme(/^odeme\.conf/));
    await waitFor(() => expect(editor().value).toBe(uzun));
    yaz(uzun.replace('satir 0', 'SATIR 0').replace('satir 11', 'SATIR 11'));
    fireEvent.click(dugme('Yayınla (Publish)'));
    const onay3 = await screen.findByRole('dialog', { name: 'Publish · değişiklik' });
    expect(within(onay3).getByText('…')).toBeTruthy();
    expect(within(onay3).getByText('+2')).toBeTruthy();
    expect(within(onay3).queryByText('satir 5')).toBeNull();
    fireEvent.click(within(onay3).getByRole('button', { name: 'İptal' }));

    // buyuk dosya: satir satir fark yerine yalniz sayilar
    const buyuk = Array.from({ length: 3001 }, (_, i) => `b${i}`).join('\n');
    api.file.mockResolvedValueOnce(dosya({ content: buyuk }));
    fireEvent.click(dugme(/^odeme\.conf/));
    await waitFor(() => expect(editor().value).toBe(buyuk));
    yaz(buyuk.replace('b7\n', 'X7\n'));
    fireEvent.click(dugme('Yayınla (Publish)'));
    const onay4 = await screen.findByRole('dialog', { name: 'Publish · değişiklik' });
    expect(within(onay4).getByText('(dosya büyük — satır satır fark gösterilmiyor)')).toBeTruthy();
    expect(within(onay4).getByText('+1')).toBeTruthy();
    expect(within(onay4).getByText('−1')).toBeTruthy();
  });

  it('NK6 yeni dosya: yol doğrulama, başka sunucudan kopya, create publish', async () => {
    api.file.mockImplementation(async (h: string, p: string) =>
      h === 'ORNGXT05'
        ? dosya({ host: h, path: p, content: 'upstream api {}\n' })
        : dosya({ host: h, path: p, content: '' })
    );
    api.compare.mockResolvedValue({
      ok: true,
      path: '',
      variants: 0,
      rows: [{ host: 'ORNGXP02', exists: false, sha256: null, size: null, mtime: null }]
    });
    api.push.mockResolvedValue({ ok: true, jobId: 90, status: 'pending', awxServerId: 3 });
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await screen.findByRole('button', { name: /^nginx\.conf/ });
    fireEvent.click(dugme('Yeni dosya'));
    const p = pencere('ORNGXP01 · yeni konfigürasyon dosyası');
    const yol = within(p).getByDisplayValue(
      '/usr/nginx/conf.d/application-confs/'
    ) as HTMLInputElement;
    const al = within(p).getByRole('button', { name: 'Editöre al' }) as HTMLButtonElement;
    expect(al.disabled).toBe(true); // "/" ile biten yol
    const [kaynak, kaynakDosya] = within(p).getAllByRole('combobox') as HTMLSelectElement[];
    expect([...kaynak.options].map((o) => o.textContent)).toEqual([
      '— sunucu —',
      'ORNGXP01 (WEBFORMS)',
      'ORNGXP02 (WEBFORMS)',
      'ORNGXP04 (WEBFORMS)',
      'ORNGXP06 (WEBFORMS)',
      'ORNGXT05 (API)'
    ]);
    expect(kaynakDosya.disabled).toBe(true);
    await act(async () => {
      fireEvent.change(kaynak, { target: { value: 'ORNGXT05' } });
    });
    await waitFor(() => expect(kaynakDosya.disabled).toBe(false));
    expect(api.tree).toHaveBeenLastCalledWith('ORNGXT05');
    expect([...kaynakDosya.options].map((o) => o.textContent)).toEqual([
      '— dosya —',
      'conf/nginx.conf',
      'conf.d/application-confs/odeme.conf'
    ]);
    await act(async () => {
      fireEvent.change(kaynakDosya, { target: { value: DOSYA } });
    });
    await waitFor(() => expect(yol.value).toBe(DOSYA));
    expect(api.file).toHaveBeenLastCalledWith('ORNGXT05', DOSYA);
    expect((within(p).getByPlaceholderText(/içerik/) as HTMLTextAreaElement).value).toBe(
      'upstream api {}\n'
    );
    expect(al.disabled).toBe(false);
    // okunamayan kaynak dosya icerigi ve yolu degistirmez
    api.file.mockResolvedValueOnce({ ...dosya(), ok: false, message: 'yok' });
    await act(async () => {
      fireEvent.change(kaynakDosya, { target: { value: '/usr/nginx/conf/nginx.conf' } });
    });
    expect((within(p).getByPlaceholderText(/içerik/) as HTMLTextAreaElement).value).toBe(
      'upstream api {}\n'
    );
    expect(yol.value).toBe(DOSYA);
    // kaynak sunucu birakilinca dosya listesi kapanir
    await act(async () => {
      fireEvent.change(kaynak, { target: { value: '' } });
    });
    expect(kaynakDosya.disabled).toBe(true);
    // yol kurallari: yalniz /usr/nginx/conf(.d) alti, ".." yok
    for (const kotu of [
      '/usr/nginx/conf.d/../gizli.conf',
      '/etc/nginx/x.conf',
      '/usr/nginx/html/x.conf'
    ]) {
      fireEvent.change(yol, { target: { value: kotu } });
      expect(al.disabled).toBe(true);
    }
    fireEvent.change(yol, { target: { value: '/usr/nginx/conf.d/application-confs/yeni.conf' } });
    expect(al.disabled).toBe(false);
    fireEvent.click(al);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTitle('/usr/nginx/conf.d/application-confs/yeni.conf').textContent).toBe(
      'Yeni dosya · yeni.conf'
    );
    expect(editor().value).toBe('upstream api {}\n');
    dugmeYok('Geçmiş');

    fireEvent.click(dugme('Yayınla (Publish)'));
    const onay = await screen.findByRole('dialog', { name: 'Publish · yeni dosya' });
    expect(
      within(onay)
        .getByRole('checkbox', { name: /^ORNGXP02/ })
        .closest('label')!.textContent
    ).toBe('ORNGXP02yeni');
    expect(within(onay).getByText('+1')).toBeTruthy();
    expect(within(onay).getByText('−0')).toBeTruthy();
    expect(within(onay).getByText('+ upstream api {}')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Yayınla (1 sunucu)' }));
    await waitFor(() =>
      expect(api.push).toHaveBeenCalledWith({
        hosts: ['ORNGXP01'],
        path: '/usr/nginx/conf.d/application-confs/yeni.conf',
        mode: 'create',
        content: 'upstream api {}\n',
        expectedSha: {},
        force: false
      })
    );
    expect(sonIs().title).toBe('Nginx publish · yeni.conf → ORNGXP01 #90');
    await act(async () => {
      await sonIs().fetchStatus();
    });
    await waitFor(() =>
      expect(api.file).toHaveBeenLastCalledWith(
        'ORNGXP01',
        '/usr/nginx/conf.d/application-confs/yeni.conf'
      )
    );
    expect(dugme('Geçmiş')).toBeTruthy(); // update kipine dondu

    // create kipinde Geri al: editor bosalir, update kipine doner
    fireEvent.click(dugme('Yeni dosya'));
    fireEvent.change(
      within(pencere(/yeni konfigürasyon dosyası/)).getByRole('textbox', { name: /Dosya yolu/ }),
      {
        target: { value: '/usr/nginx/conf/ek.conf' }
      }
    );
    fireEvent.change(within(pencere(/yeni konfigürasyon dosyası/)).getByPlaceholderText(/içerik/), {
      target: { value: '  \n' }
    });
    fireEvent.click(
      within(pencere(/yeni konfigürasyon dosyası/)).getByRole('button', { name: 'Editöre al' })
    );
    expect(screen.getByTitle('/usr/nginx/conf/ek.conf')).toBeTruthy();
    // yalniz bosluk iceren yeni dosya yayinlanamaz
    expect((dugme('Yayınla (Publish)') as HTMLButtonElement).disabled).toBe(true);
    expect((dugme('Geri al') as HTMLButtonElement).disabled).toBe(true);
    yaz('x');
    expect((dugme('Yayınla (Publish)') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(dugme('Geri al'));
    expect(screen.queryByTitle('/usr/nginx/conf/ek.conf')).toBeNull();
    expect(screen.getByText('Ağaçtan bir dosya seçin ya da "Yeni dosya" oluşturun.')).toBeTruthy();
    // Iptal pencereyi kapatir
    fireEvent.click(dugme('Yeni dosya'));
    fireEvent.click(
      within(pencere(/yeni konfigürasyon dosyası/)).getByRole('button', { name: 'İptal' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('NK6b yeni dosya: okunamayan kaynak seçili kalmaz ve yazılır, geç gelen eski yanıt atılır', async () => {
    let coz: (v: unknown) => void = () => {};
    const gecik = () => new Promise((r) => (coz = r));
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await screen.findByRole('button', { name: /^nginx\.conf/ });
    fireEvent.click(dugme('Yeni dosya'));
    const p = pencere('ORNGXP01 · yeni konfigürasyon dosyası');
    const [kaynak, kaynakDosya] = within(p).getAllByRole('combobox') as HTMLSelectElement[];
    const metin = within(p).getByPlaceholderText(/içerik/) as HTMLTextAreaElement;
    const hata = () => within(p).queryByTestId('kaynak-okunamadi')?.textContent ?? null;
    const sec = (kutu: HTMLSelectElement, value: string) =>
      act(async () => {
        fireEvent.change(kutu, { target: { value } });
      });

    api.tree.mockRejectedValueOnce(new Error('ağ yok'));
    await sec(kaynak, 'ORNGXT05');
    expect(hata()).toBe('Kaynak okunamadı: içerik değişmediağ yok');
    expect(kaynak.value).toBe('');
    api.tree.mockImplementationOnce(gecik);
    await sec(kaynak, 'ORNGXP04');
    expect(hata()).toBeNull();
    await sec(kaynak, 'ORNGXT05');
    expect(kaynakDosya.disabled).toBe(false);
    await act(async () => coz({ ok: false, message: 'geç gelen' }) as undefined);
    expect([hata(), kaynak.value, kaynakDosya.disabled]).toEqual([null, 'ORNGXT05', false]);

    api.file.mockImplementationOnce(gecik);
    await sec(kaynakDosya, NGINX_CONF);
    await sec(kaynakDosya, DOSYA);
    expect(metin.value).toBe(ICERIK);
    await act(async () => coz(dosya({ path: NGINX_CONF, content: 'geç gelen' })) as undefined);
    expect([metin.value, kaynakDosya.value]).toEqual([ICERIK, DOSYA]);
    api.file.mockResolvedValueOnce({ ...dosya(), ok: false, message: 'dökümde yok' });
    await sec(kaynakDosya, NGINX_CONF);
    expect(hata()).toContain('dökümde yok');
    expect([metin.value, kaynakDosya.value]).toEqual([ICERIK, '']);
    api.file.mockResolvedValueOnce({ ...dosya(), content: null, tooLarge: true });
    await sec(kaynakDosya, NGINX_CONF);
    expect(hata()).toContain('512 KB üstü');
    await sec(kaynak, '');
    expect([hata(), kaynakDosya.disabled]).toEqual([null, true]);
  });

  it('NK7 diğer sunucularda: karşılaştırma penceresi; okunamazsa bildirilir', async () => {
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await dosyaAc();
    api.compare.mockResolvedValueOnce({
      ok: true,
      path: DOSYA,
      variants: 1,
      rows: [
        { host: 'ORNGXP01', exists: true, sha256: SHA, size: 2048, mtime: '2026-11-20 10:00' },
        { host: 'ORNGXP02', exists: false, sha256: null, size: null, mtime: null }
      ]
    });
    fireEvent.click(dugme('Diğer sunucularda'));
    const p = await screen.findByRole('dialog', { name: 'Diğer sunucularda' });
    expect(api.compare).toHaveBeenLastCalledWith(DOSYA);
    expect(within(p).getByText('1 sunucuda var · 1 farklı sürüm')).toBeTruthy();
    const satirlar = within(p).getAllByRole('row').slice(1);
    expect(satirlar.map((r) => r.textContent)).toEqual([
      'ORNGXP01aaaaaaaaaa2026-11-20 10:00',
      'ORNGXP02yok'
    ]);
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    api.compare.mockResolvedValueOnce({ ok: false, message: 'karşılaştırma okunamadı: HTTP 403' });
    fireEvent.click(dugme('Diğer sunucularda'));
    await waitFor(() =>
      expect(api.toast.error).toHaveBeenCalledWith('karşılaştırma okunamadı: HTTP 403')
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    api.compare.mockResolvedValueOnce({ ok: false });
    fireEvent.click(dugme('Diğer sunucularda'));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('Karşılaştırma okunamadı.'));
    api.compare.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(dugme('Diğer sunucularda'));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('ağ yok'));

    // dosya okunamadi: editor degismez, hata bildirilir
    api.file.mockResolvedValueOnce({ ...dosya(), ok: false, message: 'izin yok' });
    fireEvent.click(dugme(/^nginx\.conf/));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('izin yok'));
    api.file.mockResolvedValueOnce({ ...dosya(), ok: false });
    fireEvent.click(dugme(/^nginx\.conf/));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('Dosya okunamadı.'));
    expect(editor().value).toBe(ICERIK);
  });

  it('NK8 geçmiş: sürümler, fark, şu ankiyle, bu sürüme dön; okunamayan geçmiş "kayıt yok" demez', async () => {
    api.history.mockResolvedValue({
      ok: true,
      versions: [
        surum({
          id: 3,
          source: 'portal-publish',
          requester: 'yonetici',
          jobId: 77,
          oldSha256: SHA_ESKI,
          newSha256: SHA,
          hasOld: true,
          hasNew: true,
          pending: true,
          size: 2048
        }),
        surum({
          id: 2,
          fileOwner: 'nginx',
          oldSha256: SHA_ILK,
          newSha256: SHA_ESKI,
          hasOld: true,
          hasNew: true
        }),
        surum({ id: 1, source: 'first-seen', newSha256: SHA_ILK, hasNew: false, size: null }),
        surum({ id: 0, source: 'deleted' as NcChange['source'], newSha256: null })
      ]
    });
    const icerik: Record<string, string> = {
      [SHA]: ICERIK,
      [SHA_ESKI]: ICERIK2,
      [SHA_ILK]: ICERIK
    };
    api.blob.mockImplementation(async (sha: string) => ({
      ok: true,
      sha256: sha,
      content: icerik[sha]
    }));
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await dosyaAc();
    fireEvent.click(dugme('Geçmiş'));
    await screen.findByText('Portal publish');
    expect(api.history).toHaveBeenCalledWith('ORNGXP01', DOSYA);
    const satirlar = screen.getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(4);
    expect(within(satirlar[0]).getByText('yonetici')).toBeTruthy();
    expect(within(satirlar[0]).getByText('· job 77')).toBeTruthy();
    expect(within(satirlar[0]).getByText('şu anki')).toBeTruthy();
    expect(within(satirlar[0]).getByTitle('dokum henüz doğrulamadı')).toBeTruthy();
    expect(within(satirlar[1]).getByText('sunucuda değişti')).toBeTruthy();
    expect(within(satirlar[1]).getByText('nginx')).toBeTruthy();
    expect(within(satirlar[2]).getByText('ilk görülme')).toBeTruthy();
    expect(within(satirlar[2]).getAllByText('—')).toHaveLength(2); // kim ve boyut bilinmiyor
    expect(within(satirlar[3]).getByText('silindi')).toBeTruthy();
    // dugmeler: guncel surume "su ankiyle" / "bu surume don" yok; icerigi saklanmayana don yok
    expect(within(satirlar[0]).queryByRole('button', { name: 'şu ankiyle' })).toBeNull();
    expect(within(satirlar[0]).queryByRole('button', { name: 'bu sürüme dön' })).toBeNull();
    expect(within(satirlar[2]).queryByRole('button', { name: 'fark' })).toBeNull();
    expect(within(satirlar[2]).queryByRole('button', { name: 'bu sürüme dön' })).toBeNull();
    expect(within(satirlar[3]).queryAllByRole('button')).toHaveLength(0);

    fireEvent.click(within(satirlar[0]).getByRole('button', { name: 'fark' }));
    expect(await screen.findByText(/^önceki → /)).toBeTruthy();
    expect(api.blob).toHaveBeenCalledWith(SHA_ESKI);
    expect(api.blob).toHaveBeenCalledWith(SHA);
    expect(screen.getByText('+ listen 80;')).toBeTruthy();
    fireEvent.click(within(satirlar[2]).getByRole('button', { name: 'şu ankiyle' }));
    expect(await screen.findByText(/ → şu anki$/)).toBeTruthy();
    expect(await screen.findByText('içerik aynı')).toBeTruthy();

    // fark okunamadi
    api.blob.mockResolvedValueOnce({
      ok: false,
      sha256: SHA_ESKI,
      content: '',
      message: 'blob silinmiş'
    });
    fireEvent.click(within(satirlar[1]).getByRole('button', { name: 'şu ankiyle' }));
    expect(await screen.findByText('blob silinmiş')).toBeTruthy();
    api.blob.mockRejectedValueOnce(new Error('blob ucu düştü'));
    fireEvent.click(within(satirlar[1]).getByRole('button', { name: 'fark' }));
    expect(await screen.findByText('blob ucu düştü')).toBeTruthy();

    // bu surume don: okunamazsa bildirilir; okunursa editore alinir, gecmis kapanir
    api.blob.mockResolvedValueOnce({ ok: false, sha256: SHA_ESKI, content: '' });
    fireEvent.click(within(satirlar[1]).getByRole('button', { name: 'bu sürüme dön' }));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('İçerik yok.'));
    fireEvent.click(within(satirlar[1]).getByRole('button', { name: 'bu sürüme dön' }));
    await waitFor(() => expect(editor().value).toBe(ICERIK2));
    expect(api.toast.success).toHaveBeenCalledWith(
      'Sürüm editöre alındı — yayınlamak için "Yayınla (Publish)".'
    );
    expect(screen.queryByText('Portal publish')).toBeNull();
    expect(screen.getByText("değişti — push'lanmadı")).toBeTruthy();
  });

  it('NK8c geç gelen sürüm başka dosyanın taslağına, geç gelen fark başka seçimin altına yazılmaz', async () => {
    api.history.mockResolvedValue({
      ok: true,
      versions: [
        surum({ id: 2, oldSha256: SHA_ESKI, newSha256: SHA, hasOld: true, hasNew: true }),
        surum({ id: 1, oldSha256: SHA_ILK, newSha256: SHA_ESKI, hasOld: true, hasNew: true })
      ]
    });
    let coz: (v: unknown) => void = () => {};
    const gecik = () => new Promise((r) => (coz = r));
    api.blob.mockImplementation((sha: string) =>
      sha === SHA_ILK
        ? gecik()
        : Promise.resolve({ ok: true, sha256: sha, content: sha === SHA ? ICERIK : ICERIK2 })
    );
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await dosyaAc();
    fireEvent.click(dugme('Geçmiş'));
    const farklar = await screen.findAllByRole('button', { name: 'fark' });
    fireEvent.click(farklar[1]);
    await waitFor(() => expect(api.blob).toHaveBeenCalledWith(SHA_ILK));
    fireEvent.click(farklar[0]);
    expect(await screen.findByText('+ listen 80;')).toBeTruthy();
    await act(async () => coz({ ok: true, sha256: SHA_ILK, content: 'geç gelen' }) as undefined);
    expect(screen.queryByText('- geç gelen')).toBeNull();
    expect(screen.getByText('+ listen 80;')).toBeTruthy();

    api.blob.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(dugme('bu sürüme dön'));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('ağ yok'));
    api.blob.mockImplementationOnce(gecik);
    fireEvent.click(dugme('bu sürüme dön'));
    api.file.mockImplementation(async (h: string, p: string) =>
      dosya({ host: h, path: p, content: 'başka dosya' })
    );
    fireEvent.click(dugme(/^nginx\.conf/));
    await waitFor(() => expect(editor().value).toBe('başka dosya'));
    await act(async () => coz({ ok: true, sha256: SHA_ESKI, content: ICERIK2 }) as undefined);
    expect(editor().value).toBe('başka dosya');
    // Baska sunucudaki ayni yol da baska dosyadir.
    fireEvent.click(dugme('Geçmiş'));
    api.blob.mockImplementationOnce(gecik);
    fireEvent.click(await screen.findByRole('button', { name: 'bu sürüme dön' }));
    await sunucuSec('ORNGXP02');
    api.file.mockResolvedValue(
      dosya({ host: 'ORNGXP02', path: NGINX_CONF, content: 'öteki sunucu' })
    );
    fireEvent.click(await screen.findByRole('button', { name: /^nginx\.conf/ }));
    await waitFor(() => expect(editor().value).toBe('öteki sunucu'));
    await act(async () => coz({ ok: true, sha256: SHA_ESKI, content: ICERIK2 }) as undefined);
    expect(editor().value).toBe('öteki sunucu');
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('NK8b geçmiş boş, okunamadı (yetki / sunucu) ve ağ hatası', async () => {
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await dosyaAc();
    fireEvent.click(dugme('Geçmiş'));
    expect(await screen.findByText('Henüz kayıt yok — ilk dokumdan sonra oluşur.')).toBeTruthy();
    fireEvent.click(dugme('Geçmiş'));
    expect(screen.queryByText(/Henüz kayıt yok/)).toBeNull();

    // Degisiklikler sekmesi kapali kullanici: /history 403; "kayit yok" DEGIL
    api.history.mockResolvedValueOnce({
      ok: false,
      versions: [],
      message: 'Bu bölüme erişiminiz yok.'
    });
    fireEvent.click(dugme('Geçmiş'));
    const hata = await screen.findByTestId('nc-gecmis-hata');
    expect(hata.textContent).toBe('Sürüm geçmişi okunamadıBu bölüme erişiminiz yok.Tekrar dene');
    expect(screen.queryByText(/Henüz kayıt yok/)).toBeNull();
    fireEvent.click(dugme('Geçmiş'));
    api.history.mockResolvedValueOnce({ ok: false });
    fireEvent.click(dugme('Geçmiş'));
    expect((await screen.findByTestId('nc-gecmis-hata')).textContent).toBe(
      'Sürüm geçmişi okunamadıTekrar dene'
    );
    fireEvent.click(dugme('Geçmiş'));
    api.history.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(dugme('Geçmiş'));
    expect((await screen.findByTestId('nc-gecmis-hata')).textContent).toBe(
      'Sürüm geçmişi okunamadıağ yokTekrar dene'
    );
    expect(screen.queryByText(/Henüz kayıt yok/)).toBeNull();
    // Tekrar dene yeniden okur
    fireEvent.click(
      within(screen.getByTestId('nc-gecmis-hata')).getByRole('button', { name: 'Tekrar dene' })
    );
    expect(await screen.findByText('Henüz kayıt yok — ilk dokumdan sonra oluşur.')).toBeTruthy();
    expect(screen.queryByTestId('nc-gecmis-hata')).toBeNull();
  });

  it('NK9 salt okunur kullanıcı: yenileme, yeni dosya, yayın ve geri dönüş yok', async () => {
    api.rol = 'User';
    api.history.mockResolvedValue({
      ok: true,
      versions: [
        surum({ id: 2, oldSha256: SHA_ILK, newSha256: SHA_ESKI, hasOld: true, hasNew: true })
      ]
    });
    await ac();
    dugmeYok(/Seçilileri yenile/);
    dugmeYok('Tüm filo');
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    await screen.findByRole('button', { name: /^nginx\.conf/ });
    // dokum yenileme yalniz Admin (sunucu /refresh'i Admin disina 403 ile kapatir)
    dugmeYok('Yenile');
    dugmeYok('Yeni dosya');
    expect(screen.getByText('Ağaçtan bir dosya seçin.')).toBeTruthy();
    await dosyaAc();
    expect(editor().readOnly).toBe(true);
    expect(screen.getByText('Salt okunur — değişiklik yalnız Admin.')).toBeTruthy();
    dugmeYok('Yayınla (Publish)');
    fireEvent.click(dugme('Geçmiş'));
    await screen.findByText('sunucuda değişti');
    expect(dugme('şu ankiyle')).toBeTruthy();
    dugmeYok('bu sürüme dön');
  });

  it('NK9b 512 KB üstü dosya: içerik yok, editör Admin için de salt okunur', async () => {
    api.file.mockResolvedValue(dosya({ content: null, tooLarge: true, size: 600000 }));
    await ac();
    grupAc('WEBFORMS');
    await sunucuSec('ORNGXP01');
    fireEvent.click(await screen.findByRole('button', { name: /^application-confs/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^odeme\.conf/ }));
    expect(await screen.findByText('512 KB üstü — içerik dokumde yok')).toBeTruthy();
    expect(screen.getByText('585.9 KB')).toBeTruthy();
    expect(editor().value).toBe('');
    expect(editor().readOnly).toBe(true);
  });

  it("NK10 Instances'tan açılan sunucu Konfigürasyon'da seçili gelir", async () => {
    render(<NginxConsolePage />, { initialEntries: ['/nginx-console?tab=instances'] });
    fireEvent.click(await screen.findByRole('button', { name: 'orngxp04' }));
    await waitFor(() => expect(api.tree).toHaveBeenCalledWith('ORNGXP04'));
    expect(await screen.findByRole('heading', { name: 'ORNGXP04' })).toBeTruthy();
    expect((await screen.findByRole('button', { name: /^ORNGXP04/ })).ariaCurrent).toBe('true');
  });
});

describe('Nginx Hub › Konfigürasyon › sunucu › namespace › uygulama', () => {
  const CONFD = '/usr/nginx/conf.d';
  const A_CONF = `${CONFD}/application-confs/webforms-wf-a-ns-prod.conf`;
  const B_CONF = `${CONFD}/application-confs/webforms-wf-b-ns-prod.conf`;
  const ESKI_CONF = `${CONFD}/application-confs/eski-ns-test.conf`;
  const VHOST = `${CONFD}/WEBFORMS-PROD.conf`;
  const kayit = (path: string, o: Partial<NcTreeFile> = {}): NcTreeFile => ({
    name: path.split('/').pop() as string,
    path,
    size: 100,
    mtime: '2026-12-20',
    sha256: SHA,
    ...o
  });
  const spaAgaci = (host: string, o: Partial<NcTree> = {}) =>
    agac(host, {
      uygulamaHata: null,
      uygulamalar: {
        'ns-prod/wf-a': [A_CONF, VHOST],
        'ns-prod/wf-b': [B_CONF, VHOST],
        'ns-test/eski': [ESKI_CONF]
      },
      tree: {
        name: '/usr/nginx',
        path: '/usr/nginx',
        files: [],
        dirs: [
          {
            name: 'conf.d',
            path: CONFD,
            files: [kayit(VHOST)],
            dirs: [
              {
                name: 'application-confs',
                path: `${CONFD}/application-confs`,
                dirs: [],
                files: [kayit(A_CONF), kayit(B_CONF), kayit(ESKI_CONF, { yuklenmiyor: true })]
              }
            ]
          }
        ]
      },
      ...o
    });
  const icerik = (host: string, path: string) => `# ${host} ${path}`;
  const Konum = () => (
    <output data-testid="konum" data-gecis={useNavigationType()}>
      {useLocation().search}
    </output>
  );
  const adres = () =>
    Object.fromEntries(new URLSearchParams(screen.getByTestId('konum').textContent!));
  const goster = (giris: string) =>
    render(
      <>
        <Link to="/nginx-console">Menü</Link>
        <NginxConsolePage />
        <Konum />
      </>,
      { initialEntries: [`/nginx-console${giris}`] }
    );
  const acilan = (host: string, path: string) =>
    waitFor(() => expect(editor().value).toBe(icerik(host, path)));
  const baslik = (ad: string) => screen.findByRole('heading', { name: ad });
  const acikMi = (ad: RegExp) => dugme(ad).ariaExpanded;

  beforeEach(() => {
    api.tree.mockImplementation(async (h: string) => spaAgaci(h));
    api.file.mockImplementation(async (h: string, p: string) =>
      dosya({ host: h, path: p, content: icerik(h, p) })
    );
  });

  it('NK11 uygulama seçilince kendi conf’u açılır; yer adreste ve başlıkta', async () => {
    goster('?tab=config&host=orngxp01');
    await baslik('ORNGXP01');
    // Açılış: namespace görünümü, namespace'ler kapalı.
    expect(dugme('Namespace › uygulama (3)').ariaPressed).toBe('true');
    expect(acikMi(/^ns-prod/)).toBe('false');
    dugmeYok(/^wf-a/);
    fireEvent.click(dugme(/^ns-prod/));
    await baslik('ORNGXP01 › ns-prod');
    expect(dugme(/^wf-b/)).toBeTruthy();
    expect(api.file).not.toHaveBeenCalled();
    fireEvent.click(dugme(/^wf-a/));
    await baslik('ORNGXP01 › ns-prod › wf-a');
    await acilan('ORNGXP01', A_CONF);
    expect(adres()).toEqual({ tab: 'config', host: 'ORNGXP01', ns: 'ns-prod', app: 'wf-a' });
    expect(screen.getByTestId('konum').dataset.gecis).toBe('REPLACE'); // geri tuşu seçimlerle dolmaz
    expect(dugme(/^webforms-wf-a-ns-prod\.conf/).ariaCurrent).toBe('true');
    // Onu yayınlayan vhost da uygulamanın altında.
    fireEvent.click(dugme(/^WEBFORMS-PROD\.conf/));
    await acilan('ORNGXP01', VHOST);
    // Bir seferde bir uygulama; yeniden tıklanınca kapanır, bir daha seçilince conf'u yine açılır.
    fireEvent.click(dugme(/^wf-b/));
    await acilan('ORNGXP01', B_CONF);
    dugmeYok(/^webforms-wf-a/);
    fireEvent.click(dugme(/^wf-b/));
    await baslik('ORNGXP01 › ns-prod');
    fireEvent.click(dugme(/^wf-b/));
    await waitFor(() => expect(api.file).toHaveBeenCalledTimes(4));
    fireEvent.click(dugme(/^ns-prod/));
    await baslik('ORNGXP01');
    expect(adres()).toEqual({ tab: 'config', host: 'ORNGXP01' });
    // Arama namespace'leri açar; nginx'in yüklemediği conf işaretlidir.
    const ara = screen.getByLabelText('Uygulama ara');
    fireEvent.change(ara, { target: { value: ' ESK' } });
    dugmeYok(/^ns-prod/);
    fireEvent.click(dugme(/^eski/));
    await acilan('ORNGXP01', ESKI_CONF);
    expect(within(dugme(/^eski-ns-test\.conf/)).getByText('yüklenmiyor')).toBeTruthy();
    fireEvent.change(ara, { target: { value: 'yok-boyle' } });
    expect(screen.getByText('Eşleşen uygulama yok.')).toBeTruthy();
    fireEvent.click(dugme('Dosya ağacı'));
    expect(acikMi(/^application-confs/)).toBe('false');
    dugmeYok(/^eski1/);
  });

  it('NK12 paylaşılan bağlantı aynı yeri açar; döküm yenilenince yazılan taslak kalır', async () => {
    goster('?tab=config&host=ORNGXP01&ns=ns-prod&app=wf-a');
    await acilan('ORNGXP01', A_CONF);
    await baslik('ORNGXP01 › ns-prod › wf-a');
    expect((await screen.findByRole('button', { name: /^ORNGXP01/ })).ariaCurrent).toBe('true');
    yaz('taslak');
    api.refresh.mockResolvedValue({ ok: true, jobId: 7, awxServerId: 0 });
    api.jobStatus.mockResolvedValue({ ok: true, status: 'successful', output: '' });
    fireEvent.click(dugme('Yenile'));
    await waitFor(() => expect(api.addJob).toHaveBeenCalled());
    await act(async () => {
      await sonIs().fetchStatus();
    });
    await waitFor(() => expect(api.tree).toHaveBeenCalledTimes(2));
    expect(editor().value).toBe('taslak');
    expect(api.file).toHaveBeenCalledTimes(1);
    // Yenilenen ağaç okunamadı, sonra okundu: uygulamanın conf'u yeniden açılıp taslağı silmez.
    api.tree.mockRejectedValueOnce(new Error('ağaç ucu düştü'));
    fireEvent.click(dugme('Yenile'));
    await waitFor(() => expect(api.addJob).toHaveBeenCalledTimes(2));
    await act(async () => {
      await sonIs().fetchStatus();
    });
    fireEvent.click(await screen.findByRole('button', { name: /Tekrar dene/ }));
    await baslik('ORNGXP01 › ns-prod › wf-a');
    await act(async () => {});
    expect(editor().value).toBe('taslak');
    expect(api.file).toHaveBeenCalledTimes(1);
  });

  it('NK13 uygulama o sunucuda yoksa ya da conf içeriği okunamadıysa ekran bunu yazar', async () => {
    const farkli: Record<string, Partial<NcTree>> = {
      ORNGXP02: { uygulamalar: { 'ns-prod/wf-b': [B_CONF] } },
      ORNGXP04: { uygulamalar: null, uygulamaHata: 'döküm çok büyük' },
      ORNGXP06: { uygulamalar: {} }
    };
    api.tree.mockImplementation(async (h: string) => spaAgaci(h, farkli[h]));
    goster('?tab=config&host=ORNGXP01&ns=ns-prod&app=wf-a');
    await acilan('ORNGXP01', A_CONF);
    // Aynı uygulamaya öteki sunucuda bakılır: adres kalır, orada yoksa söylenir.
    await sunucuSec('ORNGXP02');
    expect(
      await screen.findByText('Bu sunucunun conf dosyalarında ns-prod › wf-a yok.')
    ).toBeTruthy();
    await baslik('ORNGXP02 › ns-prod');
    expect(adres()).toEqual({ tab: 'config', host: 'ORNGXP02', ns: 'ns-prod', app: 'wf-a' });
    expect(api.file).toHaveBeenCalledTimes(1);
    // İlk sunucuya dönünce conf yeniden açılır (sunucu değişince editör boşalmıştı).
    await sunucuSec('ORNGXP01');
    await acilan('ORNGXP01', A_CONF);
    // Okunamadı ≠ yok: sebep yazar, dosya ağacı çalışır, "yok" denmez.
    await sunucuSec('ORNGXP04');
    expect(await screen.findByText('Namespace görünümü yok: döküm çok büyük')).toBeTruthy();
    expect(screen.queryByText(/conf dosyalarında/)).toBeNull();
    expect(dugme(/^application-confs/)).toBeTruthy();
    dugmeYok('Dosya ağacı');
    // Uygulaması olmayan sunucu: seçici yok, dosya ağacı.
    await sunucuSec('ORNGXP06');
    await baslik('ORNGXP06');
    expect(await screen.findByRole('button', { name: /^application-confs/ })).toBeTruthy();
    dugmeYok(/^Namespace › uygulama/);
  });

  it('NK13b yalnız namespace verilen adres: o sunucuda yoksa söylenir', async () => {
    goster('?tab=config&host=ORNGXP01&ns=ns-baska');
    expect(await screen.findByText('Bu sunucunun conf dosyalarında ns-baska yok.')).toBeTruthy();
    await baslik('ORNGXP01');
    fireEvent.click(dugme(/^ns-prod/));
    await baslik('ORNGXP01 › ns-prod');
    expect(screen.queryByText(/conf dosyalarında/)).toBeNull();
  });

  it('NK14 geç gelen yanıt başka sunucunun ya da uygulamanın altında gösterilmez', async () => {
    const bekleyen: Record<string, () => void> = {};
    const gecik = <T,>(ad: string, deger: T) =>
      new Promise<T>((r) => {
        bekleyen[ad] = () => r(deger);
      });
    api.tree.mockImplementation((h: string) =>
      h === 'ORNGXP01' ? gecik('agac', spaAgaci(h)) : Promise.resolve(spaAgaci(h))
    );
    goster('?tab=config&host=ORNGXP01');
    await screen.findByRole('button', { name: /^ORNGXP02/ });
    await sunucuSec('ORNGXP02');
    fireEvent.click(await screen.findByRole('button', { name: /^ns-prod/ }));
    await act(async () => bekleyen.agac());
    await baslik('ORNGXP02 › ns-prod');
    expect(dugme(/^wf-a/)).toBeTruthy();
    // İlk uygulamanın conf'u, ikincisi açıldıktan sonra gelir.
    api.file.mockImplementationOnce((h: string, p: string) =>
      gecik('dosya', dosya({ host: h, path: p, content: 'geç gelen' }))
    );
    fireEvent.click(dugme(/^wf-a/));
    await waitFor(() => expect(api.file).toHaveBeenCalledWith('ORNGXP02', A_CONF));
    fireEvent.click(dugme(/^wf-b/));
    await acilan('ORNGXP02', B_CONF);
    await act(async () => bekleyen.dosya());
    expect(editor().value).toBe(icerik('ORNGXP02', B_CONF));
    // Sunucu değiştikten sonra gelen dosya, yeni sunucunun adı altında açılmaz.
    api.tree.mockImplementation(async (h: string) =>
      spaAgaci(h, h === 'ORNGXP04' ? { uygulamalar: {} } : {})
    );
    api.file.mockImplementationOnce((h: string, p: string) =>
      gecik('eski', dosya({ host: h, path: p, content: 'eski sunucudan' }))
    );
    fireEvent.click(dugme(/^wf-a/));
    await waitFor(() => expect(api.file).toHaveBeenLastCalledWith('ORNGXP02', A_CONF));
    await sunucuSec('ORNGXP04');
    await screen.findByRole('button', { name: /^application-confs/ });
    await act(async () => bekleyen.eski());
    expect(document.querySelector('section textarea')).toBeNull();
    await sunucuSec('ORNGXP02');
    await acilan('ORNGXP02', A_CONF);
    fireEvent.click(dugme(/^wf-b/));
    await acilan('ORNGXP02', B_CONF);
    // Okunamayan dosya sessiz kalmaz.
    api.file.mockRejectedValueOnce(new Error('ağ hatası'));
    fireEvent.click(dugme(/^WEBFORMS-PROD\.conf/));
    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('ağ hatası'));
    expect(editor().value).toBe(icerik('ORNGXP02', B_CONF));
  });

  /** Editörde seçili gösterilen yazı. */
  const secili = () => editor().value.slice(editor().selectionStart, editor().selectionEnd);
  const PROXY = {
    uygulamalar: {
      'ns-prod/wf-a': [A_CONF, VHOST],
      'ns-prod/kart': [VHOST],
      'ns-prod/odeme': [B_CONF, VHOST]
    },
    proxyler: {
      'ns-prod/kart': { hedefler: ['kart-ns', 'deniz'], ekli: true },
      'ns-prod/odeme': { hedefler: ['odeme-ns-prod.apps.invalid'], ekli: false }
    },
    baglanamayan: [
      { hedef: 'a-b-c', belirsiz: ['b-c/a', 'c/a-b'], dosyalar: [VHOST, A_CONF] },
      { hedef: 'eski.invalid', belirsiz: [], dosyalar: [B_CONF] }
    ],
    proxyHata: null
  };

  it('NK21 proxy_pass ile giden uygulama etiketlidir; dosya onun satırında açılır; bağlanamayan hedefler listelenir', async () => {
    const vhost = [
      'server {',
      '  # location /k/ { proxy_pass https://kart-ns/; }',
      '  location /k2/ { proxy_pass https://kart-ns-yeni/; }',
      '  location /k/ { proxy_pass https://kart-ns$request_uri; }',
      `  location /o/ { include ${B_CONF}; }`,
      '  location /abc/ { proxy_pass http://a-b-c; }',
      '}'
    ].join('\n');
    const odeme = 'proxy_pass https://odeme-ns-prod.apps.invalid/;';
    const wfA = 'alias /usr/nginx/applications/ns-prod/wf-a/;';
    const metinler: Record<string, string> = { [VHOST]: vhost, [B_CONF]: odeme, [A_CONF]: wfA };
    api.tree.mockImplementation(async (h: string) => spaAgaci(h, PROXY));
    api.file.mockImplementation(async (h: string, p: string) =>
      dosya({ host: h, path: p, content: metinler[p] ?? icerik(h, p) })
    );
    goster('?tab=config&host=ORNGXP01&ns=ns-prod');
    await baslik('ORNGXP01 › ns-prod');
    expect(within(dugme(/^kart/)).getByText('proxy · -prod eklendi').title).toBe(
      'proxy_pass hedefi: kart-ns, deniz'
    );
    expect(within(dugme(/^odeme/)).getByText('proxy')).toBeTruthy();
    expect(within(dugme(/^wf-a/)).queryByText(/proxy/)).toBeNull();
    // Yorum satırı ve daha uzun ad atlanır; odak ağaçta kalır.
    fireEvent.click(dugme(/^kart/));
    await waitFor(() => expect(editor()?.value).toBe(vhost));
    expect(secili()).toBe('//kart-ns');
    expect(editor().value.slice(editor().selectionEnd)).toMatch(/^\$request_uri/);
    expect(document.activeElement).not.toBe(editor());
    // SPA: dizinini gösteren satır.
    fireEvent.click(dugme(/^wf-a/));
    await waitFor(() => expect(editor().value).toBe(wfA));
    expect(secili()).toBe('/applications/ns-prod/wf-a');
    // Uygulamanın kendi conf'u, sonra vhost: orada onu include eden satır.
    fireEvent.click(dugme(/^odeme/));
    await waitFor(() => expect(editor().value).toBe(odeme));
    expect(secili()).toBe('//odeme-ns-prod.apps.invalid');
    fireEvent.click(dugme(/^WEBFORMS-PROD\.conf/));
    await waitFor(() => expect(editor().value).toBe(vhost));
    expect(secili()).toBe('/webforms-wf-b-ns-prod.conf');
    // Bağlanamayan hedef: belirsizse adayları yazar, yazıldığı satır açılır.
    const liste = screen.getByText('Uygulamaya bağlanamayan proxy hedefi (2)');
    expect(liste.closest('details')!.open).toBe(false);
    fireEvent.click(liste);
    expect(liste.closest('details')!.open).toBe(true);
    expect(dugme(/^a-b-c/).textContent).toBe('a-b-c · belirsiz: b-c/a, c/a-b');
    fireEvent.click(dugme(/^a-b-c/));
    await waitFor(() => expect(secili()).toBe('//a-b-c'));
    fireEvent.click(dugme('eski.invalid'));
    await waitFor(() => expect(editor().value).toBe(odeme));
    // Dosya ağacından açılan dosyada aranacak uygulama yok: dosya baştan, seçimsiz açılır.
    editor().scrollTop = 50;
    fireEvent.click(dugme('Dosya ağacı'));
    fireEvent.click(dugme(/^WEBFORMS-PROD\.conf/));
    await waitFor(() => expect(editor().value).toBe(vhost));
    expect([secili(), editor().scrollTop]).toEqual(['', 0]);
  });

  it('NK22 envanter okunamazsa "yok" denmez; bulunamayan uygulama bağlanamayan hedeflere yönlendirir', async () => {
    const dusen = { ...PROXY, uygulamalar: { 'ns-prod/wf-a': [A_CONF] }, baglanamayan: [] };
    api.tree.mockImplementationOnce(async (h: string) =>
      spaAgaci(h, { ...dusen, proxyler: {}, proxyHata: 'envanter düştü' })
    );
    goster('?tab=config&host=ORNGXP01&ns=ns-prod&app=kart');
    const uyari = await screen.findByTestId('nc-proxy-hata');
    expect(uyari.textContent).toContain('Proxy ile giden uygulamalar okunamadı');
    expect(uyari.textContent).toContain('envanter düştü');
    expect(screen.queryByText(/conf dosyalarında/)).toBeNull();
    expect(screen.queryByText(/bağlanamayan proxy hedefi/)).toBeNull();
    expect(dugme(/^wf-a/)).toBeTruthy();
    // Tekrar denenince okunur: uygulamanın conf'u açılır.
    api.tree.mockImplementation(async (h: string) => spaAgaci(h, PROXY));
    fireEvent.click(within(uyari).getByRole('button', { name: /Tekrar dene/ }));
    await baslik('ORNGXP01 › ns-prod › kart');
    await acilan('ORNGXP01', VHOST);
    expect(screen.queryByTestId('nc-proxy-hata')).toBeNull();
    // Öteki sunucuda bulunamadı ama bağlanamayan hedef var: "yok" denmez.
    api.tree.mockImplementation(async (h: string) =>
      spaAgaci(h, { ...PROXY, uygulamalar: {}, proxyler: {} })
    );
    await sunucuSec('ORNGXP02');
    expect(
      await screen.findByText(
        'Bu sunucunun conf dosyalarında ns-prod › kart bulunamadı; bağlanamayan hedeflerden biri olabilir.'
      )
    ).toBeTruthy();
    expect(screen.getByText('Uygulamaya bağlanamayan proxy hedefi (2)')).toBeTruthy();
    expect(dugme(/^application-confs/)).toBeTruthy();
  });

  it('NK23 büyük döküm: uygulamaların nereden bulunduğu ve geçmişin neden boş olduğu yazılır', async () => {
    const not = /uygulamalar yalnız nginx'in yüklediği dosyalardan bulundu/;
    const farkli: Record<string, Partial<NcTree>> = {
      ORNGXP01: { buyukDokum: true },
      ORNGXP02: { buyukDokum: true, uygulamalar: null, uygulamaHata: 'döküm çok büyük' }
    };
    api.tree.mockImplementation(async (h: string) => spaAgaci(h, farkli[h]));
    api.history.mockResolvedValue({ ok: true, versions: [] });
    goster('?tab=config&host=ORNGXP01&ns=ns-prod&app=wf-a');
    await acilan('ORNGXP01', A_CONF);
    expect(screen.getByText(not)).toBeTruthy();
    fireEvent.click(dugme('Geçmiş'));
    expect(await screen.findByText(/yalnız Portal'dan yapılan yayınlar kayıtlı/)).toBeTruthy();
    await waitFor(() => expect(api.history).toHaveBeenCalled());
    expect(screen.queryByText(/ilk dokumdan sonra oluşur/)).toBeNull();
    // Uygulamalar hiç okunamadıysa yalnız sebebi yazar.
    await sunucuSec('ORNGXP02');
    expect(await screen.findByText('Namespace görünümü yok: döküm çok büyük')).toBeTruthy();
    expect(screen.queryByText(not)).toBeNull();
    // Olağan dökümde not yoktur.
    await sunucuSec('ORNGXP04');
    await acilan('ORNGXP04', A_CONF);
    expect(screen.queryByText(not)).toBeNull();
  });

  it('NK15 başka sekmeye gidip dönünce seçim kalır', async () => {
    goster('?tab=config&host=ORNGXP01&ns=ns-prod&app=wf-b');
    await acilan('ORNGXP01', B_CONF);
    fireEvent.click(dugme('RP Seçimi'));
    await waitFor(() => expect(adres().tab).toBe('rvpsecim'));
    expect(screen.queryByRole('heading', { name: /^ORNGXP01/ })).toBeNull();
    fireEvent.click(dugme('Konfigürasyon'));
    await baslik('ORNGXP01 › ns-prod › wf-b');
    await acilan('ORNGXP01', B_CONF);
    // SPA listesi: sunucu adı o sunucudaki uygulamayı açar.
    fireEvent.click(dugme('SPA Uygulamaları'));
    fireEvent.click(await screen.findByRole('button', { name: 'SPA satırındaki sunucu' }));
    await acilan('ORNGXP02', B_CONF);
    expect(adres()).toEqual({ tab: 'config', host: 'ORNGXP02', ns: 'ns-prod', app: 'wf-b' });
  });

  it('NK16 sekme adresten okunur: tanınmayan / kapalı sekme, eski ?tab=spa, menüden yeniden giriş', async () => {
    const acikSekme = () =>
      [
        'Dashboard',
        'Envanter',
        'Instances',
        'Konfigürasyon',
        'RP Seçimi',
        'SPA Uygulamaları'
      ].filter((ad) => screen.queryByRole('button', { name: ad })?.className.includes('shadow-sm'));
    const { unmount } = goster('?tab=boyle-sekme-yok');
    expect(acikSekme()).toEqual(['Dashboard']);
    unmount();
    const spa = goster('?tab=spa');
    expect(acikSekme()).toEqual(['SPA Uygulamaları']);
    spa.unmount();
    // Kullanıcıya kapalı sekmenin bağlantısı: ilk görünür sekme açılır, kapalı sekmenin ucu çağrılmaz.
    for (const k of ['dashboard', 'envanter', 'instances', 'config']) {
      api.kapali.add(`tab:nginx:${k}`);
    }
    api.kapali.add('tab:nginx:changes');
    api.kapali.add('tab:nginx:certs');
    api.kapali.add('tab:nginx:orphans');
    api.kapali.add('tab:nginx:drift');
    api.kapali.add('tab:nginx:cis');
    api.kapali.add('tab:nginx:ratelimit');
    const kapali = goster('?tab=config&host=ORNGXP01');
    expect(acikSekme()).toEqual(['RP Seçimi']);
    expect(api.tree).not.toHaveBeenCalled();
    kapali.unmount();
    api.kapali.clear();
    // Sol menüdeki "Nginx Hub": sayfa zaten açıkken de baştan (Dashboard) açılır.
    goster('?tab=config&host=ORNGXP01');
    await baslik('ORNGXP01');
    fireEvent.click(screen.getByRole('link', { name: 'Menü' }));
    await waitFor(() => expect(acikSekme()).toEqual(['Dashboard']));
  });

  it('NK17 kaynak notu doğrudan açılışta da "son tarama" yazar; liste okunmadan "tarama kaydı yok" denmez', async () => {
    const bekleyen: (() => void)[] = [];
    api.hosts.mockImplementation(
      () =>
        new Promise((r) => {
          bekleyen.push(() =>
            r({ ok: true, hosts: SUNUCULAR, consoleDir: '/sw', inventoryError: '' })
          );
        })
    );
    goster('?tab=config');
    await waitFor(() => expect(bekleyen).toHaveLength(2)); // sayfa + Konfigürasyon'un kendi listesi
    expect(screen.queryByText('tarama kaydı yok')).toBeNull();
    expect(screen.queryByText(/son tarama/)).toBeNull();
    await act(async () => bekleyen.forEach((b) => b()));
    expect(await screen.findByText(/son tarama/)).toBeTruthy();
    // Liste bir kez okunur: öteki döküm sekmesine geçiş onu yeniden istemez.
    fireEvent.click(dugme('Değişiklikler'));
    await waitFor(() => expect(adres().tab).toBe('changes'));
    await act(async () => {});
    expect(api.hosts).toHaveBeenCalledTimes(2);
  });

  it('NK18 yayın bitince: başka dosyaya geçildiyse açık dosya, yazmaya devam edildiyse taslak kalır', async () => {
    api.push.mockResolvedValue({ ok: true, jobId: 5, status: 'pending', awxServerId: 0 });
    const yayinla = async (metin: string) => {
      yaz(metin);
      fireEvent.click(dugme('Yayınla (Publish)'));
      const onay = await screen.findByRole('dialog', { name: 'Publish · değişiklik' });
      fireEvent.click(within(onay).getByRole('button', { name: 'Yayınla (1 sunucu)' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      return sonIs();
    };
    const bitir = (is: ReturnType<typeof sonIs>) =>
      act(async () => {
        await is.fetchStatus();
      });
    goster('?tab=config&host=ORNGXP01&ns=ns-prod&app=wf-a');
    await acilan('ORNGXP01', A_CONF);

    // 1) Yayından sonra başka uygulamaya geçildi: açık dosya ve taslağı yerinde kalır.
    const ilk = await yayinla('yeni sürüm');
    fireEvent.click(dugme(/^wf-b/));
    await acilan('ORNGXP01', B_CONF);
    yaz('b taslağı');
    const once = api.file.mock.calls.length;
    await bitir(ilk);
    expect(editor().value).toBe('b taslağı');
    expect(api.file.mock.calls).toHaveLength(once);

    // 2) Aynı dosyada yazmaya devam edildi: dosya yeniden okunur (yeni sha), taslak kalır.
    const ikinci = await yayinla('b sürümü');
    yaz('b sürümü ve devamı');
    api.file.mockResolvedValueOnce(dosya({ path: B_CONF, content: 'b sürümü', sha256: SHA_ESKI }));
    await bitir(ikinci);
    expect(await screen.findByText('sha bbbbbbbbbb')).toBeTruthy();
    expect(editor().value).toBe('b sürümü ve devamı');

    // 3) Dokunulmadı: sunucudaki hali gösterilir.
    const ucuncu = await yayinla('son sürüm');
    api.file.mockResolvedValueOnce(dosya({ path: B_CONF, content: 'son sürüm (sunucudan)' }));
    await bitir(ucuncu);
    await waitFor(() => expect(editor().value).toBe('son sürüm (sunucudan)'));

    // 4) Başka sunucuya geçildi: onun ağacına ve editörüne dokunulmaz.
    const dorduncu = await yayinla('dördüncü');
    await sunucuSec('ORNGXP02');
    await acilan('ORNGXP02', B_CONF);
    const [agacSayisi, dosyaSayisi] = [api.tree.mock.calls.length, api.file.mock.calls.length];
    await bitir(dorduncu);
    expect(api.tree.mock.calls).toHaveLength(agacSayisi);
    expect(api.file.mock.calls).toHaveLength(dosyaSayisi);
    expect(editor().value).toBe(icerik('ORNGXP02', B_CONF));
  });
});

describe('Nginx Hub › Değişiklikler', () => {
  it('NK19 okunamayan liste "Kayıt yok." demez; süzgeç değişince eski yanıt yazılmaz', async () => {
    const satir = (host: string) => surum({ host, hasOld: true, hasNew: true });
    api.changes.mockResolvedValueOnce({ ok: false, changes: [], message: 'değişiklik ucu düştü' });
    render(<NginxConsolePage />, { initialEntries: ['/nginx-console?tab=changes'] });
    expect(await screen.findByText('değişiklik ucu düştü')).toBeTruthy();
    expect(screen.queryByText('Kayıt yok.')).toBeNull();
    expect(screen.queryByText('0 kayıt')).toBeNull();
    api.changes.mockRejectedValueOnce(new Error('ağ koptu'));
    fireEvent.click(dugme(/Tekrar dene/));
    expect(await screen.findByText('ağ koptu')).toBeTruthy();
    // Yavaş yanıt: süzgeç değiştikten sonra gelirse yazılmaz.
    let gec = () => {};
    api.changes.mockImplementationOnce(
      () => new Promise((r) => (gec = () => r({ ok: true, changes: [satir('ORNGXP01')] })))
    );
    fireEvent.click(dugme('Yenile'));
    await waitFor(() => expect(api.changes).toHaveBeenCalledTimes(3));
    expect(screen.queryByText('ağ koptu')).toBeNull();
    api.changes.mockResolvedValueOnce({ ok: true, changes: [satir('ORNGXP02')] });
    fireEvent.click(dugme('Sunucuda değişti'));
    expect(await screen.findByText('ORNGXP02')).toBeTruthy();
    expect(screen.getByText('1 kayıt')).toBeTruthy();
    await act(async () => gec());
    expect(screen.queryByText('ORNGXP01')).toBeNull();
    expect(screen.getByText('ORNGXP02')).toBeTruthy();
  });
});
