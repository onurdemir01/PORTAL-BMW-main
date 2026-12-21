// src/components/admin/__tests__/AwxKimlikPaneli.test.tsx — AWX sunucusunun token alanı (2026-12-21).
//   AK1 şifreyle bağlanan sunucu: durum yazılı, şifre silme düğmesi token kaydedilmeden yok
//   AK2 token kaydedilir, alan boşalır, liste yenilenir; hata panelde görünür
//   AK3 şifre silme onay ister; ölçülemeyen yazma izni ikinci onayı sorar
//   AK4 reddedilen token ve eksik şifreleme anahtarı uyarısı
//   AK6-AK7 token kaydederken şifreyi de sil seçeneği
//   AK5 panel AWX sunucu satırına bağlı
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

const api = vi.hoisted(() => ({
  awxSunucuYonetim: vi.fn(),
  awxTokenKaydet: vi.fn(),
  awxTokenKaldir: vi.fn(),
  awxSifreSil: vi.fn()
}));
vi.mock('@/api/ansibleApi', () => ({ ansibleApi: api }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));
import AwxKimlikPaneli from '../tabs/AwxKimlikPaneli';
import AwxSunucuYonetimi from '../tabs/AwxSunucuYonetimi';

const SIFRELI = {
  token: 'sifreli' as const,
  kullanilan: 'token' as const,
  kullanici: 'svc',
  sifreTabloda: true,
  sifreEnvde: false,
  tokenReddi: null
};
const SIFREYLE = { ...SIFRELI, token: 'yok' as const, kullanilan: 'sifre' as const };
const degisti = vi.fn(async () => {});
const ciz = (kimlik: React.ComponentProps<typeof AwxKimlikPaneli>['kimlik'], hazir = true) =>
  render(
    <AwxKimlikPaneli
      no={2}
      ad="Maestro"
      kimlik={kimlik}
      sifrelemeHazir={hazir}
      onDegisti={degisti}
    />
  );
const dugme = (name: RegExp) => screen.getByRole('button', { name });
const alan = () => screen.getByLabelText("#2 Maestro token'ı");

describe('AWX kimlik paneli', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    toast.success.mockReset();
    degisti.mockClear();
  });

  it('AK1 şifreyle bağlanan sunucu', () => {
    ciz(SIFREYLE);
    expect(screen.getByText(/kullanıcı adı ve şifreyle bağlanıyor/)).toBeInTheDocument();
    expect(screen.getByText(/önce token kaydedin/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Şifreyi tablodan sil/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /kaldır/ })).toBeNull();
    expect(dugme(/Doğrula ve kaydet/)).toBeDisabled();
    expect(alan()).toHaveAttribute('type', 'password');
  });

  it('AK2 kaydet: hata panelde, başarıda alan boşalır', async () => {
    api.awxTokenKaydet.mockResolvedValueOnce({ ok: false, message: 'Token geçersiz (AWX 401).' });
    ciz(SIFREYLE);
    fireEvent.change(alan(), { target: { value: ' abc ' } });
    fireEvent.click(dugme(/Doğrula ve kaydet/));
    expect(await screen.findByRole('alert')).toHaveTextContent('Token geçersiz');
    expect(degisti).not.toHaveBeenCalled();
    api.awxTokenKaydet.mockResolvedValueOnce({ ok: true, message: 'Kaydedildi' });
    fireEvent.click(dugme(/Doğrula ve kaydet/));
    await waitFor(() => expect(degisti).toHaveBeenCalledTimes(1));
    expect(api.awxTokenKaydet).toHaveBeenLastCalledWith(2, 'abc', false);
    expect(alan()).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('AK6 kaydederken şifreyi de sil: seçim gider, silinemezse neden yazılır', async () => {
    api.awxTokenKaydet.mockResolvedValue({
      ok: true,
      message: 'Kaydedildi',
      sifreSilindi: false,
      sifreMesaji: 'Şifre silinmedi: yazma izni ölçülemedi.'
    });
    ciz(SIFREYLE);
    fireEvent.change(alan(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /şifreyi tablodan sil/ }));
    fireEvent.click(dugme(/Doğrula ve kaydet/));
    expect(await screen.findByRole('alert')).toHaveTextContent('Şifre silinmedi');
    expect(api.awxTokenKaydet).toHaveBeenCalledWith(2, 'abc', true);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('AK7 tabloda şifre yoksa seçenek yok', () => {
    ciz({ ...SIFRELI, sifreTabloda: false });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('AK3 şifre silme onayları', async () => {
    ciz(SIFRELI);
    fireEvent.click(dugme(/Şifreyi tablodan sil/));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'İptal' })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.awxSifreSil).not.toHaveBeenCalled();

    api.awxSifreSil
      .mockResolvedValueOnce({ ok: false, onayGerekli: true, message: 'Token başka hesabın' })
      .mockResolvedValueOnce({ ok: true, message: 'Silindi' });
    fireEvent.click(dugme(/Şifreyi tablodan sil/));
    fireEvent.click(await screen.findByRole('button', { name: 'Şifreyi sil' }));
    const ikinci = await screen.findByRole('button', { name: 'Yine de sil' });
    expect(screen.getByRole('dialog')).toHaveTextContent('Token başka hesabın');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Yazma izni');
    fireEvent.click(ikinci);
    await waitFor(() => expect(degisti).toHaveBeenCalled());
    expect(api.awxSifreSil.mock.calls).toEqual([
      [2, false],
      [2, true]
    ]);
  });

  it('AK4 uyarılar', () => {
    ciz({ ...SIFRELI, tokenReddi: '2026-12-21T09:00:00Z', sifreEnvde: true }, false);
    expect(screen.getByRole('alert')).toHaveTextContent(/reddetti/);
    expect(screen.getByText(/AWX_2_PASSWORD/)).toBeInTheDocument();
    expect(screen.getByText(/ENV_OVERRIDES_ENCRYPTION_KEY/)).toBeInTheDocument();
    expect(alan()).toBeDisabled();
  });

  it('AK5 panel sunucu satırında, token kaldırma onaylı', async () => {
    const s = {
      no: 2,
      name: 'Maestro',
      url: 'https://awx.example.corp',
      enabled: true,
      lastStatus: 'ok',
      lastCheckedAt: null,
      bellekte: true,
      kimlik: SIFRELI
    };
    api.awxSunucuYonetim.mockResolvedValue({ ok: true, sifrelemeHazir: true, servers: [s] });
    api.awxTokenKaldir.mockResolvedValue({ ok: true, message: 'Kaldırıldı' });
    render(<AwxSunucuYonetimi />);
    const satir = await screen.findByTestId('awx-sunucu-2');
    fireEvent.click(within(satir).getByRole('button', { name: "Token'ı kaldır" }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: "Token'ı kaldır" }));
    await waitFor(() => expect(api.awxTokenKaldir).toHaveBeenCalledWith(2));
    await waitFor(() => expect(api.awxSunucuYonetim).toHaveBeenCalledTimes(2));
  });
});
