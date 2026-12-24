// src/components/admin/__tests__/zamanlama-iptali.test.tsx — Admin > Zamanlanmış İşler iptali.
//   ZI1 onay bekleyen kayıtta onay penceresi bağlı Smart talebinin de kapanacağını söyler; sonuç notu gösterilir
//   ZI2 AWX'e zamanlanmış kayıtta Smart cümlesi yok; vazgeçilirse istek gitmez; sunucunun ret sebebi gösterilir
//   ZI4 süzgeç değişince önceki süzgecin geç gelen listesi ve hatası yazılmaz
//   ZI3 iptal düğmesi açık kayıtların hepsinde var (tetiklenirken takılan dahil), sonuçlanmışlarda yok
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({ ocoScheduledAll: vi.fn(), ocoScheduledAdminCancel: vi.fn() }));
vi.mock('@/api/ansibleApi', () => ({ ansibleApi: api }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));
import OcoSchedulesPanel from '../tabs/OcoSchedulesPanel';

const kayit = (ek: Record<string, unknown>) => ({
  id: 5,
  username: 'ornekkisi',
  ocoNumber: '22500001',
  ocoSubject: 'Kesinti',
  runAt: '2099-12-01T22:00:00Z',
  windowEnd: '2099-12-02T02:00:00Z',
  status: 'PENDING_APPROVAL',
  awxJobId: null,
  awxScheduleId: null,
  errorMessage: null,
  awxServerId: 1,
  awxTemplateId: 41,
  module: 'Self Service',
  templateName: 'Servis yeniden başlat',
  cancelledBy: null,
  cancelNote: null,
  createdAt: '2026-11-20T10:00:00Z',
  ...ek
});

beforeEach(() => {
  for (const f of [...Object.values(api), ...Object.values(toast)]) {
    f.mockReset();
  }
});

async function iptalPenceresi(ek: Record<string, unknown> = {}) {
  api.ocoScheduledAll.mockResolvedValue({ ok: true, total: 1, items: [kayit(ek)] });
  render(<OcoSchedulesPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'İptal et' }));
  return within(await screen.findByRole('dialog'));
}

describe('Zamanlanmış İşler listesi', () => {
  it.each(['veri', 'hata'])('ZI4 önceki süzgecin geç gelen yanıtı yazılmaz (%s)', async (tur) => {
    const liste = (templateName: string) => ({
      ok: true,
      total: 1,
      items: [kayit({ templateName })]
    });
    api.ocoScheduledAll.mockResolvedValueOnce(liste('ilk servis'));
    render(<OcoSchedulesPanel />);
    await screen.findByText(/ilk servis/);
    const eski = ertelenen();
    api.ocoScheduledAll.mockReturnValueOnce(eski.soz).mockResolvedValueOnce(liste('yeni servis'));
    const ara = screen.getByPlaceholderText('OCO numarası, konu veya servis ara…');
    fireEvent.change(ara, { target: { value: '2' } });
    await waitFor(() => expect(api.ocoScheduledAll).toHaveBeenCalledTimes(2));
    fireEvent.change(ara, { target: { value: '22' } });
    expect(await screen.findByText(/yeni servis/)).toBeInTheDocument();
    await act(async () =>
      tur === 'veri' ? eski.coz(liste('eski servis')) : eski.dusur(new Error('eski servis'))
    );
    expect(screen.queryByText(/eski servis/)).toBeNull();
    expect(screen.getByText(/yeni servis/)).toBeInTheDocument();
  });
});

describe('Zamanlanmış İşler iptali', () => {
  it('ZI1 onay bekleyen kayıt: Smart talebinin de kapanacağı söylenir, sonuç notu gösterilir', async () => {
    api.ocoScheduledAdminCancel.mockResolvedValue({
      ok: true,
      note: 'Smart talebi SM-1 iptal edildi'
    });
    const pencere = await iptalPenceresi();
    expect(pencere.getByText(/Bağlı Smart talebi de iptal edilecek/)).toBeInTheDocument();
    expect(pencere.getByText(/Smart ekranından kapatın/)).toBeInTheDocument();
    fireEvent.click(pencere.getByRole('button', { name: 'Zamanlamayı iptal et' }));
    await waitFor(() => expect(api.ocoScheduledAdminCancel).toHaveBeenCalledWith(5));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('İptal edildi — Smart talebi SM-1 iptal edildi')
    );
    expect(api.ocoScheduledAll).toHaveBeenCalledTimes(2);
  });

  it("ZI2 AWX'e zamanlanmış kayıt: Smart cümlesi yok, vazgeçince istek gitmez, ret sebebi gösterilir", async () => {
    api.ocoScheduledAdminCancel.mockResolvedValue({ ok: false, message: 'Smart onayı gelmiş' });
    let pencere = await iptalPenceresi({ status: 'AWX_SCHEDULED', awxScheduleId: 55 });
    expect(pencere.getByText(/AWX schedule #55/)).toBeInTheDocument();
    expect(pencere.queryByText(/Smart talebi/)).toBeNull();
    fireEvent.click(pencere.getByRole('button', { name: 'Zamanlamayı koru' }));
    expect(api.ocoScheduledAdminCancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'İptal et' }));
    pencere = within(await screen.findByRole('dialog'));
    fireEvent.click(pencere.getByRole('button', { name: 'Zamanlamayı iptal et' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Smart onayı gelmiş'));
    expect(api.ocoScheduledAll).toHaveBeenCalledTimes(1);
  });

  it('ZI3 iptal düğmesi açık kayıtlarda var, sonuçlanmışlarda yok', async () => {
    const durumlar = [
      'SCHEDULED',
      'AWX_SCHEDULED',
      'PENDING_APPROVAL',
      'LAUNCHING',
      'LAUNCHED',
      'FAILED',
      'CANCELLED',
      'EXPIRED'
    ];
    api.ocoScheduledAll.mockResolvedValue({
      ok: true,
      total: durumlar.length,
      items: durumlar.map((status, id) => kayit({ id, status, ocoSubject: `konu-${status}` }))
    });
    render(<OcoSchedulesPanel />);
    await screen.findAllByRole('button', { name: 'İptal et' });
    const dugmeli = screen
      .getAllByRole('row')
      .filter((r) => within(r).queryByRole('button', { name: 'İptal et' }))
      .map((r) =>
        within(r)
          .getByText(/^konu-/)
          .textContent?.replace('konu-', '')
      );
    expect(dugmeli).toEqual(durumlar.slice(0, 5));
  });
});
