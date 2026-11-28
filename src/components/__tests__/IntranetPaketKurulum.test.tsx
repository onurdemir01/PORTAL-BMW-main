// src/components/__tests__/IntranetPaketKurulum.test.tsx — Intranet SPA > paket kurulumu (2026-11-23).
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
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ContextType, ReactElement } from 'react';
import { render } from '@/test/test-utils';
import { zamanlayiciKuruluncaIlerlet } from '@/test/zamanlayici';
import { AuthContext } from '@/contexts/AuthContext';
import IntranetPaketKurulum, {
  PAKET_EN_COK,
  PAKET_YOKLAMA_MS,
} from '@/components/IntranetPaketKurulum';
import type { PaketAday, PaketIsYanit, PaketSonuc } from '@/api/arkSpaApi';

const api = vi.hoisted(() => ({ adaylar: vi.fn(), kur: vi.fn(), is: vi.fn() }));
vi.mock('@/api/arkSpaApi', () => ({
  arkSpaApi: { paketAdaylari: api.adaylar, paketKur: api.kur, paketIs: api.is },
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
  ...o,
});

const yanit = (adaylar: PaketAday[]) => ({
  ok: true,
  hesaplandi: new Date().toISOString(),
  dizinTarihi: '2026-11-22',
  ozet: { toplam: adaylar.length, kurulabilir: adaylar.filter((a) => a.kurulabilir).length },
  adaylar,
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
        { host: 'NGINXP02', status: 'FAIL', step: 'check', message: 'paket bulunamadi (404)' },
      ],
    },
  ],
};

const KALEM = {
  id: 'kart-prod/kart-app-v0',
  namespace: 'kart-prod',
  application: 'kart-app-v0',
  version: '0.0.32-391-prod',
  cluster: 'orocpp1',
  hosts: ['NGINXP01', 'NGINXP02'],
};

function cizAdmin(ui: ReactElement, role = 'Admin') {
  const deger = { user: { username: 'onur', role } } as unknown as ContextType<typeof AuthContext>;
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
  for (const r of isYanitlari) api.is.mockResolvedValueOnce(r);
  cizAdmin(<IntranetPaketKurulum />);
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

describe('IntranetPaketKurulum', () => {
  it('PK1 Admin olmayan bolumu gormez', () => {
    api.adaylar.mockResolvedValue(yanit([A('kart-app-v0')]));
    cizAdmin(<IntranetPaketKurulum />, 'User');
    expect(screen.queryByText(/paket kurulumu/)).toBeNull();
    expect(api.adaylar).not.toHaveBeenCalled();
  });

  it('PK1b saglayicisiz render da bolumu cizmez (sayfa testleri kirilmaz)', () => {
    render(<IntranetPaketKurulum />);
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
            { kod: 'bayat', metin: 'okuma 7 saat önce', engel: false },
          ],
        }),
      ]),
    );
    cizAdmin(<IntranetPaketKurulum />);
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
    cizAdmin(<IntranetPaketKurulum />);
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
      { ok: true, status: 'successful', finished: true, sonuc: SONUC_PLAN },
    ]);
    await waitFor(() =>
      expect(api.kur).toHaveBeenCalledWith({
        secim: [{ namespace: 'kart-prod', application: 'kart-app-v0' }],
        apply: false,
      }),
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
      items: [KALEM],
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
            hosts: [{ host: 'NGINXP01', status: 'OK', step: 'cleanup', message: 'kuruldu' }],
          },
        ],
      },
    });
    fireEvent.click(onay);
    await waitFor(() => expect(api.kur).toHaveBeenCalledTimes(2));
    expect(api.kur).toHaveBeenLastCalledWith({
      secim: [{ namespace: 'kart-prod', application: 'kart-app-v0' }],
      apply: true,
      onayMetni: 'PROD',
      plan: { serverId: 1, jobId: 777 },
    });
    expect(await screen.findByText(/sonraki dizin taramasında/)).toBeInTheDocument();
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
      items: [KALEM, ikinci],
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
            hosts: [{ host: 'NGINXP01', status: 'SKIP', step: 'check', message: 'zaten kurulu' }],
          },
        ],
      },
    });
    cizAdmin(<IntranetPaketKurulum />);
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
      plan: { serverId: 1, jobId: 777 },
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
            { kod: 'etiketsiz', metin: 'c2: digest', engel: true },
          ],
        }),
      ]),
    );
    cizAdmin(<IntranetPaketKurulum />);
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
              message: "application.json /config'ten alinamadi (1. adres: HTML dondu (JSON degil))",
            },
          ],
        },
      ],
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
          uyarilar: [{ kod: 'bayat', metin: 'Son PROD okuması 3 saatten eski', engel: true }],
        }),
        A('kart-rotasiz-v0', {
          kurulabilir: false,
          uyarilar: [{ kod: 'config-adresi-yok', metin: 'route adresi yok', engel: true }],
        }),
      ]),
    );
    cizAdmin(<IntranetPaketKurulum />);
    await screen.findByText('kart-bayat-v0');
    expect(kutu('kart-bayat-v0')).toBeDisabled();
    expect(kutu('kart-rotasiz-v0')).toBeDisabled();
    expect(screen.getByText('Son PROD okuması 3 saatten eski')).toHaveAttribute('title', 'bayat');
    expect(screen.getByText('route adresi yok')).toHaveAttribute('title', 'config-adresi-yok');
  });

  it('PK7 sunucunun hata mesaji gosterilir', async () => {
    api.adaylar.mockResolvedValue(yanit([A('kart-app-v0')]));
    api.kur.mockResolvedValue({ ok: false, error: 'Secim artik kurulabilir degil: kart-app-v0' });
    cizAdmin(<IntranetPaketKurulum />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /^kart-app-v0 / }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Secim artik kurulabilir degil: kart-app-v0',
    );
  });

  it('PK8 filo="nonglomo": uclara filo gecer, addan rozeti, aday olmayan hedefler, kendi metinleri', async () => {
    api.adaylar.mockResolvedValue({
      ...yanit([
        A('kart-app-v0', {
          kaynak: 'addan-dogrulandi',
          addanHedef: 'kart-app-v0-kart.apps.invalid',
        }),
      ]),
      filo: 'nonglomo',
      dizinDurum: 'var',
      filoBilgi: {
        sunucular: ['NGXYENI01'],
        haricSunucu: ['INTRA01'],
        kesifDurum: 'var',
        tamamUygulama: 3,
        taranmayanUygulama: 1,
        adayDisi: [
          {
            hedef: 'yok-ui-v0-kart.apps.invalid',
            namespace: null,
            application: 'yok-ui-v0',
            neden: 'addan-dogrulanamadi',
            adaylar: ['kart/yok-ui-v0', 'kart-prod/yok-ui-v0'],
          },
        ],
      },
    });
    api.kur.mockResolvedValue({ ok: true, serverId: 1, jobId: 779, mod: 'plan', items: [KALEM] });
    api.is.mockResolvedValue({ ok: true, status: 'running', finished: false });
    cizAdmin(<IntranetPaketKurulum filo="nonglomo" />);
    expect(
      await screen.findByText('Glomo dışı yeni sunucularda eksikler · paket kurulumu'),
    ).toBeInTheDocument();
    expect(api.adaylar).toHaveBeenCalledWith(false, 'nonglomo');
    expect(screen.getByText('addan çıkarıldı · OpenShift’te doğrulandı')).toBeInTheDocument();
    const disi = screen.getByRole('list', { name: 'Aday olmayan hedefler' });
    expect(disi).toHaveTextContent('yok-ui-v0-kart.apps.invalid');
    expect(within(disi).getByText('addan çıkarıldı · OpenShift’te bulunamadı')).toHaveAttribute(
      'title',
      'addan-dogrulanamadi',
    );
    expect(screen.getByText(/hariç \(intranet \/ Glomo\): INTRA01/)).toBeInTheDocument();
    fireEvent.click(kutu('kart-app-v0'));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri planla' }));
    await waitFor(() =>
      expect(api.kur).toHaveBeenCalledWith(
        { secim: [{ namespace: 'kart-prod', application: 'kart-app-v0' }], apply: false },
        'nonglomo',
      ),
    );
    await waitFor(() => expect(api.is).toHaveBeenCalledWith(1, 779, 'nonglomo'));
  });

  it('PK8b varsayilan filo intranet: filo argumani gecmez, Glomo disi ogeler cizilmez', async () => {
    api.adaylar.mockResolvedValue(yanit([A('kart-app-v0')]));
    cizAdmin(<IntranetPaketKurulum />);
    expect(
      await screen.findByText('Nginx’e gelmeyenler (PROD) · paket kurulumu'),
    ).toBeInTheDocument();
    expect(api.adaylar).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('list', { name: 'Aday olmayan hedefler' })).toBeNull();
    expect(screen.queryByText(/addan çıkarıldı/)).toBeNull();
  });

  it('PK9 elle eklenen satir rozeti; elle aday disi sebepleri metinle', async () => {
    api.adaylar.mockResolvedValue({
      ...yanit([
        A('kart-app-v0', { kaynak: 'elle', elle: true }),
        A('birlesik-app-v1', { elle: true }),
        A('duz-app-v1'),
      ]),
      filo: 'nonglomo',
      dizinDurum: 'var',
      filoBilgi: {
        sunucular: ['NGXYENI01'],
        haricSunucu: [],
        kesifDurum: 'var',
        tamamUygulama: 0,
        taranmayanUygulama: 0,
        adayDisi: [
          {
            hedef: 'kart-prod/ocpsuz-v1',
            namespace: 'kart-prod',
            application: 'ocpsuz-v1',
            neden: 'elle-ekleme-ocp-yok',
            adaylar: [],
          },
          {
            hedef: 'tekparca',
            namespace: null,
            application: null,
            neden: 'elle-ekleme-gecersiz',
            adaylar: [],
          },
          {
            hedef: 'nginx.paketKurulumEk',
            namespace: null,
            application: null,
            neden: 'elle-ekleme-ayar-hatasi',
            adaylar: [],
          },
          {
            hedef: 'kart-prod/gecici-v1',
            namespace: 'kart-prod',
            application: 'gecici-v1',
            neden: 'elle-ekleme-ocp-okunamadi',
            adaylar: [],
          },
        ],
      },
    });
    cizAdmin(<IntranetPaketKurulum filo="nonglomo" />);
    expect(await screen.findByText('kart-app-v0')).toBeInTheDocument();
    const rozetler = screen.getAllByText('elle eklendi');
    expect(rozetler).toHaveLength(2);
    for (const r of rozetler)
      expect(r).toHaveAttribute('title', 'Kurum ayarı nginx.paketKurulumEk');
    const disi = screen.getByRole('list', { name: 'Aday olmayan hedefler' });
    expect(within(disi).getByText('elle eklendi · OpenShift’te bulunamadı')).toHaveAttribute(
      'title',
      'elle-ekleme-ocp-yok',
    );
    expect(
      within(disi).getByText('elle eklendi · namespace/uygulama biçiminde değil'),
    ).toBeInTheDocument();
    expect(
      within(disi).getByText('elle ekleme listesi okunamadı · kurum ayarı bozuk ya da liste değil'),
    ).toHaveAttribute('title', 'elle-ekleme-ayar-hatasi');
    expect(
      within(disi).getByText(
        'elle eklendi · OpenShift okuması alınamadı (geçici hata, yeniden deneyin)',
      ),
    ).toHaveAttribute('title', 'elle-ekleme-ocp-okunamadi');
  });
});
