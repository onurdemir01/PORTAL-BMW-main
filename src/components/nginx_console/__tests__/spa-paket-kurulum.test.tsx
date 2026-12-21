// src/components/nginx_console/__tests__/spa-paket-kurulum.test.tsx — SPA Uygulamaları › Nginx filoları › Intranet >
// paket kurulumu (2026-11-23; 2026-12-04 Nginx ARK SPA › Intranet SPA'dan taşındı, eski IntranetPaketKurulum.test.tsx).
//
// Kullanici: PROD intranet Nginx'e gelmeyen paketleri gecisleri beklemeden Artifactory'den cekmek.
//   PK1 Admin olmayan kullanici bolumu gormez (uc da cagrilmaz)
//   PK2 kurulabilir olmayan satirin kutusu pasif; engel uyarisi metniyle gorunur
//   PK3 en cok 50 secim (2026-11-23, 10'dan yukseltildi): 50. secimden sonra secilmemis kutular pasif
//   PK4 planla -> paketKur apply:false; is izlenir (5 sn'de bir), bitince sonuc haplari
//   PK2b ayni kodlu iki uyari ikisi de cizilir (anahtar kod+indeks, React anahtar uyarisi yok)
//   PK5 Uygula: 'PROD' yazilmadan / 'prod' ile pasif, 'PROD' ile aktif; apply:true + onayMetni + plan
//   PK5b onay listesi yalniz PLAN_OK sunucusu olan kalemler; digeri gonderilmez
//   PK6 FAIL satirinda adim + mesaj (config adimi dahil); sonuc kalemi 'ocp' / 'cluster' tasimaz ve
//       ekranda OCP hatasi satiri yok (bastionsuz, 2026-11-23 karar "A")
//   PK2c 'bayat' (3 saat) ve 'config-adresi-yok' engel olarak cizilir, kutu pasif
//   PK8 ozet okunamadi: "aday yok" yazilmaz, okunamadi uyarisi gorunur (olculemedi != yok)
//   PK8b aday olup olmadigi olculemeyen uygulamalar sebebiyle listelenir; networkDomain okunamadiysa ayrica
//        soylenir; aday yoksa "gelmeyen yok" yalniz olculenler icin denir
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ContextType, ReactElement } from 'react';
import { render } from '@/test/test-utils';
import { zamanlayiciKuruluncaIlerlet } from '@/test/zamanlayici';
import { AuthContext } from '@/contexts/AuthContext';
import SpaPaketKurulum, {
  EsitleDugmesi,
  PAKET_EN_COK,
  PAKET_YOKLAMA_MS
} from '@/components/nginx_console/SpaPaketKurulum';
import {
  esitleFilolari,
  onSecim,
  sunucuGecisi
} from '@/components/nginx_console/spaPaketKurulumSaf';
import type {
  PaketAday,
  PaketFiloSunucu,
  PaketIsYanit,
  PaketSonuc,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';

const api = vi.hoisted(() => ({ adaylar: vi.fn(), kur: vi.fn(), is: vi.fn() }));
vi.mock('@/api/nginxConsoleApi', () => ({
  nginxConsoleApi: { paketAdaylari: api.adaylar, paketKur: api.kur, paketIs: api.is }
}));

const A = (application: string, o: Partial<PaketAday> = {}): PaketAday => ({
  namespace: 'kart-prod',
  application,
  env: 'PROD',
  surum: '0.0.32-391-prod',
  imaj: `registry.invalid/kart-prod/${application}:0.0.32-391-prod`,
  cluster: 'orocpp1',
  clusters: ['orocpp1'],
  alinma: new Date().toISOString(),
  hedefler: ['NGINXP01', 'NGINXP02'],
  taranmayan: [],
  uyarilar: [],
  kurulabilir: true,
  sonDeneme: null,
  ...o
});

const yanit = (adaylar: PaketAday[]) => ({
  ok: true,
  hesaplandi: new Date().toISOString(),
  ozetTarihi: new Date().toISOString(),
  kaynakOkunamadi: null,
  ozet: { toplam: adaylar.length, kurulabilir: adaylar.filter((a) => a.kurulabilir).length },
  adaylar
});

const SONUC_PLAN: PaketSonuc = {
  mode: 'plan',
  overall: 'partial',
  items: [
    {
      id: 'kart-prod/kart-app-v0',
      namespace: 'kart-prod',
      application: 'kart-app-v0',
      version: '0.0.32-391-prod',
      hosts: [
        { host: 'NGINXP01', status: 'PLAN_OK', step: 'check', message: 'hazir' },
        { host: 'NGINXP02', status: 'FAIL', step: 'check', message: 'paket bulunamadi (404)' }
      ]
    }
  ]
};

const KALEM = {
  id: 'kart-prod/kart-app-v0',
  namespace: 'kart-prod',
  application: 'kart-app-v0',
  version: '0.0.32-391-prod',
  cluster: 'orocpp1',
  hosts: ['NGINXP01', 'NGINXP02']
};

function cizAdmin(ui: ReactElement, role = 'Admin') {
  const deger = { user: { username: 'deniz', role } } as unknown as ContextType<typeof AuthContext>;
  return render(<AuthContext.Provider value={deger}>{ui}</AuthContext.Provider>);
}

// getByRole({ name }) her cagrida tum agacin erisilebilir adini yeniden hesaplar: 52 satirlik PK3'te karesel,
// tam suit yuku altinda 5 sn'yi asiyordu (kapi K8, 2026-11-24). Ayni oge aria-label'indan dogrudan bulunur;
// rolu (checkbox) ayrica dogrulanir, yani sorgu gevsemez.
const kutu = (app: string) => {
  const k = screen.getByLabelText(new RegExp(`^${app} `));
  expect(k).toHaveAttribute('type', 'checkbox');
  return k;
};

async function planlaVeBitir(isYanitlari: PaketIsYanit[]) {
  api.adaylar.mockResolvedValue(yanit([A('kart-app-v0')]));
  api.kur.mockResolvedValue({ ok: true, serverId: 1, jobId: 777, mod: 'plan', items: [KALEM] });
  for (const r of isYanitlari) {
    api.is.mockResolvedValueOnce(r);
  }
  cizAdmin(<SpaPaketKurulum />);
  fireEvent.click(await screen.findByRole('checkbox', { name: /^kart-app-v0 / }));
  fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
}

beforeEach(() => {
  api.adaylar.mockReset();
  api.kur.mockReset();
  api.is.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('SpaPaketKurulum', () => {
  it('PK1 Admin olmayan bolumu gormez', () => {
    api.adaylar.mockResolvedValue(yanit([A('kart-app-v0')]));
    cizAdmin(<SpaPaketKurulum />, 'User');
    expect(screen.queryByText(/paket kurulumu/)).toBeNull();
    expect(api.adaylar).not.toHaveBeenCalled();
  });

  it('PK1b saglayicisiz render da bolumu cizmez (sayfa testleri kirilmaz)', () => {
    render(<SpaPaketKurulum />);
    expect(screen.queryByText(/paket kurulumu/)).toBeNull();
  });

  it('PK2 kurulabilir olmayan satirin kutusu pasif ve engel metni gorunur', async () => {
    api.adaylar.mockResolvedValue(
      yanit([
        A('kart-app-v0'),
        A('kart-ui-v0', {
          kurulabilir: false,
          surum: null,
          uyarilar: [
            { kod: 'surum-farkli', metin: 'PROD cluster’larında farklı sürümler', engel: true },
            { kod: 'bayat', metin: 'okuma 7 saat önce', engel: false }
          ]
        })
      ])
    );
    cizAdmin(<SpaPaketKurulum />);
    await screen.findByText('kart-ui-v0');
    expect(kutu('kart-app-v0')).not.toBeDisabled();
    expect(kutu('kart-ui-v0')).toBeDisabled();
    expect(screen.getByText('PROD cluster’larında farklı sürümler')).toBeInTheDocument();
    expect(screen.getByText('okuma 7 saat önce')).toBeInTheDocument();
    expect(screen.getByText(/kurulabilir/)).toHaveTextContent('Toplam 2 · kurulabilir 1');
  });

  it("PK3 50'den fazla secilemez", async () => {
    expect(PAKET_EN_COK).toBe(50);
    const adlar = Array.from({ length: 52 }, (_, i) => `app-${String(i).padStart(2, '0')}-v0`);
    api.adaylar.mockResolvedValue(yanit(adlar.map((n) => A(n))));
    cizAdmin(<SpaPaketKurulum />);
    await screen.findByText(adlar[0]);
    // Kutular tiklamadan once bir kez bulunur (satirlar anahtarli, tiklama ayni DOM ogesini yeniden cizer).
    const kutular = adlar.map(kutu);
    kutular.slice(0, 50).forEach((k) => fireEvent.click(k));
    expect(screen.getByText(/50 seçili/)).toBeInTheDocument();
    expect(kutu(adlar[50])).toBeDisabled();
    expect(kutu(adlar[51])).toBeDisabled();
    expect(kutu(adlar[0])).not.toBeDisabled();
    fireEvent.click(kutu(adlar[0]));
    expect(kutu(adlar[50])).not.toBeDisabled();
  });

  it('PK4 planla -> apply:false, is 5 sn arayla izlenir, bitince sonuc haplari', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await planlaVeBitir([
      { ok: true, status: 'running', finished: false },
      { ok: true, status: 'successful', finished: true, sonuc: SONUC_PLAN }
    ]);
    await waitFor(() =>
      expect(api.kur).toHaveBeenCalledWith({
        secim: [{ namespace: 'kart-prod', application: 'kart-app-v0' }],
        apply: false
      })
    );
    expect(await screen.findByText(/İş #777 \(plan\): running/)).toBeInTheDocument();
    expect(api.is).toHaveBeenCalledWith(1, 777);
    expect(screen.queryByRole('button', { name: 'Uygula' })).toBeNull();
    await zamanlayiciKuruluncaIlerlet(PAKET_YOKLAMA_MS);
    const tablo = await screen.findByRole('table', { name: 'Kurulum sonucu' });
    expect(api.is).toHaveBeenCalledTimes(2);
    expect(within(tablo).getByText('PLAN_OK')).toBeInTheDocument();
    expect(within(tablo).getByText('FAIL')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Uygula' })).toBeInTheDocument();
  });

  it("PK5 Uygula: PROD yazilmadan ve 'prod' ile pasif, 'PROD' ile apply:true + ayni secim", async () => {
    await planlaVeBitir([{ ok: true, status: 'successful', finished: true, sonuc: SONUC_PLAN }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Uygula' }));
    const liste = screen.getByRole('list', { name: 'Kurulacaklar' });
    expect(liste).toHaveTextContent('kart-app-v0');
    expect(liste).toHaveTextContent('0.0.32-391-prod');
    expect(liste).toHaveTextContent('NGINXP01');
    expect(liste).not.toHaveTextContent('NGINXP02');
    const onay = screen.getByRole('button', { name: 'Onayla ve kur' });
    expect(onay).toBeDisabled();
    const giris = screen.getByLabelText('Onay metni');
    fireEvent.change(giris, { target: { value: 'prod' } });
    expect(onay).toBeDisabled();
    fireEvent.change(giris, { target: { value: 'PROD' } });
    expect(onay).not.toBeDisabled();

    api.kur.mockResolvedValueOnce({
      ok: true,
      serverId: 1,
      jobId: 778,
      mod: 'apply',
      items: [KALEM]
    });
    api.is.mockResolvedValueOnce({
      ok: true,
      status: 'successful',
      finished: true,
      sonuc: {
        ...SONUC_PLAN,
        mode: 'apply',
        items: [
          {
            ...SONUC_PLAN.items[0],
            hosts: [{ host: 'NGINXP01', status: 'OK', step: 'cleanup', message: 'kuruldu' }]
          }
        ]
      }
    });
    fireEvent.click(onay);
    await waitFor(() => expect(api.kur).toHaveBeenCalledTimes(2));
    expect(api.kur).toHaveBeenLastCalledWith({
      secim: [{ namespace: 'kart-prod', application: 'kart-app-v0' }],
      apply: true,
      onayMetni: 'PROD',
      plan: { serverId: 1, jobId: 777 }
    });
    expect(await screen.findByText(/sonraki Nginx Hub dökümünde/)).toBeInTheDocument();
    expect(api.is).toHaveBeenLastCalledWith(1, 778);
  });

  it('PK5b onay listesi sunucunun kuracagi kalemler: PLAN_OK sunucusu olmayan kalem gonderilmez', async () => {
    const ikinci = { ...KALEM, id: 'kart-prod/kart-ui-v0', application: 'kart-ui-v0' };
    api.adaylar.mockResolvedValue(yanit([A('kart-app-v0'), A('kart-ui-v0')]));
    api.kur.mockResolvedValue({
      ok: true,
      serverId: 1,
      jobId: 777,
      mod: 'plan',
      items: [KALEM, ikinci]
    });
    api.is.mockResolvedValueOnce({
      ok: true,
      status: 'successful',
      finished: true,
      sonuc: {
        ...SONUC_PLAN,
        items: [
          SONUC_PLAN.items[0],
          {
            ...SONUC_PLAN.items[0],
            id: ikinci.id,
            application: ikinci.application,
            hosts: [{ host: 'NGINXP01', status: 'SKIP', step: 'check', message: 'zaten kurulu' }]
          }
        ]
      }
    });
    cizAdmin(<SpaPaketKurulum />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /^kart-app-v0 / }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^kart-ui-v0 / }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Uygula' }));
    const liste = screen.getByRole('list', { name: 'Kurulacaklar' });
    expect(within(liste).getAllByRole('listitem')).toHaveLength(1);
    expect(liste).toHaveTextContent('kart-app-v0');
    expect(liste).not.toHaveTextContent('kart-ui-v0');
    expect(screen.getByLabelText('Kurulmayacaklar')).toHaveTextContent('kart-ui-v0');
    expect(screen.getByText(/Yalnız planda PLAN_OK olan sunucular kurulur/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Onay metni'), { target: { value: 'PROD' } });
    api.kur.mockResolvedValueOnce({ ok: true, serverId: 1, jobId: 778, mod: 'apply', items: [] });
    api.is.mockResolvedValue({ ok: true, status: 'running', finished: false });
    fireEvent.click(screen.getByRole('button', { name: 'Onayla ve kur' }));
    await waitFor(() => expect(api.kur).toHaveBeenCalledTimes(2));
    expect(api.kur).toHaveBeenLastCalledWith({
      secim: [{ namespace: 'kart-prod', application: 'kart-app-v0' }],
      apply: true,
      onayMetni: 'PROD',
      plan: { serverId: 1, jobId: 777 }
    });
  });

  it('PK2b ayni kodlu iki uyari ikisi de cizilir (anahtar kod+indeks)', async () => {
    const hata = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.adaylar.mockResolvedValue(
      yanit([
        A('kart-ui-v0', {
          kurulabilir: false,
          uyarilar: [
            { kod: 'etiketsiz', metin: 'c1: digest', engel: true },
            { kod: 'etiketsiz', metin: 'c2: digest', engel: true }
          ]
        })
      ])
    );
    cizAdmin(<SpaPaketKurulum />);
    expect(await screen.findByText('c1: digest')).toBeInTheDocument();
    expect(screen.getByText('c2: digest')).toBeInTheDocument();
    const anahtarUyarisi = hata.mock.calls.some((c) => /same key/.test(String(c[0])));
    hata.mockRestore();
    expect(anahtarUyarisi).toBe(false);
  });

  it('PK6 FAIL satirinda adim + mesaj; config adimi; OCP hatasi satiri yok', async () => {
    const sonuc: PaketSonuc = {
      mode: 'plan',
      overall: 'failed',
      items: [
        SONUC_PLAN.items[0],
        {
          ...SONUC_PLAN.items[0],
          id: 'kart-prod/kart-ui-v0',
          application: 'kart-ui-v0',
          hosts: [
            {
              host: 'NGINXP03',
              status: 'FAIL',
              step: 'config',
              message: "application.json /config'ten alinamadi (1. adres: HTML dondu (JSON degil))"
            }
          ]
        }
      ]
    };
    await planlaVeBitir([{ ok: true, status: 'successful', finished: true, sonuc }]);
    const tablo = await screen.findByRole('table', { name: 'Kurulum sonucu' });
    const satir = within(tablo).getByText('NGINXP02').closest('tr') as HTMLElement;
    expect(within(satir).getByText('FAIL')).toBeInTheDocument();
    expect(within(satir).getByText('check')).toBeInTheDocument();
    expect(within(satir).getByText('paket bulunamadi (404)')).toBeInTheDocument();
    const cfgSatir = within(tablo).getByText('NGINXP03').closest('tr') as HTMLElement;
    expect(within(cfgSatir).getByText('config')).toBeInTheDocument();
    expect(within(cfgSatir).getByText(/1\. adres: HTML dondu/)).toBeInTheDocument();
    expect(within(tablo).queryByText(/OCP:/)).toBeNull();
    expect(within(tablo).queryByText(/orocpp1/)).toBeNull();
  });

  it('PK2c bayat ve config-adresi-yok engel olarak cizilir, kutu pasif', async () => {
    api.adaylar.mockResolvedValue(
      yanit([
        A('kart-bayat-v0', {
          kurulabilir: false,
          uyarilar: [{ kod: 'bayat', metin: 'Son PROD okuması 3 saatten eski', engel: true }]
        }),
        A('kart-rotasiz-v0', {
          kurulabilir: false,
          uyarilar: [{ kod: 'config-adresi-yok', metin: 'route adresi yok', engel: true }]
        })
      ])
    );
    cizAdmin(<SpaPaketKurulum />);
    await screen.findByText('kart-bayat-v0');
    expect(kutu('kart-bayat-v0')).toBeDisabled();
    expect(kutu('kart-rotasiz-v0')).toBeDisabled();
    expect(screen.getByText('Son PROD okuması 3 saatten eski')).toHaveAttribute('title', 'bayat');
    expect(screen.getByText('route adresi yok')).toHaveAttribute('title', 'config-adresi-yok');
  });

  it('PK7 sunucunun hata mesaji gosterilir', async () => {
    api.adaylar.mockResolvedValue(yanit([A('kart-app-v0')]));
    api.kur.mockResolvedValue({ ok: false, error: 'Secim artik kurulabilir degil: kart-app-v0' });
    cizAdmin(<SpaPaketKurulum />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /^kart-app-v0 / }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Secim artik kurulabilir degil: kart-app-v0'
    );
  });

  it('PK8 ozet okunamadi: aday yok denmez, okunamadi uyarisi gorunur', async () => {
    api.adaylar.mockResolvedValue({ ...yanit([]), kaynakOkunamadi: 'SPA keşif tablosu yok.' });
    cizAdmin(<SpaPaketKurulum />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Adaylar ölçülemedi: SPA keşif tablosu yok.'
    );
    expect(screen.queryByText(/Nginx’e gelmeyen intranet SPA yok/)).toBeNull();
  });

  it('PK8b olculemeyen uygulamalar ve networkDomain okunamadi ayrica soylenir', async () => {
    api.adaylar.mockResolvedValue({
      ...yanit([]),
      olculemeyen: [
        { namespace: 'karma-prod', application: 'karma-ui', sebep: 'ag-sinifi-olculemedi' },
        { namespace: 'ic-prod', application: 'ic-ui', sebep: 'intranet-filosu-olculemedi' }
      ],
      ndOkunamadi: 'nd tablosu yok'
    });
    cizAdmin(<SpaPaketKurulum />);
    const liste = await screen.findByTestId('paket-olculemeyen');
    expect(liste).toHaveTextContent('2 PROD SPA için aday olup olmadığı ölçülemedi');
    expect(liste).toHaveTextContent('karma-prod/karma-ui · ağ sınıfı ölçülemedi');
    expect(liste).toHaveTextContent('ic-prod/ic-ui · intranet Nginx sunucularında ölçülemedi');
    expect(screen.getByTestId('paket-nd-okunamadi')).toHaveTextContent('nd tablosu yok');
    // Kesin "yok" denmez; yalniz olculenler icin.
    expect(screen.queryByText('PROD’da Nginx’e gelmeyen intranet SPA yok.')).toBeNull();
    expect(
      screen.getByText('Ölçülen uygulamalar arasında PROD’da Nginx’e gelmeyen intranet SPA yok.')
    ).toBeTruthy();
  });
});

// ── Eşitleme (2026-12-04, Q1 / I29 / I58) ─────────────────────────────────────────────────────────────
//   PK9  esitle adayı ayrı bölümde: mevcut → OpenShift sürümü, filo kutuları, sunucu başına geçiş; planla secimi
//        tur 'esitle' + filolarla gider (kur seçimi alan eklenmeden); internet filosu seçilince izinli liste notu
//   PK10 Eşitle düğmesi yalnız Admin'e ve yalnız sürümü farklı satırda; tıklanınca pencere uygulama ve kapsam
//        filosu ön-seçili açılır; planla yalnız o filoyla gider
//   PK11 uygula: planın seçim kaydı (tur, filolar) aynen gider; onay listesinde eşitle işareti
//   PK12 saf: esitleFilolari (yalnız ağ sınıfının filoları) / onSecim / sunucuGecisi

const SUNUCU = (host: string, durum: PaketFiloSunucu['durum'], surum: string | null = null) => ({
  host,
  durum,
  surum
});
const E = (application: string, o: Partial<PaketAday> = {}): PaketAday =>
  A(application, {
    tur: 'esitle',
    surum: '1.2.0',
    hedefler: ['NGINXP01', 'GLOMOP01'],
    filolar: [
      {
        id: 'intranet',
        beklenen: true,
        sunucular: [SUNUCU('NGINXP01', 'kurulu', '1.0.0'), SUNUCU('NGINXP02', 'kurulu', '1.2.0')],
        hedefler: ['NGINXP01'],
        esit: ['NGINXP02'],
        taranmayan: [],
        uyarilar: [],
        kurulabilir: true
      },
      {
        id: 'glomo',
        beklenen: false,
        // Internet filosu: kurulu sunucu eşitlenir; uygulaması olmayan ve servis vhost'undan sunulan eşitlenmez.
        sunucular: [
          SUNUCU('GLOMOP01', 'kurulu', '1.0.0'),
          SUNUCU('GLOMOP02', 'yok'),
          SUNUCU('GLOMOP03', 'servis-vhostu', '0.9.0')
        ],
        hedefler: ['GLOMOP01'],
        esit: [],
        taranmayan: [],
        uyarilar: [],
        kurulabilir: true
      }
    ],
    ...o
  });

const ozetSatiri = (o: Record<string, unknown> = {}) =>
  ({
    ortam: 'prod',
    namespace: 'kart-prod',
    uygulama: 'kart-app-v0',
    deploy: {
      bulunduguFilolar: ['intranet', 'glomo'],
      filolar: { intranet: { yok: 0 }, glomo: { yok: 1 } }
    },
    surum: {
      filolar: {
        intranet: {
          varyantlar: [
            { version: '1.0.0', sayi: 1 },
            { version: '1.2.0', sayi: 1 }
          ]
        },
        glomo: { varyantlar: [{ version: '1.0.0', sayi: 1 }] }
      }
    },
    ocpSurum: { durum: 'farkli' },
    ...o
  }) as unknown as SpaOzetSatir;

describe('SpaPaketKurulum eşitleme', () => {
  it('PK9 esitle bolumu: mevcut -> hedef, filo kutulari; planla tur + filolarla; internet notu', async () => {
    api.adaylar.mockResolvedValue(yanit([A('kart-ui-v0'), E('kart-app-v0')]));
    api.kur.mockResolvedValue({ ok: true, serverId: 1, jobId: 801, mod: 'plan', items: [] });
    api.is.mockResolvedValue({ ok: true, status: 'running', finished: false });
    cizAdmin(<SpaPaketKurulum />);
    const tablo = await screen.findByRole('table', { name: 'Eşitleme adayları' });
    expect(within(tablo).getByTestId('esitle-gecis')).toHaveTextContent('1.0.0, 1.2.0 → 1.2.0');
    expect(within(tablo).getByText('NGINXP01: 1.0.0 → 1.2.0')).toBeInTheDocument();
    expect(within(tablo).getByText('NGINXP02: 1.2.0 (aynı)')).toBeInTheDocument();
    expect(within(tablo).getByText('GLOMOP01: 1.0.0 → 1.2.0')).toBeInTheDocument();
    expect(within(tablo).getByText('GLOMOP02: yok (eşitleme kurmaz)')).toBeInTheDocument();
    expect(
      within(tablo).getByText("GLOMOP03: 0.9.0 (servis vhost'unda, eşitlenmez)")
    ).toBeInTheDocument();
    // Filo adı Özet'le aynı (I57): "Non-Glomo" yazılmaz.
    expect(tablo.textContent).not.toMatch(/Non-Glomo/);
    expect(within(tablo).getByText('(beklenen filo)')).toBeInTheDocument();
    // Satir secimi tum eşitlenebilir filolari secer: Glomo (internet) secili -> izinli liste notu.
    fireEvent.click(screen.getByLabelText('kart-app-v0 (kart-prod) eşitle seç'));
    expect(screen.getByLabelText('kart-app-v0 Intranet filosu')).toBeChecked();
    expect(screen.getByLabelText('kart-app-v0 Glomo filosu')).toBeChecked();
    const not = screen.getByTestId('paket-internet-notu');
    expect(not).toHaveTextContent('izinli sunucu listesi');
    expect(not).toHaveTextContent('Glomo dışı');
    expect(not).toHaveTextContent("servis vhost'undaki tanıma");
    expect(not.textContent).not.toMatch(/spi_allowed_hosts|Non-Glomo/);
    expect(screen.getByTestId('esitle-hedef-sayisi')).toHaveTextContent('2 sunucu eşitlenecek');
    // Glomo birakilir: not kalkar; kur adayi da secilir (alan eklenmeden gider).
    fireEvent.click(screen.getByLabelText('kart-app-v0 Glomo filosu'));
    expect(screen.queryByTestId('paket-internet-notu')).toBeNull();
    fireEvent.click(kutu('kart-ui-v0'));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
    await waitFor(() =>
      expect(api.kur).toHaveBeenCalledWith({
        secim: [
          { namespace: 'kart-prod', application: 'kart-ui-v0' },
          {
            namespace: 'kart-prod',
            application: 'kart-app-v0',
            tur: 'esitle',
            filolar: ['intranet']
          }
        ],
        apply: false
      })
    );
  });

  it('PK9b kurulabilir olmayan esitle adayi ve filo kutusu pasif; engel metni gorunur', async () => {
    const e = E('kart-app-v0', {
      kurulabilir: false,
      uyarilar: [{ kod: 'bayat', metin: 'Son PROD okuması 3 saatten eski', engel: true }]
    });
    api.adaylar.mockResolvedValue(
      yanit([
        {
          ...e,
          filolar: (e.filolar ?? []).map((f) => ({ ...f, kurulabilir: false, hedefler: [] }))
        }
      ])
    );
    cizAdmin(<SpaPaketKurulum />);
    expect(await screen.findByText('Son PROD okuması 3 saatten eski')).toBeInTheDocument();
    expect(screen.getByLabelText('kart-app-v0 (kart-prod) eşitle seç')).toBeDisabled();
    expect(screen.getByLabelText('kart-app-v0 Intranet filosu')).toBeDisabled();
  });

  it('PK10 Esitle dugmesi yalniz Admin ve farkli satirda; pencere uygulama + kapsam filosu on-secili', async () => {
    const satir = ozetSatiri();
    const { unmount } = cizAdmin(<EsitleDugmesi satir={satir} />, 'User');
    expect(screen.queryByTestId('esitle-dugmesi')).toBeNull();
    unmount();
    render(<EsitleDugmesi satir={satir} />);
    expect(screen.queryByTestId('esitle-dugmesi')).toBeNull();
    // Admin ama surumler ayni ve OpenShift esit: dugme yok.
    const esit = ozetSatiri({
      deploy: { bulunduguFilolar: ['intranet'], filolar: { intranet: { yok: 0 } } },
      surum: { filolar: { intranet: { varyantlar: [{ version: '1.2.0', sayi: 2 }] } } },
      ocpSurum: { durum: 'esit' }
    });
    const ikinci = cizAdmin(<EsitleDugmesi satir={esit} />);
    expect(screen.queryByTestId('esitle-dugmesi')).toBeNull();
    ikinci.unmount();

    api.adaylar.mockResolvedValue(yanit([A('kart-ui-v0'), E('kart-app-v0')]));
    api.kur.mockResolvedValue({ ok: true, serverId: 1, jobId: 802, mod: 'plan', items: [] });
    api.is.mockResolvedValue({ ok: true, status: 'running', finished: false });
    cizAdmin(<EsitleDugmesi satir={satir} kapsam={['intranet']} />);
    fireEvent.click(screen.getByTestId('esitle-dugmesi'));
    const pencere = await screen.findByRole('dialog', { name: /Eşitle · kart-app-v0/ });
    // Hedefli pencere yalniz hedef uygulamayi gosterir; kapsam (intranet) on-secili, Glomo secili degil.
    await waitFor(() =>
      expect(within(pencere).getByLabelText('kart-app-v0 Intranet filosu')).toBeChecked()
    );
    expect(within(pencere).getByLabelText('kart-app-v0 Glomo filosu')).not.toBeChecked();
    expect(within(pencere).queryByText('kart-ui-v0')).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Seçilenleri planla' }));
    await waitFor(() =>
      expect(api.kur).toHaveBeenCalledWith({
        secim: [
          {
            namespace: 'kart-prod',
            application: 'kart-app-v0',
            tur: 'esitle',
            filolar: ['intranet']
          }
        ],
        apply: false
      })
    );
  });

  it('PK10b hedefli pencerede aday yoksa nedeni soylenir (sessiz bos liste yok)', async () => {
    api.adaylar.mockResolvedValue({
      ...yanit([A('kart-ui-v0')]),
      esitleOlculemeyen: [
        { namespace: 'kart-prod', application: 'kart-app-v0', sebep: 'ocp-surumu-olculemedi' },
        {
          namespace: 'kart-prod',
          application: 'kart-app-v0',
          sebep: 'nginx-surumu-olculemedi',
          filo: 'nonglomo',
          hosts: ['NONGLP01', 'NONGLP02']
        }
      ]
    });
    cizAdmin(<EsitleDugmesi satir={ozetSatiri()} />);
    fireEvent.click(screen.getByTestId('esitle-dugmesi'));
    expect(await screen.findByTestId('paket-hedef-yok')).toBeInTheDocument();
    const olcum = screen.getByTestId('paket-esitle-olculemeyen');
    expect(olcum).toHaveTextContent('kart-prod/kart-app-v0 · OpenShift sürümü ölçülemedi');
    // Ölçülemeyen filo ve sunucuları ayrı satırda; aynı uygulama bir kez sayılır.
    expect(olcum).toHaveTextContent(
      'kart-prod/kart-app-v0 · Nginx sürümü ölçülemedi · Glomo dışı: NONGLP01, NONGLP02'
    );
    expect(olcum).toHaveTextContent('1 PROD SPA için eşitleme gerekip gerekmediği ölçülemedi');
  });

  it('PK11 uygula: planin secim kaydi (tur, filolar) aynen gider; onayda esitle isareti', async () => {
    const kalem = { ...KALEM, op: 'upgrade' as const, version: '1.2.0', hosts: ['NGINXP01'] };
    api.adaylar.mockResolvedValue(yanit([E('kart-app-v0')]));
    api.kur.mockResolvedValue({ ok: true, serverId: 1, jobId: 803, mod: 'plan', items: [kalem] });
    api.is.mockResolvedValueOnce({
      ok: true,
      status: 'successful',
      finished: true,
      sonuc: {
        mode: 'plan',
        overall: 'ok',
        items: [
          {
            id: kalem.id,
            namespace: kalem.namespace,
            application: kalem.application,
            op: 'upgrade',
            version: '1.2.0',
            hosts: [
              { host: 'NGINXP01', status: 'PLAN_OK', step: 'check', message: 'esitlenebilir' }
            ]
          }
        ]
      }
    });
    cizAdmin(<SpaPaketKurulum />);
    fireEvent.click(await screen.findByLabelText('kart-app-v0 Intranet filosu'));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Uygula' }));
    expect(screen.getByTestId('onay-esitle')).toHaveTextContent('eşitle');
    expect(screen.getByText(/önceki sürüme döner/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Onay metni'), { target: { value: 'PROD' } });
    api.kur.mockResolvedValueOnce({ ok: true, serverId: 1, jobId: 804, mod: 'apply', items: [] });
    api.is.mockResolvedValue({ ok: true, status: 'running', finished: false });
    fireEvent.click(screen.getByRole('button', { name: 'Onayla ve kur' }));
    await waitFor(() => expect(api.kur).toHaveBeenCalledTimes(2));
    expect(api.kur).toHaveBeenLastCalledWith({
      secim: [
        { namespace: 'kart-prod', application: 'kart-app-v0', tur: 'esitle', filolar: ['intranet'] }
      ],
      apply: true,
      onayMetni: 'PROD',
      plan: { serverId: 1, jobId: 803 }
    });
  });

  it('PK12 saf: esitleFilolari, onSecim, sunucuGecisi', () => {
    expect(esitleFilolari(ozetSatiri())).toEqual(['intranet', 'glomo']);
    // Yalnız ağ sınıfının filoları (2026-12-09): sunucunun surumFilolari'na uyulur; eski yanıtta (alan yok) sınıf
    // burada uygulanır: intranet uygulama internet Nginx'ine, internet uygulama intranete eşitlenmez.
    const deploy = (o: Record<string, unknown>) =>
      ozetSatiri({
        deploy: {
          bulunduguFilolar: ['intranet', 'glomo'],
          filolar: { intranet: { yok: 0 }, glomo: { yok: 1 } },
          ...o
        }
      });
    expect(
      esitleFilolari(deploy({ beklenenFilo: 'intranet', surumFilolari: ['intranet'] }))
    ).toEqual(['intranet']);
    expect(esitleFilolari(deploy({ beklenenFilo: 'intranet' }))).toEqual(['intranet']);
    expect(esitleFilolari(deploy({ beklenenFilo: 'glomo' }))).toEqual(['glomo']);
    expect(esitleFilolari(deploy({ beklenenFilo: 'bilinmiyor' }))).toEqual(['glomo']);
    expect(esitleFilolari(deploy({ beklenenFilo: 'glomo', surumFilolari: [] }))).toEqual([]);
    expect(esitleFilolari(ozetSatiri({ ortam: 'test' }))).toEqual([]);
    expect(esitleFilolari(null)).toEqual([]);
    // OpenShift farki tek surumlu filoyu da aday yapar; surumu olculmeyen filo (varyant yok) olmaz.
    expect(
      esitleFilolari(
        ozetSatiri({
          deploy: { bulunduguFilolar: ['intranet', 'glomo'], filolar: {} },
          surum: { filolar: { intranet: { varyantlar: [{ version: '1.0.0', sayi: 2 }] } } },
          ocpSurum: { durum: 'nginx-geride' }
        })
      )
    ).toEqual(['intranet']);
    const m = onSecim(
      [A('kart-ui-v0'), E('kart-app-v0')],
      [
        { namespace: 'kart-prod', application: 'kart-app-v0', filolar: ['glomo', 'nonglomo'] },
        { namespace: 'kart-prod', application: 'kart-ui-v0', filolar: ['intranet'] },
        { namespace: 'kart-prod', application: 'yok-v0', filolar: ['intranet'] }
      ]
    );
    expect([...m.values()]).toEqual([
      { namespace: 'kart-prod', application: 'kart-app-v0', tur: 'esitle', filolar: ['glomo'] },
      { namespace: 'kart-prod', application: 'kart-ui-v0' }
    ]);
    expect(sunucuGecisi(SUNUCU('X', 'olculemedi'), '1.0.0')).toBe('ölçülemedi');
    expect(sunucuGecisi(SUNUCU('X', 'surum-olculemedi'), '1.0.0')).toBe('sürüm okunamadı');
    expect(sunucuGecisi(SUNUCU('X', 'kismi'), '1.0.0')).toBe('yarım kurulum');
    expect(sunucuGecisi(SUNUCU('X', 'yok'), '1.0.0', 'intranet')).toBe('yok → 1.0.0');
    expect(sunucuGecisi(SUNUCU('X', 'yok'), '1.0.0', 'nonglomo')).toBe('yok (eşitleme kurmaz)');
    expect(sunucuGecisi(SUNUCU('X', 'servis-vhostu', '0.9.0'), '1.0.0')).toBe(
      "0.9.0 (servis vhost'unda, eşitlenmez)"
    );
  });
});
