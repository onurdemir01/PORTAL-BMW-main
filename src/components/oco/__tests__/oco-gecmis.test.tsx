// src/components/oco/__tests__/oco-gecmis.test.tsx — OCO ayrıntı: Portal DB geçmişi ve servis düşünce son senkron
// (2026-12-14). Kullanıcı: "bu kayıt hem hedeften sync olmalı hem de DB'de bir yeri olmalı".
//   OG1 Geçmiş sekmesi: sayı, alan adı, eski → yeni (durum takvim renginde çip, tarih biçimli); alt satırda ilk görülme
//   OG2 servis okunamadı: uyarı (servis hatası + son senkron), kaynak metni "son senkrondan"; "okunamadı" ≠ "yok"
//   OG3 DB'de kayıt yok / değişiklik yok ayrı söylenir
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/test-utils';
import OcoAyrintiSayfasi from '@/components/oco/OcoAyrintiSayfasi';
import { fmtDateTime } from '@/utils/datetime';

const kayit = {
  oco: 42,
  subject: 'Gece bakımı',
  explanation: '',
  statusText: 'Yönetici Onayı',
  statusCode: 2,
  impactText: 'Minör',
  processText: 'Normal',
  pcabRequired: false,
  plannedStart: '2099-01-02T10:00:00.000Z',
  plannedEnd: null,
  actualStart: null,
  actualEnd: null,
  openedAt: null,
  iliski: ['sorumlu']
};
const SENKRON = { ilkGorulme: '2099-01-01T08:00:00.000Z', sonGorulme: '2099-01-02T08:00:00.000Z' };
const GECMIS = [
  {
    alan: 'durum',
    eski: 'Sorumlu Grup Açma Onayı',
    yeni: 'Yönetici Onayı',
    zaman: '2099-01-02T08:00:00.000Z'
  },
  {
    alan: 'plan_bas',
    eski: '2099-01-01T10:00:00.000Z',
    yeni: '2099-01-02T10:00:00.000Z',
    zaman: '2099-01-02T07:00:00.000Z'
  }
];

function ac(yanit: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => yanit }))
  );
  return render(
    <Routes>
      <Route path="/oco-takvimi/:no" element={<OcoAyrintiSayfasi />} />
    </Routes>,
    { initialEntries: ['/oco-takvimi/42'] }
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('OCO ayrıntı geçmişi', () => {
  it('OG1 Geçmiş sekmesi: eski → yeni, durum çipi, biçimli tarih; ilk görülme', async () => {
    const yanit = { ok: true, kayit, alanlar: [], gecmis: GECMIS, senkron: SENKRON };
    ac({ ...yanit, fetchedAt: '2099-01-02T09:00:00.000Z' });
    await screen.findByRole('heading', { name: 'Gece bakımı' });
    expect(screen.getByText(/ilk görülme/).textContent).toContain(fmtDateTime(SENKRON.ilkGorulme));
    fireEvent.click(screen.getByRole('tab', { name: 'Geçmiş (2)' }));
    const liste = screen.getByTestId('oco-gecmis');
    const [durum, plan] = within(liste).getAllByRole('listitem');
    expect(within(durum).getByText('OCO durumu')).toBeTruthy();
    const eski = within(durum).getByText('Sorumlu Grup Açma Onayı');
    expect(eski.style.borderColor).toBe('var(--status-info)');
    expect(within(plan).getByText('Planlanan başlangıç')).toBeTruthy();
    expect(within(plan).getByText(fmtDateTime('2099-01-02T10:00:00.000Z'))).toBeTruthy();
  });

  it('OG2 servis okunamadı: uyarı, kaynak son senkron', async () => {
    const yanit = {
      ok: true,
      kaynak: 'db',
      servisHatasi: 'zaman aşımı',
      kayit,
      alanlar: [],
      gecmis: []
    };
    ac({ ...yanit, senkron: SENKRON, fetchedAt: SENKRON.sonGorulme });
    const uyari = await screen.findByTestId('oco-db-yedegi');
    expect(uyari.getAttribute('role')).toBe('status');
    expect(uyari.textContent).toContain('zaman aşımı');
    expect(uyari.textContent).toContain(fmtDateTime(SENKRON.sonGorulme));
    expect(screen.getByText(/son senkrondan/)).toBeTruthy();
    expect(screen.queryByText(/itibarıyla OCO servisinden/)).toBeNull();
  });

  it('OG3 DB kaydı yok ile değişiklik yok ayrı', async () => {
    const { unmount } = ac({ ok: true, kayit, alanlar: [], gecmis: [], senkron: null });
    await screen.findByRole('heading', { name: 'Gece bakımı' });
    fireEvent.click(screen.getByRole('tab', { name: 'Geçmiş (0)' }));
    expect(screen.getByTestId('oco-gecmis-yok')).toBeTruthy();
    unmount();
    ac({ ok: true, kayit, alanlar: [], gecmis: [], senkron: SENKRON });
    await screen.findByRole('heading', { name: 'Gece bakımı' });
    fireEvent.click(screen.getByRole('tab', { name: 'Geçmiş (0)' }));
    expect(screen.getByTestId('oco-gecmis-bos').textContent).toContain(
      fmtDateTime(SENKRON.ilkGorulme)
    );
  });
});
