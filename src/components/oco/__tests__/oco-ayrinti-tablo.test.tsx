// src/components/oco/__tests__/oco-ayrinti-tablo.test.tsx — OCO numarası ayrıntıya gider; ayrıntı sayfası; Tablo
// görünümü (2026-12-14).
// Kullanıcı: "OCO no'ya tıklayınca ilgili OCO'ya gitmeli"; "sayfayı, tabloyu, satırı, sütunu inceleyebilmeliyiz…
// ana yapıyı bozmadan".
//   OA1 listede OCO numarası ayrıntı sayfasına gider; kopyalama ayrı düğmede; satırı açmaz
//   OA2 ayrıntı: başlık, rozet, onay adımı (şu anki işaretli), dış bağlantı, "Tüm alanlar" araması
//   OA3 ayrıntı hataları: bulunamadı / yapılandırılmamış; hata yanıtında da dış bağlantı; "Tekrar dene" yeniden okur
//   OA4 Tablo: sıralama (aria-sort), sütun gizleme hatırlanır, en az bir sütun kalır; Liste/Takvim seçenekleri yerinde
//   OA5 sarı durum METİN olarak okunur tonda (--status-warning-text): durum çipi ve geçilmiş onay adımı
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/test-utils';
import OcoTakvimiPage from '@/components/OcoTakvimiPage';
import OcoAyrintiSayfasi from '@/components/oco/OcoAyrintiSayfasi';
import { GIZLI_SUTUN_ANAHTARI } from '@/components/oco/OcoTablo';
import { Chip } from '@/components/oco/OcoOrtak';

const satir = (oco: number, ek: Record<string, unknown> = {}) => ({
  oco,
  subject: `konu ${oco}`,
  explanation: '',
  statusText: 'Yönetici Onayı',
  statusCode: 2,
  impactText: 'Minör',
  processText: 'Normal',
  pcabRequired: false,
  plannedStart: `2099-01-0${oco}T10:00:00.000Z`,
  plannedEnd: null,
  actualStart: null,
  actualEnd: null,
  openedAt: null,
  iliski: ['sorumlu'],
  ...ek
});

const takvim = (rows: unknown[]) => ({
  ok: true,
  rows,
  total: rows.length,
  fetched: rows.length,
  eksik: []
});

/** URL'ye göre yanıt: takvim, elle olaylar, tek kayıt. */
function sahteFetch(kayit: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      let body: unknown = takvim([satir(1), satir(2, { statusText: 'SRM Test ve Kapama Onayı' })]);
      if (u.includes('/api/oco/kayit/')) {
        body = kayit;
      }
      return { ok: true, json: async () => body };
    })
  );
}

function uygulama(giris: string) {
  return render(
    <Routes>
      <Route path="/oco-takvimi" element={<OcoTakvimiPage />} />
      <Route path="/oco-takvimi/:no" element={<OcoAyrintiSayfasi />} />
    </Routes>,
    { initialEntries: [giris] }
  );
}

const ayrinti = {
  ok: true,
  kayit: satir(2, { subject: 'Gece bakımı', pcabRequired: true, explanation: 'adımlar' }),
  alanlar: [
    { path: 'Subject', type: 'string', value: 'Gece bakımı' },
    { path: 'PlannedInterruption.InterruptionStartDate', type: 'null', value: null },
    { path: 'Talep.Eden', type: 'string', value: 'ornek-kisi' }
  ],
  alanlarKirpildi: false,
  webUrl: 'https://oco.ornek/Detail?id=2',
  fetchedAt: '2099-01-01T08:00:00.000Z'
};

beforeEach(() => globalThis.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('OCO ayrıntı', () => {
  it('OA1 OCO numarası ayrıntıya gider; kopyalama ayrı; satır açılmaz', async () => {
    sahteFetch(ayrinti);
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    const baglanti = (await screen.findAllByTestId('oco-no-baglanti')).find(
      (a) => a.textContent === '#2'
    )!;
    expect(baglanti.getAttribute('href')).toBe('/oco-takvimi/2');
    // Kopyalama satiri ACMAZ (ayrinti metni gorunmez).
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => {}) } });
    fireEvent.click(screen.getByRole('button', { name: 'OCO 2 numarasını kopyala' }));
    expect(screen.queryByText(/Planlanan:/)).toBeNull();
    fireEvent.click(baglanti);
    expect(await screen.findByTestId('oco-ayrinti-sayfasi')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Gece bakımı' })).toBeTruthy();
  });

  it('OA2 ayrıntı: rozet, şu anki onay adımı, dış bağlantı, alan araması', async () => {
    sahteFetch(ayrinti);
    uygulama('/oco-takvimi/2');
    await screen.findByRole('heading', { name: 'Gece bakımı' });
    expect(screen.getByText('PCAB')).toBeTruthy();
    const adimlar = screen.getByTestId('oco-ilerleme');
    const simdi = within(adimlar).getByText('Yönetici Onayı').closest('li');
    expect(simdi?.getAttribute('aria-current')).toBe('step');
    const dis = screen.getByTestId('oco-dis-baglanti');
    expect(dis.getAttribute('href')).toBe('https://oco.ornek/Detail?id=2');
    expect(dis.getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(screen.getByRole('tab', { name: /Tüm alanlar \(3\)/ }));
    const alanlar = screen.getByTestId('oco-tum-alanlar');
    fireEvent.change(within(alanlar).getByLabelText('Alanlarda ara'), {
      target: { value: 'ornek-kisi' }
    });
    expect(within(alanlar).getAllByRole('row')).toHaveLength(2);
    expect(within(alanlar).getByText('Talep.Eden')).toBeTruthy();
  });

  it('OA3 hatalar: bulunamadı ve yapılandırılmamış; dış bağlantı yine var', async () => {
    sahteFetch({
      ok: false,
      bulunamadi: true,
      message: 'x',
      webUrl: 'https://oco.ornek/Detail?id=9'
    });
    const { unmount } = uygulama('/oco-takvimi/9');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'OCO 9 servis kaydında bulunamadı.'
    );
    expect(screen.getByTestId('oco-dis-baglanti')).toBeTruthy();
    const kayitIstegi = () =>
      vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith('/api/oco/kayit/9')).length;
    expect(kayitIstegi()).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: /Tekrar dene/ }));
    await waitFor(() => expect(kayitIstegi()).toBe(2));
    unmount();
    sahteFetch({ ok: false, notConfigured: true, message: 'OCO servisi yapılandırılmamış' });
    uygulama('/oco-takvimi/9');
    expect((await screen.findByRole('alert')).textContent).toContain('yapılandırılmamış');
    expect(screen.queryByTestId('oco-dis-baglanti')).toBeNull();
  });
});

describe('OCO Tablo görünümü', () => {
  it('OA4 sıralama, sütun gizleme hatırlanır, en az bir sütun kalır', async () => {
    sahteFetch(ayrinti);
    const { unmount } = uygulama('/oco-takvimi?gorunum=tablo&ay=2099-01');
    const tablo = await screen.findByTestId('oco-tablo');
    const ilkSutun = () =>
      within(tablo)
        .getAllByRole('row')
        .slice(1)
        // Ilk hucre secim kutusu (toplu etiket, 2026-12-15); ilk VERI sutunu ikinci hucre.
        .map((r) => r.querySelectorAll('td')[1]?.textContent);
    expect(ilkSutun()[0]).toContain('#1');
    const baslik = within(tablo).getByRole('columnheader', { name: /OCO no/ });
    fireEvent.click(within(baslik).getByRole('button'));
    expect(baslik.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(within(baslik).getByRole('button'));
    expect(baslik.getAttribute('aria-sort')).toBe('descending');
    expect(ilkSutun()[0]).toContain('#2');

    const secici = screen.getByTestId('oco-sutun-secici');
    fireEvent.click(within(secici).getByLabelText('Etki'));
    expect(within(tablo).queryByRole('columnheader', { name: /Etki/ })).toBeNull();
    expect(JSON.parse(globalThis.localStorage.getItem(GIZLI_SUTUN_ANAHTARI) || '[]')).toEqual([
      'impactText'
    ]);
    unmount();
    uygulama('/oco-takvimi?gorunum=tablo&ay=2099-01');
    const yeni = await screen.findByTestId('oco-tablo');
    expect(within(yeni).queryByRole('columnheader', { name: /Etki/ })).toBeNull();
    // Hepsini gizlemeye calis: son sutun kalir.
    const kutular = within(screen.getByTestId('oco-sutun-secici')).getAllByRole('checkbox');
    for (const k of kutular) {
      if ((k as HTMLInputElement).checked) {
        fireEvent.click(k);
      }
    }
    // Secim sutunu sutun seciciye girmez; VERI sutunlarindan en az biri kalir.
    const veriBasliklari = () =>
      within(yeni)
        .getAllByRole('columnheader')
        .filter((h) => !h.querySelector('input'));
    await waitFor(() => expect(veriBasliklari()).toHaveLength(1));
    expect(screen.getByRole('radio', { name: 'Liste' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Takvim' })).toBeTruthy();
  });
});

describe('OCO durum tonu', () => {
  it('OA5 sarı durum metni okunur tonda: çip ve geçilmiş adım', async () => {
    const { unmount } = render(<Chip tone="var(--status-warning)">Kontrol</Chip>);
    const cip = screen.getByText('Kontrol');
    expect(cip.style.color).toBe('var(--status-warning-text)');
    expect(cip.style.borderColor).toBe('var(--status-warning)');
    unmount();
    const srm = satir(2, { statusText: 'SRM Test ve Kapama Onayı' });
    sahteFetch({ ...ayrinti, kayit: srm });
    uygulama('/oco-takvimi/2');
    const adimlar = await screen.findByTestId('oco-ilerleme');
    const gecilen = within(adimlar).getByText('Değişiklik Yönetimi Kontrol Onayı');
    expect(gecilen.style.color).toBe('var(--status-warning-text)');
  });
});
