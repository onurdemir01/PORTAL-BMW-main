// src/components/admin/__tests__/AwxSunucuYonetimi.test.tsx — Admin > Ansible: AWX sunucusunu
// devre dışı bırak / etkinleştir (2026-10-26, AWX 1 kapatma).
//   AU1 liste: etkin / devre dışı; DB ile çalışan Portal ayrışırsa söylenir
//   AU2 bitmesi gereken iş varsa onay düğmesi kilitli, neden yazılı
//   AU3 temiz özet: onay -> enabled:false gider, liste ve sağlık yenilenir
//   AU4 sunucu 409 + güncel özet dönerse panel güncellenir, kapatıldı denmez
//   AU5 etkinleştirme onay ister; vazgeçilirse istek gitmez
//   AU6 bölüm Admin > Ansible sekmesine bağlı
//   AU7 geç gelen özet kapanan bölümü açmaz, başka sunucunun bölümünün yerine geçmez
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const api = vi.hoisted(() => ({
  awxSunucuYonetim: vi.fn(),
  awxSunucuBagimlilik: vi.fn(),
  awxSunucuDurum: vi.fn()
}));
vi.mock('@/api/ansibleApi', () => ({ ansibleApi: api }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));
import AwxSunucuYonetimi from '../tabs/AwxSunucuYonetimi';
import { ertelenen } from '@/test/ertelenen';

const M1 = {
  no: 1,
  name: 'awx1',
  url: 'https://awx1.fwsirket.invalid',
  enabled: true,
  lastStatus: 'ok',
  lastCheckedAt: null,
  bellekte: true
};
const M2 = {
  no: 2,
  name: 'awx2',
  url: 'https://awx2.fwsirket.invalid',
  enabled: true,
  lastStatus: 'ok',
  lastCheckedAt: null,
  bellekte: true
};
const TEMIZ = { serverNo: 1, engeller: [], uyarilar: [], okunamayan: [], kapatilabilir: true };

describe('AWX sunucu yönetimi', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    toast.error.mockReset();
    toast.success.mockReset();
    api.awxSunucuYonetim.mockResolvedValue({ ok: true, servers: [M1, M2] });
  });

  it('AU1 liste ve ayrışma notu', async () => {
    api.awxSunucuYonetim.mockResolvedValue({
      ok: true,
      servers: [{ ...M1, enabled: false, bellekte: true }, M2]
    });
    render(<AwxSunucuYonetimi />);
    const s1 = await screen.findByTestId('awx-sunucu-1');
    expect(within(s1).getByText('Devre dışı')).toBeInTheDocument();
    expect(within(s1).getByText(/hâlâ kullanıyor/)).toBeInTheDocument();
    expect(within(screen.getByTestId('awx-sunucu-2')).getByText('Etkin')).toBeInTheDocument();
  });

  it('AU2 engel varsa onay kilitli', async () => {
    api.awxSunucuBagimlilik.mockResolvedValue({
      ok: true,
      ozet: {
        ...TEMIZ,
        kapatilabilir: false,
        engeller: [
          { anahtar: 'oco', baslik: 'OCO zamanlanmış başlatma', adet: 2, ipucu: 'iptal edin' }
        ]
      }
    });
    render(<AwxSunucuYonetimi />);
    fireEvent.click(
      within(await screen.findByTestId('awx-sunucu-1')).getByRole('button', {
        name: /Devre dışı bırak/
      })
    );
    const panel = await screen.findByTestId('awx-bagimlilik');
    expect(await within(panel).findByText(/OCO zamanlanmış başlatma/)).toBeInTheDocument();
    expect(within(panel).getByText(/bitmeden devre dışı bırakılamaz/)).toBeInTheDocument();
    expect(within(panel).getByTestId('awx-kapat-onay')).toBeDisabled();
    expect(api.awxSunucuDurum).not.toHaveBeenCalled();
  });

  it('AU3 temiz özet: onay -> kapatılır, yenilenir', async () => {
    api.awxSunucuBagimlilik.mockResolvedValue({
      ok: true,
      ozet: {
        ...TEMIZ,
        uyarilar: [
          {
            anahtar: 'ss',
            baslik: 'Bu sunucuya bağlı Self Servis servisi',
            adet: 1,
            ornekler: ['RVP'],
            ipucu: 'x'
          }
        ]
      }
    });
    api.awxSunucuDurum.mockResolvedValue({
      ok: true,
      yuklendi: true,
      message: 'AWX #1 (awx1) devre dışı bırakıldı.'
    });
    const degisti = vi.fn();
    render(<AwxSunucuYonetimi onDegisti={degisti} />);
    fireEvent.click(
      within(await screen.findByTestId('awx-sunucu-1')).getByRole('button', {
        name: /Devre dışı bırak/
      })
    );
    const onay = await screen.findByTestId('awx-kapat-onay');
    await waitFor(() => expect(onay).toBeEnabled());
    expect(screen.getByText(/RVP/)).toBeInTheDocument();
    fireEvent.click(onay);
    await waitFor(() => expect(api.awxSunucuDurum).toHaveBeenCalledWith(1, false));
    await waitFor(() => expect(degisti).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('AWX #1 (awx1) devre dışı bırakıldı.');
    expect(api.awxSunucuYonetim).toHaveBeenCalledTimes(2);
  });

  it('AU4 sunucu 409 + özet: panel güncellenir', async () => {
    api.awxSunucuBagimlilik.mockResolvedValue({ ok: true, ozet: TEMIZ });
    api.awxSunucuDurum.mockResolvedValue({
      ok: false,
      message: 'Önce bitmesi gereken işler var.',
      ozet: {
        ...TEMIZ,
        kapatilabilir: false,
        engeller: [
          { anahtar: 'smart', baslik: 'Onay bekleyen Smart bileti', adet: 1, ipucu: 'bekleyin' }
        ]
      }
    });
    const degisti = vi.fn();
    render(<AwxSunucuYonetimi onDegisti={degisti} />);
    fireEvent.click(
      within(await screen.findByTestId('awx-sunucu-1')).getByRole('button', {
        name: /Devre dışı bırak/
      })
    );
    const onay = await screen.findByTestId('awx-kapat-onay');
    await waitFor(() => expect(onay).toBeEnabled());
    fireEvent.click(onay);
    expect(await screen.findByText(/Onay bekleyen Smart bileti/)).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('Önce bitmesi gereken işler var.');
    expect(toast.success).not.toHaveBeenCalled();
    expect(degisti).not.toHaveBeenCalled();
  });

  it('AU5 etkinleştirme onay ister', async () => {
    api.awxSunucuYonetim.mockResolvedValue({
      ok: true,
      servers: [{ ...M1, enabled: false, bellekte: false }, M2]
    });
    render(<AwxSunucuYonetimi />);
    fireEvent.click(
      within(await screen.findByTestId('awx-sunucu-1')).getByRole('button', {
        name: /Etkinleştir/
      })
    );
    // Portal ici onay penceresi (2026-11-08): Iptal -> istek yok.
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'İptal' })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.awxSunucuDurum).not.toHaveBeenCalled();
    api.awxSunucuDurum.mockResolvedValue({ ok: true, yuklendi: true, message: 'ok' });
    fireEvent.click(
      within(screen.getByTestId('awx-sunucu-1')).getByRole('button', { name: /Etkinleştir/ })
    );
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Etkinleştir' })
    );
    await waitFor(() => expect(api.awxSunucuDurum).toHaveBeenCalledWith(1, true));
  });

  it('AU7 geç gelen özet kapanan bölümü açmaz, başka sunucununkinin yerine geçmez', async () => {
    const bekleyen = [ertelenen(), ertelenen(), ertelenen()];
    let sira = 0;
    api.awxSunucuBagimlilik.mockImplementation(() => bekleyen[sira++].soz);
    render(<AwxSunucuYonetimi />);
    const dugme = async (no: number) =>
      within(await screen.findByTestId(`awx-sunucu-${no}`)).getByRole('button', {
        name: /Devre dışı bırak…/
      });
    const yanitla = (i: number) =>
      act(async () => {
        bekleyen[i].coz({ ok: true, ozet: TEMIZ });
        await bekleyen[i].soz;
      });
    // Açılıp kapatıldı: yanıt sonradan gelir.
    fireEvent.click(await dugme(1));
    fireEvent.click(await dugme(1));
    await yanitla(0);
    expect(screen.queryByTestId('awx-bagimlilik')).toBeNull();
    // 1 açıldı, sonra 2: 1'in yanıtı 2'nin bölümünü kapatmaz.
    fireEvent.click(await dugme(1));
    fireEvent.click(await dugme(2));
    await yanitla(1);
    expect((await dugme(2)).getAttribute('aria-expanded')).toBe('true');
    expect((await dugme(1)).getAttribute('aria-expanded')).toBe('false');
    await yanitla(2);
    expect(within(screen.getByTestId('awx-sunucu-2')).getByTestId('awx-kapat-onay')).toBeEnabled();
  });

  it('AU6 Admin > Ansible sekmesi bölümü gösterir ve değişince sağlığı yeniler (kaynak)', () => {
    const s = readFileSync(join(__dirname, '..', 'tabs', 'AnsibleConfigTab.tsx'), 'utf8');
    expect(s).toMatch(/<AwxSunucuYonetimi onDegisti=\{reload\} \/>/);
  });
});
