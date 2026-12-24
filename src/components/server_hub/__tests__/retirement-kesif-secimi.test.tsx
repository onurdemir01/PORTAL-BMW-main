// @vitest-environment jsdom
// Yeni retirement kaydı: keşif ve onay SEÇİLİ uygulamaya aittir.
//   RK1 keşif sürerken başka uygulama seçilirse öncekinin hedefleri ve hatası yazılmaz
//   RK1b okunamayan keşif sebebiyle bildirilir, "taranıyor" göstergesi kapanır
//   RK2 keşif sürerken ad değiştirilirse öncekinin hedefleri görünmez, kayıt açılamaz
//   RK3 "istek var, yine de devam" onayı başka uygulamaya taşınmaz
//   RK4 geç gelen ad önerisi, sonradan yazılan adın listesini ezmez
//   RK5 öneri listesi okunamazsa ya da boşsa söylenir (öneriden seçmek zorunlu)
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({ apps: vi.fn(), discover: vi.fn(), create: vi.fn() }));
vi.mock('@/api/retirementApi', () => ({ retirementApi: api }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'Admin' } }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));

import { CreateModal } from '../RetirementTab';

const kesif = (uygulama: string, trafik = 'yok') => ({
  ok: true,
  base: uygulama,
  targets: [
    {
      host: `${uygulama}-SUNUCU`,
      appName: uygulama,
      env: 'PROD',
      site: 'Pendik',
      gen: 7,
      web: [{ host: 'WEB', serverName: `${uygulama}.invalid`, trafik: { durum: trafik } }]
    }
  ],
  summary: {
    total: 1,
    bySite: { Pendik: 1, Ankara: 0 },
    byEnv: { PROD: 1 },
    webMatched: 1,
    prod: true
  }
});
const kutu = () => screen.getByPlaceholderText('CRM');
const kaydet = () => screen.getByRole('button', { name: 'Kaydı aç' }) as HTMLButtonElement;
const gorunur = (metin: string) => (document.body.textContent ?? '').includes(metin);
const SURUYOR = 'Envanter taranıyor…';

/** Ad yazar, önerilen uygulamayı seçer. */
async function sec(uygulama: string) {
  fireEvent.change(kutu(), { target: { value: uygulama } });
  fireEvent.click(await screen.findByRole('button', { name: uygulama }));
  await waitFor(() => expect(api.discover).toHaveBeenLastCalledWith(uygulama));
}

beforeEach(() => {
  for (const f of [...Object.values(api), ...Object.values(toast)]) {
    f.mockReset();
  }
  api.apps.mockImplementation(async (q: string) => ({ ok: true, apps: [q] }));
  render(<CreateModal defaultDays={45} onClose={vi.fn()} onCreated={vi.fn()} />);
});

describe('Yeni retirement kaydı: keşif seçimi', () => {
  it('RK1 önceki uygulamanın geç gelen hedefleri ve hatası yazılmaz', async () => {
    const ilk = ertelenen();
    const son = ertelenen();
    api.discover.mockImplementation((a: string) => (a === 'KART' ? ilk.soz : son.soz));
    await sec('KART');
    await sec('IBAN');
    await act(async () => ilk.coz(kesif('KART')));
    expect(gorunur('KART-SUNUCU')).toBe(false);
    expect(kaydet().disabled).toBe(true);
    await act(async () => son.coz(kesif('IBAN')));
    expect(gorunur('IBAN-SUNUCU')).toBe(true);
    expect(kaydet().disabled).toBe(false);

    const dusen = ertelenen();
    api.discover.mockReturnValueOnce(dusen.soz).mockResolvedValueOnce(kesif('YENI'));
    await sec('ESKI');
    await sec('YENI');
    await act(async () => dusen.dusur(new Error('keşif düştü')));
    expect(toast.error).not.toHaveBeenCalled();
    expect(gorunur('YENI-SUNUCU')).toBe(true);
  });

  it('RK1b okunamayan keşif sebebiyle bildirilir; gösterge kapanır', async () => {
    const yolda = ertelenen();
    api.discover.mockReturnValueOnce(yolda.soz);
    await sec('KART');
    expect(gorunur(SURUYOR)).toBe(true);
    await act(async () => yolda.coz({ ok: false, message: 'Envanter kapalı.' }));
    expect(toast.error).toHaveBeenCalledWith('Envanter kapalı.');
    expect(gorunur(SURUYOR)).toBe(false);
    expect(kaydet().disabled).toBe(true);
  });

  it('RK2 ad değiştirilirse geç gelen keşif görünmez, kayıt açılamaz', async () => {
    const yolda = ertelenen();
    api.discover.mockReturnValue(yolda.soz);
    await sec('KART');
    fireEvent.change(kutu(), { target: { value: 'KARTX' } });
    expect(gorunur(SURUYOR)).toBe(false);
    await act(async () => yolda.coz(kesif('KART')));
    expect(gorunur('KART-SUNUCU')).toBe(false);
    expect(kaydet().disabled).toBe(true);
  });

  it('RK3 trafik onayı başka uygulamaya taşınmaz', async () => {
    api.discover.mockImplementation(async (a: string) => kesif(a, 'var'));
    const onay = () =>
      screen.getByRole('checkbox', { name: /devam etmek istiyorum/ }) as HTMLInputElement;
    await sec('KART');
    await waitFor(() => expect(gorunur('KART-SUNUCU')).toBe(true));
    fireEvent.click(onay());
    expect(onay().checked).toBe(true);
    await sec('IBAN');
    await waitFor(() => expect(gorunur('IBAN-SUNUCU')).toBe(true));
    expect(onay().checked).toBe(false);
    fireEvent.change(screen.getByLabelText('Smart silme kaydı no *'), { target: { value: '1' } });
    fireEvent.click(kaydet());
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('hâlâ istek var'));
    expect(api.create).not.toHaveBeenCalled();
  });

  it('RK4 geç gelen öneri, sonradan yazılan adın listesini ezmez', async () => {
    const eski = ertelenen();
    api.apps.mockImplementation((q: string) =>
      q === 'KA' ? eski.soz : Promise.resolve({ ok: true, apps: ['IBAN'] })
    );
    fireEvent.change(kutu(), { target: { value: 'KA' } });
    await waitFor(() => expect(api.apps).toHaveBeenCalledWith('KA'));
    fireEvent.change(kutu(), { target: { value: 'IB' } });
    expect(await screen.findByRole('button', { name: 'IBAN' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull(); // öneri varken "bulunamadı" denmez
    await act(async () => eski.coz({ ok: true, apps: ['KART'] }));
    expect(screen.queryByRole('button', { name: 'KART' })).toBeNull();
    expect(screen.getByRole('button', { name: 'IBAN' })).toBeTruthy();
  });

  it('RK5 okunamayan ve boş öneri listesi söylenir; seçim yapılınca kalkar', async () => {
    const yaz = (q: string) => fireEvent.change(kutu(), { target: { value: q } });
    const durum = () => screen.queryByRole('status')?.textContent;
    api.apps
      .mockResolvedValueOnce({ ok: false, message: 'Envanter kapalı.' })
      .mockRejectedValueOnce(new Error('ağ yok'))
      .mockResolvedValueOnce({ ok: true, apps: [] });
    yaz('KART');
    await waitFor(() => expect(durum()).toBe('Uygulama listesi okunamadı: Envanter kapalı.'));
    yaz('KARTX');
    expect(durum()).toBeUndefined(); // sebep yalnız yazılan ada aittir
    await waitFor(() => expect(durum()).toBe('Uygulama listesi okunamadı: ağ yok'));
    yaz('YOKBU');
    await waitFor(() => expect(durum()).toBe('Bu adla uygulama bulunamadı.'));
    yaz('Y');
    expect(durum()).toBeUndefined();
    api.discover.mockResolvedValue(kesif('IBAN'));
    await sec('IBAN');
    expect(durum()).toBeUndefined();
    const aramalar = api.apps.mock.calls.length;
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    expect(api.apps).toHaveBeenCalledTimes(aramalar); // seçilen ad yeniden aranmaz
  });
});
