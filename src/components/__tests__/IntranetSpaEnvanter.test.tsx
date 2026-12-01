// src/components/__tests__/IntranetSpaEnvanter.test.tsx — Nginx ARK SPA > Intranet SPA: sekmeler ve
// Envanter sekmesi (canlı Intranet SPA raporu).
//
// 2026-12-01 kullanıcı: "Intranet SPA envanterini tekrar getir, 'Intranet SPA Offload Geçişleri'
// diye ayrı bir sekme oluştur. insanları oraya yönlendireceğim." Geçiş takviminin testleri
// IntranetSpaPage.test.tsx'te (o sekmeye ?tab=gecisler ile girer).
// SEKMELER (IntranetSpaPage.tsx):
//   IK1 iki sekme, başlıklar birebir; varsayılan Envanter (rapor okunur, takvim okunmaz)
//   IK2 derin link ?tab=gecisler takvimi açar, rapor okunmaz; ?tab=envanter Envanter'i açar
//   IK3 bilinmeyen / boş ?tab= varsayılana düşer; ?sekme=gecisler de okunur; ikisi birlikte gelirse
//       geçerli olan kazanır (boş / bilinmeyen tab, geçerli sekme'yi ezmez), ikisi de geçerliyse tab
//   IK4 sekmeye tıklamak adresi ?tab= ile yazar, ?sekme silinir, öteki parametreler korunur; yalnız
//       açık sekme çizilir (Geçişler'e geçince envanter tablosu yok)
//   IK4b sekme gezintisi geçmişi doldurmaz (replace): iki tıklamadan sonra geri, önceki sayfaya döner
//   IK5 paket kurulumu Envanter'de, listenin altında; Geçişler sekmesinde yok
// ENVANTER (2026-10-19; 2026-11-27'de kaldırılıp 2026-12-01'de geri geldi, testler o günkü haliyle):
// intranet SPA'lar kullanılıyor mu raporu + ekiplerden kullanım beyanı. Yük Dynatrace'ten
// (BMW_Application_Usage), liste OpenShift'teki intranet SPA'lar.
//   IU1 varsayılan ortam PROD; ortam düğmesiyle diğer ortamlar; özet kutuları seçili ortamdan
//   IU2 Dynatrace beş durum ayrı: istek alıyor (sayı + pencere) / almıyor / servis yok / ölçülemedi /
//       ölçüm yok — son üçü "istek almıyor" YAZMAZ
//   IU3 beyan uygulama + namespace ile gider, aynı uygulamanın diğer satırı da güncellenir, beyan
//       eden yazılır; hata toast'a çıkar
//   IU3b beyan sonrası değerlendirme, özet ve süzgeç sunucuyu beklemeden güncellenir
//   IU4 özet kutuları süzgeç gibi çalışır (kapatma adayı, beyan bekleyen), ikinci tıklama kaldırır
//   IU5 satır ayrıntısı: route adresleri, cluster'lar, Dynatrace penceresi / servis / not
//   IU6 Dynatrace okunamadı ve sorunlu cluster bantları; CSV ölçülemeyene sayı yazmaz
//   IU7 kurulum sütunu (tamamlandı / kısmi + eksik sunucu / kurulu değil / ölçülemedi), özet kutusu
//       süzgeci, sunucu başına ayrıntı (paket / dosyalar / conf), taranmayan sunucu ve okunamadı
//       bantları, CSV
//   IU8 intranet dizin taraması okunamadı bandı
//   IU9 platform: ARK dışı cluster'lardaki intranet SPA'lar sessizce düşmez, bantta platform + sayı +
//       cluster (Nginx Hub › Kapsam & Taşıma ile aynı küme)
//   IU-EK ekip kaynağı: namespace yedeği işaretli, "veri yok" ≠ "bilinmiyor"
//   IU10 rapor alınamadı (ok:false ya da ağ hatası) bandı; Yenile taze okur
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router-dom';
import { render } from '@/test/test-utils';
import IntranetSpaPage from '@/components/IntranetSpaPage';
import { intranetCsvSatirlari, INTRANET_CSV_BASLIK } from '@/components/intranetEnvanter';
import type { IntranetRapor, IntranetSatir } from '@/api/arkSpaApi';
import { toast } from '@/hooks/useToast';

const mockRapor = vi.hoisted(() => vi.fn());
const mockBeyan = vi.hoisted(() => vi.fn());
const mockTakvim = vi.hoisted(() => vi.fn());
vi.mock('@/api/arkSpaApi', () => ({
  arkSpaApi: { intranet: mockRapor, intranetBeyan: mockBeyan, takvim: mockTakvim },
}));
// Paket kurulumu kendi testinde (IntranetPaketKurulum.test.tsx, Admin kapısı dahil); burada yalnız
// hangi sekmede ve nerede durduğu sınanır (IK5).
vi.mock('@/components/IntranetPaketKurulum', () => ({
  default: () => <section aria-label="Paket kurulumu (sahte)" />,
}));

const SAYFA = '/ark-spa/intranet-spa';
const SEKME_ADLARI = ['Envanter', 'Intranet SPA Offload Geçişleri'];
/** Adres çubuğu yerine: MemoryRouter'ın o anki arama dizgisi. */
function Konum() {
  return <output data-testid="konum">{useLocation().search}</output>;
}
const ac = (adres = SAYFA) =>
  render(
    <>
      <IntranetSpaPage />
      <Konum />
    </>,
    { initialEntries: [adres] },
  );
const sekme = (ad: string) => screen.getByRole('tab', { name: ad });
const takvimYanit = { ok: true, yukleme: null, rows: [], plan: [], takvimdeYok: [], canli: null };

const DT = { scanDate: '2026-10-18', windowDays: 35, services: 2, note: '', olcum: '' };
const SV = (host: string, status = 'OK') => ({
  host,
  site: host.includes('AP') ? 'Ankara' : 'Pendik',
  hys: status !== 'YOK',
  app: status === 'OK',
  conf: status === 'OK',
  status,
});
const TAMAM: IntranetSatir['kurulum'] = {
  durum: 'tamam',
  tam: 2,
  beklenen: 2,
  sunucular: [SV('ORNGXP50'), SV('ORNGXP51')],
  eksik: [],
  taranmayan: [],
  eslesme: 'kesin',
};
const R = (application: string, o: Partial<IntranetSatir> = {}): IntranetSatir => ({
  env: 'PROD',
  namespace: 'kart-prod',
  application,
  ag: 'intranet',
  adresler: [`${application}-kart-prod.apps.fw.sirket.invalid`],
  clusters: ['orocpp1', 'orocpp2'],
  eskiCluster: [],
  kapsam: { durum: 'tam', var: 2, toplam: 2 },
  zayifKanit: false,
  adKalibi: true,
  istek: 'var',
  req: 1234,
  dynatrace: DT,
  ekip: ['GT-Kart'],
  ekipEposta: ['kart@ornek.example'],
  inUse: null,
  inUseBy: null,
  inUseAt: null,
  note: '',
  degerlendirme: [],
  kurulum: TAMAM,
  ...o,
});
function rapor(o: Partial<IntranetRapor> = {}): IntranetRapor {
  return {
    ok: true,
    kesifTarihi: '2026-10-18',
    dynatraceTarihi: '2026-10-18',
    dynatraceOkunamadi: false,
    sorunluCluster: [],
    dizinDurum: 'var',
    dizinTarihi: '2026-10-18',
    taranmayanSunucu: [],
    rows: [
      R('aktif-ui'),
      R('atil-ui', {
        istek: 'yok',
        req: 0,
        inUse: 'no',
        inUseBy: 'ayse',
        degerlendirme: ['kapatma-adayi'],
      }),
      R('servissiz-ui', {
        istek: 'servis-yok',
        req: 0,
        dynatrace: { ...DT, services: 0 },
        kurulum: {
          durum: 'olculemedi',
          tam: 0,
          beklenen: 0,
          sunucular: [],
          eksik: [],
          taranmayan: ['ORNGXP50', 'ORNGXP51'],
          eslesme: '',
        },
      }),
      R('yarim-ui', {
        istek: 'olculemedi',
        req: null,
        dynatrace: { ...DT, services: 3, note: 'servis okunamadi: 403', olcum: '1/2' },
        kurulum: {
          durum: 'kismi',
          tam: 1,
          beklenen: 2,
          sunucular: [SV('ORNGXP50'), SV('ORNGXP51', 'MISSING_APP')],
          eksik: ['ORNGXP51'],
          taranmayan: ['ORNGXAP50'],
          eslesme: 'ek-prod',
        },
      }),
      R('olcumsuz-ui', {
        istek: 'olcum-yok',
        req: null,
        dynatrace: null,
        kurulum: {
          durum: 'yok',
          tam: 0,
          beklenen: 2,
          sunucular: [SV('ORNGXP50', 'YOK'), SV('ORNGXP51', 'YOK')],
          eksik: ['ORNGXP50', 'ORNGXP51'],
          taranmayan: [],
          eslesme: '',
        },
      }),
      R('aktif-ui', { env: 'TEST', namespace: 'kart-prod', istek: 'var', req: 9 }),
    ],
    envs: [
      {
        env: 'TEST',
        uygulama: 1,
        var: 1,
        yok: 0,
        servisYok: 0,
        olculemedi: 0,
        olcumYok: 0,
        beyanli: 0,
        kapatmaAdayi: 0,
        celiski: 0,
        kurulumTamam: 1,
        kurulumKismi: 0,
        kurulumYok: 0,
      },
      {
        env: 'PROD',
        uygulama: 5,
        var: 1,
        yok: 1,
        servisYok: 1,
        olculemedi: 1,
        olcumYok: 1,
        beyanli: 1,
        kapatmaAdayi: 1,
        celiski: 0,
        kurulumTamam: 2,
        kurulumKismi: 1,
        kurulumYok: 1,
      },
    ],
    ...o,
  };
}
const govdeSatirlari = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const satirMetni = (app: string) =>
  govdeSatirlari().find((r) => r.textContent?.includes(app))?.textContent || '';

beforeEach(() => {
  mockRapor.mockReset();
  mockBeyan.mockReset();
  mockTakvim.mockReset();
});

describe('Intranet SPA envanteri', () => {
  it('IU1 varsayılan ortam PROD; ortam düğmesi; özet seçili ortamdan', async () => {
    mockRapor.mockResolvedValue(rapor());
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(govdeSatirlari()).toHaveLength(5);
    const ozet = screen.getByTestId('intranet-ozet');
    expect(within(ozet).getByRole('button', { name: /uygulama\s*5/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /TEST/ }));
    expect(govdeSatirlari()).toHaveLength(1);
    expect(within(ozet).getByRole('button', { name: /uygulama\s*1/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /tüm ortamlar/ }));
    expect(govdeSatirlari()).toHaveLength(6);
  });

  it('IU2 Dynatrace beş durum ayrı', async () => {
    mockRapor.mockResolvedValue(rapor());
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(satirMetni('aktif-ui')).toMatch(/istek alıyor · 1\.234\s*\/ 35 gün/);
    expect(satirMetni('atil-ui')).toMatch(/istek almıyor/);
    for (const [app, metin] of [
      ['servissiz-ui', /Dynatrace servisi yok/],
      ['yarim-ui', /ölçülemedi/],
      ['olcumsuz-ui', /ölçüm yok/],
    ] as const) {
      expect(satirMetni(app)).toMatch(metin);
      expect(satirMetni(app)).not.toMatch(/istek almıyor/);
    }
    // ipucu Dynatrace'in notunu, kısmi ölçümü ve pencereyi söyler
    const yarim = govdeSatirlari().find((r) => r.textContent?.includes('yarim-ui'))!;
    const ipucu = within(yarim).getByText('ölçülemedi').getAttribute('title') || '';
    expect(ipucu).toMatch(/Not: servis okunamadi: 403/);
    expect(ipucu).toMatch(/Ölçülen cluster: 1\/2/);
    const aktif = govdeSatirlari().find((r) => r.textContent?.includes('aktif-ui'))!;
    expect(
      within(aktif)
        .getByText(/istek alıyor/)
        .getAttribute('title'),
    ).toMatch(/Son 35 günde 1\.234 istek/);
  });

  it('IU3 beyan uygulama seviyesinde yazılır; aynı uygulamanın diğer satırı da güncellenir; hata toast', async () => {
    mockRapor.mockResolvedValue(rapor());
    mockBeyan.mockResolvedValue({ ok: true, inUseBy: 'veli', inUseAt: '2026-10-19T08:00:00.000Z' });
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    fireEvent.change(screen.getByLabelText('aktif-ui ekip beyanı'), { target: { value: 'yes' } });
    await waitFor(() =>
      expect(mockBeyan).toHaveBeenCalledWith({
        namespace: 'kart-prod',
        application: 'aktif-ui',
        inUse: 'yes',
        note: '',
      }),
    );
    await waitFor(() => expect(satirMetni('aktif-ui')).toMatch(/veli/));
    fireEvent.click(screen.getByRole('button', { name: /tüm ortamlar/ }));
    const ikiSatir = govdeSatirlari().filter((r) => r.textContent?.includes('aktif-ui'));
    expect(ikiSatir).toHaveLength(2);
    for (const r of ikiSatir) expect(r.textContent).toMatch(/veli/);
    const hata = vi.spyOn(toast, 'error');
    mockBeyan.mockResolvedValue({ ok: false, message: 'Geçersiz beyan.' });
    fireEvent.change(screen.getByLabelText('olcumsuz-ui ekip beyanı'), { target: { value: 'no' } });
    await waitFor(() => expect(hata).toHaveBeenCalledWith('Geçersiz beyan.'));
    expect(satirMetni('olcumsuz-ui')).not.toMatch(/veli/);
    hata.mockRestore();
  });

  it('IU3b beyan sonrasi degerlendirme, ozet ve suzgec beklemeden guncellenir', async () => {
    mockRapor.mockResolvedValue(
      rapor({
        rows: [
          R('bekle-ui', { istek: 'yok', req: 0, degerlendirme: ['teyit-bekliyor'] }),
          R('celiski-ui'),
        ],
      }),
    );
    mockBeyan.mockResolvedValue({ ok: true, inUseBy: 'veli', inUseAt: '2026-10-19T08:00:00.000Z' });
    render(<IntranetSpaPage />);
    await screen.findByText('bekle-ui');

    fireEvent.change(screen.getByLabelText('bekle-ui ekip beyanı'), { target: { value: 'no' } });
    await waitFor(() => expect(satirMetni('bekle-ui')).toMatch(/kapatma adayı/));
    expect(satirMetni('bekle-ui')).not.toMatch(/ekip teyidi bekleniyor/);

    fireEvent.change(screen.getByLabelText('celiski-ui ekip beyanı'), { target: { value: 'no' } });
    await waitFor(() => expect(satirMetni('celiski-ui')).toMatch(/çelişki/));

    const ozet = screen.getByTestId('intranet-ozet');
    expect(within(ozet).getByRole('button', { name: /kapatma adayı\s*1/ })).toBeTruthy();
    const celiski = within(ozet).getByRole('button', { name: /çelişki\s*1/ });
    fireEvent.click(celiski);
    expect(govdeSatirlari().map((x) => x.textContent)).toEqual([
      expect.stringContaining('celiski-ui'),
    ]);
  });

  it('IU4 özet kutuları süzgeç gibi çalışır', async () => {
    mockRapor.mockResolvedValue(rapor());
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    const ozet = screen.getByTestId('intranet-ozet');
    const kutu = within(ozet).getByRole('button', { name: /kapatma adayı/ });
    fireEvent.click(kutu);
    expect(kutu.getAttribute('aria-pressed')).toBe('true');
    expect(govdeSatirlari().map((r) => r.textContent)).toEqual([
      expect.stringContaining('atil-ui'),
    ]);
    fireEvent.click(kutu);
    expect(govdeSatirlari()).toHaveLength(5);
    fireEvent.click(within(ozet).getByRole('button', { name: /servis yok/ }));
    expect(govdeSatirlari().map((r) => r.textContent)).toEqual([
      expect.stringContaining('servissiz-ui'),
    ]);
    fireEvent.click(within(ozet).getByRole('button', { name: /servis yok/ }));
    fireEvent.click(within(ozet).getByRole('button', { name: /beyan bekleyen/ }));
    const kalan = govdeSatirlari().map((r) => r.textContent || '');
    expect(kalan).toHaveLength(4);
    expect(kalan.some((t) => t.includes('atil-ui'))).toBe(false);
  });

  it('IU5 satır ayrıntısı: route, cluster, Dynatrace ayrıntısı', async () => {
    mockRapor.mockResolvedValue(rapor());
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    const satir = govdeSatirlari().find((r) => r.textContent?.includes('yarim-ui'))!;
    const dugme = within(satir).getByRole('button', {
      name: /yarim-ui-kart-prod\.apps\.fw\.sirket\.invalid/,
    });
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    const metin = document.body.textContent || '';
    expect(metin).toMatch(/orocpp1, orocpp2/);
    expect(metin).toMatch(/ölçülen cluster: 1\/2/);
    expect(metin).toMatch(/not: servis okunamadi: 403/);
    expect(metin).toMatch(/3 servis/);
  });

  it('IU6 Dynatrace okunamadı ve sorunlu cluster bantları; CSV ölçülemeyene sayı yazmaz', async () => {
    mockRapor.mockResolvedValue(
      rapor({
        dynatraceOkunamadi: true,
        sorunluCluster: [{ cluster: 'orocpp2', durum: 'login', sebep: 'login basarisiz' }],
      }),
    );
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(
      screen.getByText(/Dynatrace kullanım verisi \(BMW_Application_Usage\) okunamadı/),
    ).toBeTruthy();
    expect(screen.getByText(/orocpp2 \(login: login basarisiz\)/)).toBeTruthy();
    const rows = intranetCsvSatirlari(rapor().rows!, (v) => v);
    const i = (k: (typeof INTRANET_CSV_BASLIK)[number]) => INTRANET_CSV_BASLIK.indexOf(k);
    const yarim = rows.find((r) => r[i('uygulama')] === 'yarim-ui')!;
    expect([yarim[i('dynatrace_durumu')], yarim[i('dynatrace_istek')]]).toEqual(['ölçülemedi', '']);
    const aktif = rows.find((r) => r[i('uygulama')] === 'aktif-ui')!;
    expect([aktif[i('dynatrace_istek')], aktif[i('dynatrace_gun')]]).toEqual(['1234', '35']);
    expect(rows[0]).toHaveLength(INTRANET_CSV_BASLIK.length);
  });

  it('IU7 intranet sunucu kurulumu: sütun, kutu süzgeci, ayrıntı, bantlar, CSV', async () => {
    mockRapor.mockResolvedValue(rapor({ taranmayanSunucu: ['ORNGXAP50'] }));
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(satirMetni('aktif-ui')).toMatch(/tamamlandı 2\/2/);
    expect(satirMetni('yarim-ui')).toMatch(/kısmi 1\/2/);
    expect(satirMetni('yarim-ui')).toMatch(/eksik: ORNGXP51/);
    expect(satirMetni('olcumsuz-ui')).toMatch(/kurulu değil 0\/2/);
    expect(satirMetni('servissiz-ui')).toMatch(/ölçülemedi/);
    expect(satirMetni('servissiz-ui')).not.toMatch(/kurulu değil/);
    expect(
      screen.getByText(/Son intranet dizin taramasında satırı olmayan sunucular: ORNGXAP50/),
    ).toBeTruthy();
    const ozet = screen.getByTestId('intranet-ozet');
    const kutu = within(ozet).getByRole('button', { name: /kurulu değil/ });
    fireEvent.click(kutu);
    expect(govdeSatirlari().map((r) => r.textContent)).toEqual([
      expect.stringContaining('olcumsuz-ui'),
    ]);
    fireEvent.click(kutu);
    expect(govdeSatirlari()).toHaveLength(5);
    expect(kutu.getAttribute('aria-pressed')).toBe('false');
    fireEvent.change(screen.getByLabelText('Intranet sunucu kurulumuna göre süz'), {
      target: { value: 'kismi' },
    });
    expect(govdeSatirlari().map((r) => r.textContent)).toEqual([
      expect.stringContaining('yarim-ui'),
    ]);
    fireEvent.click(
      within(govdeSatirlari()[0]).getByRole('button', { name: /yarim-ui-kart-prod/ }),
    );
    const metin = document.body.textContent || '';
    expect(metin).toMatch(/ORNGXP51\s*Pendik\s*✓\s*✗\s*✗\s*uygulama dosyaları yok/);
    expect(metin).toMatch(/son dizin taramasında yok \(ölçülemedi\): ORNGXAP50/);
    expect(metin).toMatch(/namespace “-prod” eksiz/);
    const i = (k: (typeof INTRANET_CSV_BASLIK)[number]) => INTRANET_CSV_BASLIK.indexOf(k);
    const csv = intranetCsvSatirlari(rapor().rows!, (v) => v);
    const yarim = csv.find((r) => r[i('uygulama')] === 'yarim-ui')!;
    expect([
      yarim[i('intranet_kurulum')],
      yarim[i('kurulu_sunucu')],
      yarim[i('beklenen_sunucu')],
      yarim[i('eksik_sunucular')],
      yarim[i('taranmayan_sunucular')],
    ]).toEqual(['kısmi', '1', '2', 'ORNGXP51', 'ORNGXAP50']);
    const olcsuz = csv.find((r) => r[i('uygulama')] === 'servissiz-ui')!;
    expect([olcsuz[i('intranet_kurulum')], olcsuz[i('kurulu_sunucu')]]).toEqual(['ölçülemedi', '']);
  });

  it('IU8 intranet dizin taraması okunamadı bandı', async () => {
    mockRapor.mockResolvedValue(rapor({ dizinDurum: 'okunamadi' }));
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(
      screen.getByText(/Intranet dizin taraması \(Nginx_Intranet_Audit\) okunamadı/),
    ).toBeTruthy();
  });

  it('IU9 ARK dışı cluster bandı', async () => {
    mockRapor.mockResolvedValue(
      rapor({
        platformDisi: [
          { platform: 'wyden', uygulama: 2, clusters: ['oiocp3rdwyprod1'] },
          { platform: 'cluster-yok', uygulama: 1, clusters: [] },
        ],
      }),
    );
    const { unmount } = render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(
      screen.getByText(
        'ARK dışı cluster’lardaki intranet SPA’lar bu listeye girmez: wyden 2 (oiocp3rdwyprod1) · cluster-yok 1 (cluster yok)',
      ),
    ).toBeTruthy();
    unmount();
    mockRapor.mockResolvedValue(rapor());
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    expect(screen.queryByText(/ARK dışı cluster/)).toBeNull();
  });

  it('IU-EK ekip kaynağı: namespace yedeği "(namespace sahibi)" ile işaretli, uygulama sahibi işaretsiz', async () => {
    mockRapor.mockResolvedValue(
      rapor({
        rows: [
          R('aktif-ui', { ekip: ['APP-AGILE'], ekipKaynak: ['ARK997_AGILE'] }),
          R('atil-ui', { ekip: ['GT-Kart'], ekipKaynak: ['NAMESPACE'] }),
          R('eski-ui'),
          R('veri-ui', { ekip: [], ekipKaynak: [], ekipVeriYok: true }),
        ],
      }),
    );
    render(<IntranetSpaPage />);
    await screen.findByText('atil-ui');
    // Namespace tablosu okunamadı + uygulama sahibi yok: "bilinmiyor" değil "veri yok".
    expect(satirMetni('veri-ui')).toContain('veri yok');
    expect(satirMetni('veri-ui')).not.toContain('bilinmiyor');
    expect(satirMetni('eski-ui')).not.toContain('veri yok');
    expect(satirMetni('aktif-ui')).toContain('APP-AGILE');
    expect(satirMetni('aktif-ui')).not.toContain('namespace sahibi');
    expect(satirMetni('atil-ui')).toContain('GT-Kart (namespace sahibi)');
    expect(satirMetni('eski-ui')).toContain('GT-Kart');
    expect(satirMetni('eski-ui')).not.toContain('namespace sahibi');
  });

  it('IU10 rapor alınamadı bandı; ağ hatası; Yenile taze okur', async () => {
    mockRapor.mockResolvedValue({
      ok: false,
      message: 'Intranet SPA raporu geçici olarak alınamadı.',
    });
    const { unmount } = render(<IntranetSpaPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Intranet SPA raporu geçici olarak alınamadı.',
    );
    expect(mockRapor).toHaveBeenLastCalledWith(false);
    mockRapor.mockResolvedValue(rapor());
    fireEvent.click(screen.getByRole('button', { name: /Yenile/ }));
    await screen.findByText('atil-ui');
    expect(mockRapor).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole('alert')).toBeNull();
    unmount();
    mockRapor.mockRejectedValue(new Error('ag'));
    render(<IntranetSpaPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Rapor alınamadı (ağ hatası).');
  });
});

describe('Intranet SPA sekmeleri', () => {
  it('IK1 iki sekme, başlıklar birebir; varsayılan Envanter', async () => {
    mockRapor.mockResolvedValue(rapor());
    ac();
    expect(screen.getByRole('heading', { level: 1, name: 'Intranet SPA' })).toBeInTheDocument();
    const liste = screen.getByRole('tablist', { name: 'Intranet SPA görünümü' });
    expect(
      within(liste)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(SEKME_ADLARI);
    expect(sekme('Envanter')).toHaveAttribute('aria-selected', 'true');
    expect(sekme('Intranet SPA Offload Geçişleri')).toHaveAttribute('aria-selected', 'false');
    await screen.findByText('atil-ui');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Envanter');
    expect(mockRapor).toHaveBeenCalledTimes(1);
    expect(mockTakvim).not.toHaveBeenCalled();
    // Adres sessizce değiştirilmez: paylaşılan düz link düz kalır.
    expect(screen.getByTestId('konum').textContent).toBe('');
  });

  it('IK2 derin link: ?tab=gecisler takvimi açar, rapor okunmaz; ?tab=envanter Envanter', async () => {
    mockTakvim.mockResolvedValue(takvimYanit);
    const { unmount } = ac(`${SAYFA}?tab=gecisler`);
    expect(sekme('Intranet SPA Offload Geçişleri')).toHaveAttribute('aria-selected', 'true');
    expect(sekme('Envanter')).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Intranet SPA Offload Geçişleri');
    await waitFor(() => expect(mockTakvim).toHaveBeenCalledWith(false));
    expect(await screen.findByText(/Geçiş takvimi henüz yüklenmedi/)).toBeInTheDocument();
    expect(mockRapor).not.toHaveBeenCalled();
    unmount();

    mockRapor.mockResolvedValue(rapor());
    ac(`${SAYFA}?tab=envanter`);
    expect(sekme('Envanter')).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('atil-ui');
    expect(mockTakvim).toHaveBeenCalledTimes(1);
  });

  it('IK3 bilinmeyen / boş değer varsayılana düşer; ?sekme= de okunur', async () => {
    mockRapor.mockResolvedValue(rapor());
    for (const adres of [`${SAYFA}?tab=xyz`, `${SAYFA}?tab=`, `${SAYFA}?tab=GECISLER`]) {
      const { unmount } = ac(adres);
      expect(sekme('Envanter')).toHaveAttribute('aria-selected', 'true');
      await screen.findByText('atil-ui');
      unmount();
    }
    expect(mockTakvim).not.toHaveBeenCalled();
    mockTakvim.mockResolvedValue(takvimYanit);
    for (const adres of [
      `${SAYFA}?sekme=gecisler`,
      `${SAYFA}?tab=xyz&sekme=gecisler`,
      `${SAYFA}?tab=&sekme=gecisler`,
    ]) {
      mockTakvim.mockClear();
      const { unmount } = ac(adres);
      expect(sekme('Intranet SPA Offload Geçişleri')).toHaveAttribute('aria-selected', 'true');
      await waitFor(() => expect(mockTakvim).toHaveBeenCalled());
      unmount();
    }
    // İkisi de geçerliyse yazılan ad (tab) kazanır.
    ac(`${SAYFA}?tab=envanter&sekme=gecisler`);
    expect(sekme('Envanter')).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('atil-ui');
  });

  it('IK4 sekmeye tıklamak adresi yazar, öteki parametreler korunur; yalnız açık sekme çizilir', async () => {
    mockRapor.mockResolvedValue(rapor());
    mockTakvim.mockResolvedValue(takvimYanit);
    ac(`${SAYFA}?env=PROD&sekme=envanter`);
    await screen.findByText('atil-ui');
    fireEvent.click(sekme('Intranet SPA Offload Geçişleri'));
    expect(screen.getByTestId('konum').textContent).toBe('?env=PROD&tab=gecisler');
    expect(sekme('Intranet SPA Offload Geçişleri')).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('atil-ui')).toBeNull();
    expect(screen.queryByTestId('intranet-ozet')).toBeNull();
    expect(await screen.findByText(/Geçiş takvimi henüz yüklenmedi/)).toBeInTheDocument();
    fireEvent.click(sekme('Envanter'));
    expect(screen.getByTestId('konum').textContent).toBe('?env=PROD&tab=envanter');
    await screen.findByText('atil-ui');
    expect(screen.queryByText(/Geçiş takvimi henüz yüklenmedi/)).toBeNull();
  });

  it('IK4b sekme gezintisi geçmişi doldurmaz: geri, önceki sayfaya döner', async () => {
    mockRapor.mockResolvedValue(rapor());
    mockTakvim.mockResolvedValue(takvimYanit);
    function GeriVeYol() {
      const nav = useNavigate();
      const { pathname, search } = useLocation();
      return (
        <>
          <output data-testid="yol">{pathname + search}</output>
          <button type="button" onClick={() => nav(-1)}>
            geri
          </button>
        </>
      );
    }
    render(
      <>
        <IntranetSpaPage />
        <GeriVeYol />
      </>,
      { initialEntries: ['/onceki', SAYFA] },
    );
    await screen.findByText('atil-ui');
    fireEvent.click(sekme('Intranet SPA Offload Geçişleri'));
    fireEvent.click(sekme('Envanter'));
    expect(screen.getByTestId('yol').textContent).toBe(`${SAYFA}?tab=envanter`);
    fireEvent.click(screen.getByRole('button', { name: 'geri' }));
    await waitFor(() => expect(screen.getByTestId('yol').textContent).toBe('/onceki'));
  });

  it('IK5 paket kurulumu Envanter listesinin altında; Geçişler sekmesinde yok', async () => {
    mockRapor.mockResolvedValue(rapor());
    const { unmount } = ac();
    await screen.findByText('atil-ui');
    const paket = screen.getByRole('region', { name: 'Paket kurulumu (sahte)' });
    expect(
      screen.getByRole('table').compareDocumentPosition(paket) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    unmount();
    mockTakvim.mockResolvedValue(takvimYanit);
    ac(`${SAYFA}?tab=gecisler`);
    await screen.findByText(/Geçiş takvimi henüz yüklenmedi/);
    expect(screen.queryByRole('region', { name: 'Paket kurulumu (sahte)' })).toBeNull();
  });
});
