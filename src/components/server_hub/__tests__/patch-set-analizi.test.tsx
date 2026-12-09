// src/components/server_hub/__tests__/patch-set-analizi.test.tsx — Reboot Kontrolü › Patch Set Analizi.
//   PS1 liste + snapshot kaynağı → API; özet, risk rozetleri, manuel not, ideal dağılım
//   PS2 risk süzgeci ve CSV
//   PS3 sunucu reddi (424 / 400) metni gösterilir, tablo yok
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ patchAnalizi: vi.fn() }));
const csv = vi.hoisted(() => vi.fn());
vi.mock('@/api/rebootCheckApi', async (orig) => ({
  ...(await orig<typeof import('@/api/rebootCheckApi')>()),
  rebootCheckApi: api
}));
vi.mock('@/utils/csv', async (orig) => ({
  ...(await orig<typeof import('@/utils/csv')>()),
  downloadCsv: csv
}));
vi.mock('@/hooks/useToast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import PatchSetAnalizi from '@/components/server_hub/PatchSetAnalizi';
import type { RcKayit } from '@/api/rebootCheckApi';

const KAYIT = {
  id: 9,
  hosts: ['AP3', 'WEB3'],
  not: 'Aralık patch',
  durum: 'once_hazir',
  olusturan: 'adm',
  olusturuldu: '2026-12-08T10:00:00.000Z',
  once: { jobId: 1, serverId: 1, at: null }
} as unknown as RcKayit;

const SONUC = {
  ok: true,
  bulgular: [
    {
      uygulama: 'X',
      sunucular: ['AP1', 'AP2'],
      patchSet: 'Set 1',
      tip: 'YEDEKLI_APP_AYNI_SET',
      risk: 'CRITICAL',
      aciklama: 'Aynı patch set içinde 2 yedekli App sunucusu',
      snapshot: 'AP1: snapshot alındı',
      aksiyon: "Yedekli App sunucularını farklı patch set'lere dağıtın.",
      manuel: false
    },
    {
      uygulama: 'Z',
      sunucular: ['AP4'],
      patchSet: 'Set 2',
      tip: 'WEB_BAGIMLILIGI_EKSIK',
      risk: 'WARNING',
      aciklama: 'Web ilişkisi bulunamadı',
      snapshot: 'AP4: snapshot alındı',
      aksiyon: 'Elle doğrulayın.',
      manuel: true
    }
  ],
  idealDagilim: [
    { uygulama: 'X', set: 'Set 1', sunucu: 'AP1', rol: 'Application' },
    { uygulama: 'X', set: 'Set 1', sunucu: 'WEB1', rol: 'Web' }
  ],
  ozet: {
    uygulama: 2,
    sunucu: 3,
    critical: 1,
    warning: 1,
    info: 0,
    manuel: 1,
    gecersizSatir: 0,
    kesildi: false
  },
  kayit: { id: 9, status: 'once_hazir', createdAt: null }
};

beforeEach(() => {
  vi.clearAllMocks();
  api.patchAnalizi.mockResolvedValue(SONUC);
});

async function calistir() {
  render(<PatchSetAnalizi kayitlar={[KAYIT]} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Patch set listesi' }), {
    target: { value: 'AP1;Set 1\nAP2;Set 1' }
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Snapshot kaynağı' }), {
    target: { value: '9' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Analiz et' }));
  return screen.findByTestId('patch-analizi-sonuc');
}

describe('Patch Set Analizi', () => {
  it('PS1 listeyi ve kaydı gönderir; özet, risk, manuel, ideal dağılım', async () => {
    const sonuc = await calistir();
    expect(api.patchAnalizi).toHaveBeenCalledWith('AP1;Set 1\nAP2;Set 1', 9);
    expect(sonuc).toHaveTextContent('1 CRITICAL');
    expect(sonuc).toHaveTextContent('snapshot: Reboot Kontrolü #9');
    const tablo = within(sonuc).getAllByRole('table')[0];
    expect(within(tablo).getByText('YEDEKLI_APP_AYNI_SET')).toBeInTheDocument();
    expect(within(tablo).getByText('(manuel kontrol)')).toBeInTheDocument();
    expect(sonuc).toHaveTextContent('İdeal patch dağılımı');
    expect(
      screen.getByRole('option', { name: /#9 · .* · 2 sunucu · Aralık patch/ })
    ).toBeInTheDocument();
  });

  it('PS2 risk süzgeci ve CSV', async () => {
    const sonuc = await calistir();
    fireEvent.click(within(sonuc).getByRole('button', { name: 'WARNING' }));
    const tablo = within(sonuc).getAllByRole('table')[0];
    expect(within(tablo).queryByText('YEDEKLI_APP_AYNI_SET')).toBeNull();
    expect(within(tablo).getByText('WEB_BAGIMLILIGI_EKSIK')).toBeInTheDocument();
    fireEvent.click(within(sonuc).getByRole('button', { name: 'CSV' }));
    expect(csv).toHaveBeenCalledTimes(1);
    const [, baslik, satirlar] = csv.mock.calls[0];
    expect(baslik).toContain('Snapshot uygunluğu');
    expect(satirlar).toHaveLength(2);
  });

  it('PS3 sunucu reddi metni gösterilir, tablo yok', async () => {
    api.patchAnalizi.mockResolvedValue({
      ok: false,
      message: 'Server Hub ilişki grafiği okunamadı'
    });
    render(<PatchSetAnalizi kayitlar={[]} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Patch set listesi' }), {
      target: { value: 'AP1;S1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Analiz et' }));
    await waitFor(() =>
      expect(screen.getByText('Server Hub ilişki grafiği okunamadı')).toBeInTheDocument()
    );
    expect(screen.queryByTestId('patch-analizi-sonuc')).toBeNull();
    expect(api.patchAnalizi).toHaveBeenCalledWith('AP1;S1', null);
  });
});
