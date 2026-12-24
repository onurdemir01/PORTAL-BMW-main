// Admin > Envanter Görünürlüğü: sunucunun REDDİ "kaydedildi" diye gösterilmez, okunamayan ayrıntı
// "yok" değildir. İstemci gerçektir; yalnız `fetch` sahtedir (hata istemcide gizliydi).
//   TY1 reddedilen her değişiklik: sunucunun sebebi yazılır, ekrandaki değer değişmez
//   TY2 kabul edilen değişiklik ekrana işlenir
//   TY3 istisna ve kolon listesi okunamazsa sebep + "Tekrar dene"; okununca liste gelir
//   TY4 reddedilen istisna ekleme / silme ve kolon gizleme listeyi değiştirmez
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));
vi.mock('../tabs/HistoryScopePanel', () => ({ default: () => null }));

import InventoryVisibilityTab from '../tabs/InventoryVisibilityTab';

const TABLO = {
  id: 5,
  schemaName: 'dbo',
  tableName: 'Inventory',
  displayName: 'Ürün Envanteri',
  isActive: true,
  aliasActive: true,
  sortOrder: 1,
  description: null,
  overrideCount: 0,
  roleVisible: { User: true, Admin: true }
};
const RED = 'Bu değişikliğe izin verilmedi.';
const yanit = (govde: object, status = 200) =>
  new Response(JSON.stringify(govde), { status, headers: { 'content-type': 'application/json' } });

/** Yazmaların (GET dışı) yanıtı; ayrıntı listeleri ayrı ayrı düşürülür. */
let yazma: () => Response;
let ayrintiOkunur = true;
const getir = vi.fn(async (adres: string, init?: RequestInit) => {
  if (init?.method) {
    return yazma();
  }
  if (adres.endsWith('/table-visibility')) {
    return yanit({ ok: true, tables: [TABLO], allTablesVisible: { User: false, Admin: false } });
  }
  if (!ayrintiOkunur) {
    return yanit({ ok: false, error: 'Bağlantı koptu.' }, 503);
  }
  return adres.endsWith('/columns')
    ? yanit({ ok: true, columns: [{ name: 'HostName', isVisible: true }] })
    : yanit({ ok: true, overrides: [{ username: 'ayse', override_type: 'allow' }] });
});

beforeEach(() => {
  vi.clearAllMocks();
  ayrintiOkunur = true;
  yazma = () => yanit({ ok: false, error: RED }, 409);
  vi.stubGlobal('fetch', getir);
});
afterEach(() => vi.unstubAllGlobals());

async function ac() {
  render(<InventoryVisibilityTab />);
  return (await screen.findByText('Inventory')).closest('tr') as HTMLElement;
}
const tikla = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const redYazildi = () => waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(RED));

/** [ad, düğme, işlenince görünen durum] */
const DEGISIKLIKLER: [string, (satir: HTMLElement) => HTMLElement, () => unknown][] = [
  [
    'tabloyu pasif yapma',
    (s) => within(s).getByTitle('Pasif yap (herkesten gizler)'),
    () => screen.queryByTitle('Aktif yap')
  ],
  [
    'rol görünürlüğü',
    (s) => within(s).getAllByTitle('Gizle')[0],
    () => screen.queryByTitle('Göster')
  ],
  [
    'takma ad',
    (s) => within(s).getByTitle('Takma adı pasif yap'),
    () => screen.queryByTitle('Takma adı aktif yap')
  ]
];

describe('Envanter tablo görünürlüğü', () => {
  it.each(DEGISIKLIKLER)('TY1 reddedilen %s ekrana işlenmez', async (_ad, dugme, islendi) => {
    const satir = await ac();
    await tikla(dugme(satir));
    await redYazildi();
    expect(islendi()).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('TY1b reddedilen düzenleme formu açık kalır; "tüm tablolar" kutusu değişmez', async () => {
    const satir = await ac();
    fireEvent.click(within(satir).getByTitle('Düzenle'));
    fireEvent.change(screen.getByPlaceholderText('Görünen ad'), { target: { value: 'Yeni ad' } });
    await tikla(screen.getByText('Kaydet'));
    await redYazildi();
    expect((screen.getByPlaceholderText('Görünen ad') as HTMLInputElement).value).toBe('Yeni ad');

    const kutu = screen.getByRole('checkbox', { name: /Kullanıcılar/ }) as HTMLInputElement;
    await tikla(kutu);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(kutu.checked).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each(DEGISIKLIKLER)('TY2 kabul edilen %s ekrana işlenir', async (_ad, dugme, islendi) => {
    yazma = () => yanit({ ok: true });
    const satir = await ac();
    await tikla(dugme(satir));
    await waitFor(() => expect(islendi()).not.toBeNull());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('TY3 okunamayan istisna ve kolon listesi sebebiyle yazılır, yeniden okunur', async () => {
    ayrintiOkunur = false;
    const satir = await ac();
    fireEvent.click(within(satir).getByTitle(/Kullanıcı override/));
    const istisna = await screen.findByTestId('tablo-istisna-hatasi');
    expect(istisna.textContent).toContain('Bağlantı koptu.');
    expect(screen.queryByText('Hiç override yok.')).toBeNull();
    ayrintiOkunur = true;
    fireEvent.click(within(istisna).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('ayse')).toBeTruthy();

    ayrintiOkunur = false;
    fireEvent.click(screen.getByText('Kolon Görünürlüğü'));
    const kolon = await screen.findByTestId('kolon-gorunurluk-hatasi');
    expect(kolon.textContent).toContain('Bağlantı koptu.');
    ayrintiOkunur = true;
    fireEvent.click(within(kolon).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('HostName')).toBeTruthy();
  });

  it('TY4 reddedilen istisna ve kolon değişikliği listeyi değiştirmez', async () => {
    const satir = await ac();
    fireEvent.click(within(satir).getByTitle(/Kullanıcı override/));
    const rozet = (await screen.findByText('ayse')).closest('span') as HTMLElement;
    const ad = screen.getByLabelText('İstisna eklenecek kullanıcı adı') as HTMLInputElement;
    fireEvent.change(ad, { target: { value: 'fatma' } });
    await tikla(screen.getByRole('button', { name: /Ekle/ }));
    await redYazildi();
    expect(ad.value).toBe('fatma');
    await tikla(within(rozet).getByRole('button'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(screen.getByText('ayse')).toBeTruthy();

    fireEvent.click(screen.getByText('Kolon Görünürlüğü'));
    await tikla(await screen.findByText('HostName'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(3));
    expect(screen.getByText('HostName').getAttribute('title')).toBe('Gizle');
    expect(toast.success).not.toHaveBeenCalled();
  });
});
