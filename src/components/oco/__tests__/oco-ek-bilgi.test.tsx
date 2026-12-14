// src/components/oco/__tests__/oco-ek-bilgi.test.tsx — OCO ek bilgileri: kişi (rol), etiket, not (2026-12-14).
// Kullanıcı: "içeriklere kişi bilgisi vs de eklenebilmeli … ekstra label o şekilde eklenebilmeli".
//   OE1 liste: etiket (#) ve kişi / not rozetleri; Tablo'da Kişiler / Etiketler / Not sütunları; arama etiket ve kişiyi de bulur
//   OE2 ayrıntı "Ek bilgiler": bölümler ve sayılar; etiket ekleme POST eder ve yeniden okur; sil yalnız yetkiliye;
//       "yalnız Portal'da"
//   OE3 ek bilgiler okunamazsa liste yine görünür ve bunu söyler ("okunamadı" ≠ "yok")
//   OE4 düzenleme: yalnız yetkili kayıtta düğme; PUT tür değiştirmeden gider; İptal formu kapatır
//   OE5 ayrıntı başlığında da etiket / kişi / not rozetleri (listeyle aynı)
//   OE6 hızlı etiket (satır açılınca): ekle POST eder, özet yeniden okunur; × yalnız yetkiliye, DELETE eder
//   OE7 etiket süzgeci: sayılı çipler, seçim satırları süzer (herhangi biri), URL'ye ?etiket= yazar, Temizle
//   OE8 Tablo toplu etiket: satır / tümü seçimi, "Seçilenlere ekle" seçili numaraları yollar, sonuç görünür
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/test-utils';
import OcoTakvimiPage from '@/components/OcoTakvimiPage';
import OcoAyrintiSayfasi from '@/components/oco/OcoAyrintiSayfasi';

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

const OZET = {
  1: { kisiler: [{ rol: 'Onaylayan', ad: 'Örnek Kişi' }], etiketler: ['gece'], notSayisi: 2 },
  2: { kisiler: [], etiketler: [], notSayisi: 0 }
};
const EK = (id: number, tur: string, deger: string, ek: Record<string, unknown> = {}) => ({
  id,
  ocoNo: 1,
  tur,
  rol: null,
  deger,
  ekleyen: 'ayse',
  eklemeAt: '2099-01-01T08:00:00.000Z',
  guncelleyen: 'ayse',
  guncellemeAt: '2099-01-01T08:00:00.000Z',
  serviseYazildiAt: null,
  duzenleyebilir: false,
  ...ek
});

let ozetCevabi: unknown;
let ekler: unknown[];
let topluGovde: unknown = null;

function sahteFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, ayar?: RequestInit) => {
      const u = String(url);
      let body: unknown = { ok: true, rows: [satir(1), satir(2)], total: 2, fetched: 2, eksik: [] };
      if (u.includes('/api/oco/ek?')) {
        body = ozetCevabi;
      } else if (u.endsWith('/api/oco/ek/toplu')) {
        topluGovde = JSON.parse(String(ayar?.body));
        body = { ok: true, eklenen: 1, zatenVar: 1, sinirda: 0 };
      } else if (ayar?.method === 'DELETE') {
        const id = Number(u.split('/').pop());
        ekler = ekler.filter((x) => (x as { id: number }).id !== id);
        body = { ok: true, id };
      } else if (ayar?.method === 'PUT') {
        const g = JSON.parse(String(ayar.body));
        const id = Number(u.split('/').pop());
        const e = ekler.find((x) => (x as { id: number }).id === id) as Record<string, unknown>;
        Object.assign(e, { deger: g.deger });
        body = { ok: true, ek: e };
      } else if (u.endsWith('/ek') && ayar?.method === 'POST') {
        const g = JSON.parse(String(ayar.body));
        ekler.push(EK(99, g.tur, g.deger, { duzenleyebilir: true }));
        body = { ok: true, ek: ekler.at(-1) };
      } else if (u.endsWith('/ek')) {
        body = { ok: true, ekler, roller: ['Uygulayıcı', 'Onaylayan'] };
      } else if (u.includes('/api/oco/kayit/')) {
        body = { ok: true, kayit: satir(1), alanlar: [], gecmis: [], senkron: null };
      }
      return { ok: true, status: 200, headers: new Headers(), json: async () => body };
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

beforeEach(() => {
  globalThis.localStorage.clear();
  ozetCevabi = { ok: true, ozet: OZET };
  ekler = [
    EK(1, 'kisi', 'Örnek Kişi', { rol: 'Onaylayan' }),
    EK(2, 'etiket', 'gece', { duzenleyebilir: true })
  ];
  sahteFetch();
});
afterEach(() => vi.unstubAllGlobals());

describe('OCO ek bilgileri', () => {
  it('OE1 rozetler, Tablo sütunları, aramada etiket ve kişi', async () => {
    uygulama('/oco-takvimi?gorunum=tablo&ay=2099-01');
    const tablo = await screen.findByTestId('oco-tablo');
    await waitFor(() => expect(within(tablo).getByText('Onaylayan: Örnek Kişi')).toBeTruthy());
    const basliklar = within(tablo)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(basliklar).toEqual(expect.arrayContaining(['Kişiler', 'Etiketler', 'Not']));
    expect(within(tablo).getByText('gece')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/ara/), { target: { value: 'örnek kişi' } });
    expect(within(tablo).getAllByRole('row')).toHaveLength(2);
    fireEvent.change(screen.getByPlaceholderText(/ara/), { target: { value: 'gece' } });
    expect(within(tablo).getAllByRole('row')).toHaveLength(2);
  });

  it('OE1b liste satırında etiket, kişi ve not rozetleri', async () => {
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    // Rozetler OCO 1'in satirinda (ust taraftaki etiket suzgeci de "#gece" yazar).
    const satir = (await screen.findByText('konu 1')).closest('[role="button"]') as HTMLElement;
    expect(await within(satir).findByText('#gece')).toBeTruthy();
    expect(within(satir).getByText('1 kişi').getAttribute('title')).toBe('Onaylayan: Örnek Kişi');
    expect(screen.getByText('2 not')).toBeTruthy();
  });

  it('OE2 ayrıntı: bölümler, ekleme yeniden okur, sil yalnız yetkiliye', async () => {
    uygulama('/oco-takvimi/1');
    await screen.findByRole('heading', { name: 'konu 1' });
    fireEvent.click(await screen.findByRole('tab', { name: 'Ek bilgiler (2)' }));
    const alan = screen.getByTestId('oco-ek-bilgiler');
    expect(within(alan).getByRole('heading', { name: 'Kişiler (1)' })).toBeTruthy();
    const kayitlar = within(alan).getAllByRole('listitem');
    expect(kayitlar).toHaveLength(2);
    for (const k of kayitlar) {
      expect(k.textContent).toContain("yalnız Portal'da");
    }
    expect(within(alan).queryByRole('button', { name: 'Örnek Kişi kaydını sil' })).toBeNull();
    expect(within(alan).getByRole('button', { name: 'gece kaydını sil' })).toBeTruthy();
    const form = within(alan).getByRole('form', { name: 'Etiketler: yeni' });
    fireEvent.change(within(form).getByLabelText('Etiketler değeri'), {
      target: { value: 'kritik' }
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Ek bilgiler (3)' })).toBeTruthy());
    const post = vi.mocked(fetch).mock.calls.find(([, a]) => a?.method === 'POST');
    expect(String(post?.[0])).toBe('/api/oco/kayit/1/ek');
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ tur: 'etiket', deger: 'kritik' });
  });

  it('OE3 ek bilgiler okunamazsa liste görünür ve söylenir', async () => {
    ozetCevabi = { ok: false, message: 'db yok' };
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    expect(await screen.findByTestId('oco-ek-okunamadi')).toBeTruthy();
    expect(screen.getAllByTestId('oco-no-baglanti').length).toBeGreaterThan(0);
  });

  it('OE4 düzenleme: yetkiliye düğme, PUT, İptal', async () => {
    uygulama('/oco-takvimi/1');
    fireEvent.click(await screen.findByRole('tab', { name: 'Ek bilgiler (2)' }));
    const alan = screen.getByTestId('oco-ek-bilgiler');
    expect(within(alan).queryByRole('button', { name: 'Örnek Kişi kaydını düzenle' })).toBeNull();
    fireEvent.click(within(alan).getByRole('button', { name: 'gece kaydını düzenle' }));
    const form = within(alan).getByRole('form', { name: 'Etiketler: düzenle' });
    fireEvent.click(within(form).getByRole('button', { name: 'İptal' }));
    expect(within(alan).queryByRole('form', { name: 'Etiketler: düzenle' })).toBeNull();
    fireEvent.click(within(alan).getByRole('button', { name: 'gece kaydını düzenle' }));
    const yeni = within(alan).getByRole('form', { name: 'Etiketler: düzenle' });
    fireEvent.change(within(yeni).getByLabelText('Etiketler değeri'), {
      target: { value: 'gece-2' }
    });
    fireEvent.click(within(yeni).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(within(alan).getByText('#gece-2')).toBeTruthy());
    const put = vi.mocked(fetch).mock.calls.find(([, a]) => a?.method === 'PUT');
    expect(String(put?.[0])).toBe('/api/oco/ek/2');
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({ tur: 'etiket', deger: 'gece-2' });
  });

  it('OE5 ayrıntı başlığında rozetler', async () => {
    uygulama('/oco-takvimi/1');
    await screen.findByRole('heading', { name: 'konu 1' });
    expect(await screen.findByText('#gece')).toBeTruthy();
    expect(screen.getByText('1 kişi').getAttribute('title')).toBe('Onaylayan: Örnek Kişi');
  });

  it('OE6 hızlı etiket: ekle ve kaldır, özet yenilenir', async () => {
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    fireEvent.click(await screen.findByText('konu 1'));
    const hizli = await screen.findByTestId('oco-hizli-etiket');
    expect(await within(hizli).findByText('#gece')).toBeTruthy();
    expect(within(hizli).queryByRole('button', { name: 'Örnek Kişi etiketini kaldır' })).toBeNull();
    const ozetIstegi = () =>
      vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('/api/oco/ek?')).length;
    const once = ozetIstegi();
    fireEvent.change(within(hizli).getByLabelText('Yeni etiket'), { target: { value: 'kritik' } });
    fireEvent.click(within(hizli).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(ozetIstegi()).toBeGreaterThan(once));
    const post = vi.mocked(fetch).mock.calls.find(([, a]) => a?.method === 'POST');
    expect(String(post?.[0])).toBe('/api/oco/kayit/1/ek');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ tur: 'etiket', deger: 'kritik' });
    fireEvent.click(await within(hizli).findByRole('button', { name: 'gece etiketini kaldır' }));
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.some(([, a]) => a?.method === 'DELETE')).toBe(true)
    );
  });

  it('OE7 etiket süzgeci', async () => {
    ozetCevabi = {
      ok: true,
      ozet: { ...OZET, 2: { kisiler: [], etiketler: ['gece', 'kritik'], notSayisi: 0 } }
    };
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    const suzgec = await screen.findByTestId('oco-etiket-suzgeci');
    const gece = await within(suzgec).findByRole('button', { name: /#gece/ });
    expect(gece.textContent).toContain('2');
    fireEvent.click(within(suzgec).getByRole('button', { name: /#kritik/ }));
    expect(screen.queryByText('konu 1')).toBeNull();
    expect(screen.getByText('konu 2')).toBeTruthy();
    const kritik = within(suzgec).getByRole('button', { name: /#kritik/ });
    expect(kritik.getAttribute('aria-pressed')).toBe('true');
    // Iki etiket secili: HERHANGI birini tasiyan gorunur (OCO 1 yalniz #gece tasir).
    fireEvent.click(within(suzgec).getByRole('button', { name: /#gece/ }));
    expect(screen.getByText('konu 1')).toBeTruthy();
    fireEvent.click(within(suzgec).getByRole('button', { name: 'Temizle' }));
    expect(screen.getByText('konu 1')).toBeTruthy();
  });

  it('OE8 Tablo toplu etiket', async () => {
    uygulama('/oco-takvimi?gorunum=tablo&ay=2099-01');
    const tablo = await screen.findByTestId('oco-tablo');
    expect(screen.queryByTestId('oco-toplu-etiket')).toBeNull();
    fireEvent.click(within(tablo).getByRole('checkbox', { name: 'OCO 2 seç' }));
    const cubuk = screen.getByTestId('oco-toplu-etiket');
    expect(cubuk.textContent).toContain('1 OCO seçili');
    fireEvent.click(within(tablo).getByRole('checkbox', { name: "Görünen tüm OCO'ları seç" }));
    expect(screen.getByTestId('oco-toplu-etiket').textContent).toContain('2 OCO seçili');
    fireEvent.change(within(cubuk).getByLabelText('Toplu etiket'), { target: { value: 'gece' } });
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Seçilenlere ekle' }));
    await waitFor(() =>
      expect(screen.getByTestId('oco-toplu-sonuc').textContent).toContain("1 OCO'ya eklendi")
    );
    expect(topluGovde).toEqual({ nolar: [1, 2], deger: 'gece', islem: 'ekle' });
    expect(screen.queryByTestId('oco-toplu-etiket')).toBeNull();
  });
});
