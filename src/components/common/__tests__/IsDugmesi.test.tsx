// @vitest-environment jsdom
// src/components/common/__tests__/IsDugmesi.test.tsx — iş başlatan düğme
//   ID1 aynı çizimde 5 basış tek başlatma; iş sürerken düğme kapalı ve "Taranıyor", "İzle" ayrı düğme
//   ID2 iş bitince yeniden basılır; başlatma hata verirse düğme açılır
//   ID3 başka anahtarın işi bu düğmeyi kapatmaz
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IsDugmesi } from '../IsDugmesi';
import { JobTrackerProvider, useJobTracker } from '@/contexts/JobTrackerContext';

let durum = 'running';
const baslat = vi.fn();

function Ekran({ isAnahtari = 'tara:a' }: Readonly<{ isAnahtari?: string }>) {
  const { addJob, jobs } = useJobTracker();
  return (
    <>
      <IsDugmesi
        anahtar="tara:a"
        onBaslat={async () => {
          await baslat();
          addJob({
            title: 'Tarama #1',
            anahtar: isAnahtari,
            fetchStatus: async () => ({ status: durum, output: '' })
          });
        }}
      >
        Tara
      </IsDugmesi>
      <output>{jobs.some((j) => !j.minimized) ? 'acik' : 'kucuk'}</output>
    </>
  );
}
const ciz = (ui: React.ReactElement) => render(ui, { wrapper: JobTrackerProvider });
const dugme = (ad: string) => screen.getByRole('button', { name: ad }) as HTMLButtonElement;

beforeEach(() => {
  durum = 'running';
  baslat.mockReset().mockResolvedValue(undefined);
  sessionStorage.clear();
});

describe('IsDugmesi', () => {
  it('ID1/ID2 beş basış tek iş; sürerken kapalı, bitince açık', async () => {
    ciz(<Ekran />);
    const d = dugme('Tara');
    act(() => {
      for (let i = 0; i < 5; i += 1) {
        d.click();
      }
    });
    expect(baslat).toHaveBeenCalledTimes(1);
    expect(d.disabled).toBe(true);
    await screen.findByRole('button', { name: 'Taranıyor' });
    expect(dugme('Taranıyor').disabled).toBe(true);
    act(() => dugme('İzle').click());
    expect(screen.getByText('acik')).toBeTruthy();
    durum = 'successful';
    await screen.findByRole('button', { name: 'Tara' }, { timeout: 5000 });
    expect(dugme('Tara').disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'İzle' })).toBeNull();
  });

  it('ID3 başka anahtarın işi düğmeyi kapatmaz', async () => {
    ciz(<Ekran isAnahtari="tara:b" />);
    act(() => dugme('Tara').click());
    await waitFor(() => expect(dugme('Tara').disabled).toBe(false));
    expect(screen.queryByRole('button', { name: 'İzle' })).toBeNull();
  });
});
