// @vitest-environment jsdom
// Admin > Kullanicilar: rol atama, degistirme ve sifirlama; acik oturumlar kapatilamazsa ekran bunu soyler.
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rol = vi.hoisted(() => ({ list: vi.fn(), set: vi.fn(), remove: vi.fn() }));
vi.mock('@/api/adminApi', () => ({ roleApi: rol }));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/components/oturum/OturumListesi', () => ({ default: () => null }));

import UserManagementTab from '../tabs/UserManagementTab';

const sonuc = (sessionsRevoked = 0, sessionsRevokeFailed = false) => ({
  sessionsRevoked,
  sessionsRevokeFailed
});

beforeEach(() => {
  for (const f of [...Object.values(rol), ...Object.values(toast)]) {
    f.mockReset();
  }
  rol.list.mockResolvedValue({ ayse: 'Admin' });
});

afterEach(() => vi.unstubAllGlobals());

async function ekran() {
  render(<UserManagementTab />);
  return (await screen.findByText('ayse')).closest('tr') as HTMLTableRowElement;
}

describe('UserManagementTab', () => {
  it('atama: ad kucuk harfe cevrilir, kapanan oturum sayisi yazilir; hata gosterilir', async () => {
    await ekran();
    rol.set.mockResolvedValueOnce(sonuc(2)).mockRejectedValueOnce(new Error('Yetki yok'));
    const kutu = screen.getByLabelText('Kullanıcı adı (sAMAccountName)') as HTMLInputElement;
    const ekle = () => fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    fireEvent.change(kutu, { target: { value: ' Mehmet ' } });
    ekle();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'mehmet kullanıcısına Admin rolü atandı. 2 aktif oturum sonlandırıldı.'
      )
    );
    expect(rol.set).toHaveBeenCalledWith('mehmet', 'Admin');
    expect(await screen.findByText('mehmet')).toBeTruthy();
    expect(kutu.value).toBe('');
    fireEvent.change(kutu, { target: { value: 'veli' } });
    ekle();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Yetki yok'));
    expect(screen.queryByText('veli')).toBeNull();
  });

  it('dusurme ve sifirlama: kapatilamayan oturum "yok" gibi gecilmez', async () => {
    const satir = await ekran();
    rol.set.mockResolvedValue(sonuc(0, true));
    rol.remove.mockResolvedValue(sonuc(0, true));
    fireEvent.click(within(satir).getByTitle('User yap'));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1));
    expect(toast.warning.mock.calls[0][0]).toMatch(
      /ayse kullanıcısının rolü User oldu\. Açık oturumları kapatılamadı/
    );
    expect(rol.set).toHaveBeenCalledWith('ayse', 'User');
    fireEvent.click(within(satir).getByTitle(/Override'ı kaldır/));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(2));
    expect(toast.warning.mock.calls[1][0]).toMatch(/ayse rolü sıfırlandı .* kapatılamadı/);
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryByText('ayse')).toBeNull();
  });

  it('roleApi: sunucunun oturum bilgisi ekrana oldugu gibi gecer', async () => {
    const asil = await vi.importActual<typeof import('@/api/adminApi')>('@/api/adminApi');
    const yanitla = (govde: object) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ ok: true, ...govde }))
      );
    yanitla({ sessionsRevoked: 0, sessionsRevokeFailed: true });
    expect(await asil.roleApi.set('ayse', 'User')).toEqual(sonuc(0, true));
    expect(await asil.roleApi.remove('ayse')).toEqual(sonuc(0, true));
    yanitla({ sessionsRevoked: 3 });
    expect(await asil.roleApi.set('ayse', 'User')).toEqual(sonuc(3, false));
  });
});
