// @vitest-environment jsdom
// Uygulama araması (Application Hub ve Dashboard):
//   AK1 yanıt gelmeden "bulunamadı" denmez; yazılan metnin yanıtı gelince denir
//   AK2 önceki aramanın listesi görünür kalır ama Enter onu seçmez; geç gelen yanıt yazılmaz
//   AK3 arama düşerse sebep + "Tekrar dene"; "bulunamadı" denmez
//   AK4 bir envanter okunamadıysa "hiçbir yerde yok" denmez, hangisinin okunamadığı yazar
//   AK4b yeni metin aranırken önceki aramanın hatası ve "okunamadı" notu kalmaz
//   AK5 iki harften kısa metin aranmaz; ok tuşları + Enter seçer
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({ ara: vi.fn() }));
vi.mock('@/api/appHubApi', () => ({ appHubApi: api }));

import AramaKutusu from '../AramaKutusu';

const YOK = 'Bu adla JBoss, WebSphere ya da OpenShift uygulaması bulunamadı.';
const sonuc = (...adlar: string[]) => ({
  ok: true,
  sonuclar: adlar.map((ad) => ({ tip: 'jboss', ad, ozet: '1 sunucu' })),
  okunamayan: []
});
const onSec = vi.fn();
const kutu = () => screen.getByRole('combobox', { name: 'Uygulama adı' });
const yaz = (q: string) => fireEvent.change(kutu(), { target: { value: q } });
const enter = () => fireEvent.keyDown(kutu(), { key: 'Enter' });
const arandi = (q: string) => waitFor(() => expect(api.ara).toHaveBeenLastCalledWith(q));

beforeEach(() => {
  api.ara.mockReset();
  onSec.mockReset();
  render(<AramaKutusu ilk="" onSec={onSec} buyuk />);
});

describe('Uygulama araması', () => {
  it('AK1 yanıt gelmeden "bulunamadı" denmez', async () => {
    const yolda = ertelenen();
    api.ara.mockReturnValueOnce(yolda.soz);
    yaz('kart');
    expect(screen.getByText('Aranıyor…')).toBeTruthy();
    await arandi('kart');
    expect(screen.queryByText(YOK)).toBeNull();
    await act(async () => yolda.coz(sonuc()));
    expect(screen.getByText(YOK)).toBeTruthy();
    expect(screen.queryByText('Aranıyor…')).toBeNull();
  });

  it('AK2 önceki aramanın listesi Enter ile seçilmez; geç gelen yanıt yazılmaz', async () => {
    api.ara.mockResolvedValueOnce(sonuc('KART-A'));
    yaz('kart');
    expect(await screen.findByRole('option', { name: /KART-A/ })).toBeTruthy();
    const eski = ertelenen();
    const yeni = ertelenen();
    api.ara.mockReturnValueOnce(eski.soz).mockReturnValueOnce(yeni.soz);
    yaz('mobil');
    enter();
    expect(onSec).not.toHaveBeenCalled();
    await arandi('mobil');
    yaz('swift');
    await arandi('swift');
    await act(async () => yeni.coz(sonuc('SWIFT-A')));
    await act(async () => eski.coz(sonuc('MOBIL-A')));
    expect(screen.queryByRole('option', { name: /MOBIL-A/ })).toBeNull();
    enter();
    expect(onSec).toHaveBeenCalledWith(expect.objectContaining({ ad: 'SWIFT-A' }));
  });

  it('AK3 arama düşerse sebep ve "Tekrar dene" görünür', async () => {
    api.ara.mockRejectedValueOnce(new Error('Envanter kapalı.'));
    yaz('kart');
    const hata = await screen.findByTestId('uygulama-arama-hatasi');
    expect(hata.textContent).toMatch(/okunamadı.*Envanter kapalı\./);
    expect(screen.queryByText(YOK)).toBeNull();
    api.ara.mockResolvedValueOnce(sonuc('KART-A'));
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(screen.getByText('Aranıyor…')).toBeTruthy();
    expect(await screen.findByRole('option', { name: /KART-A/ })).toBeTruthy();
    expect(screen.queryByTestId('uygulama-arama-hatasi')).toBeNull();
  });

  it('AK4 okunamayan envanter varken "hiçbir yerde yok" denmez', async () => {
    api.ara.mockResolvedValueOnce({
      ok: true,
      sonuclar: [],
      okunamayan: [{ tip: 'ocp', hata: 'zaman aşımı' }]
    });
    yaz('kart');
    expect(
      await screen.findByText('Okunabilen envanterlerde bu adla uygulama bulunamadı.')
    ).toBeTruthy();
    expect(screen.getByText(/OpenShift envanteri okunamadı; sonuçlar eksik olabilir/)).toBeTruthy();
    expect(screen.queryByText(YOK)).toBeNull();
  });

  it('AK4b yeni metin aranırken önceki aramanın hatası ve notu kalmaz', async () => {
    api.ara
      .mockRejectedValueOnce(new Error('Envanter kapalı.'))
      .mockResolvedValueOnce({ ...sonuc('KART-A'), okunamayan: [{ tip: 'ocp', hata: 'x' }] })
      .mockReturnValueOnce(ertelenen().soz);
    yaz('kar');
    await screen.findByTestId('uygulama-arama-hatasi');
    yaz('kart');
    expect(screen.queryByTestId('uygulama-arama-hatasi')).toBeNull();
    expect(screen.getByText('Aranıyor…')).toBeTruthy();
    expect(await screen.findByText(/sonuçlar eksik olabilir/)).toBeTruthy();
    yaz('mobil');
    expect(screen.queryByText(/sonuçlar eksik olabilir/)).toBeNull();
    expect(screen.getByText('Aranıyor…')).toBeTruthy();
  });

  it('AK5 kısa metin aranmaz; ok tuşları ve Enter seçer', async () => {
    yaz(' k ');
    await new Promise((r) => setTimeout(r, 300));
    expect(api.ara).not.toHaveBeenCalled();
    api.ara.mockResolvedValue(sonuc('KART-A', 'KART-B'));
    yaz('kart');
    await screen.findByRole('option', { name: /KART-B/ });
    fireEvent.keyDown(kutu(), { key: 'ArrowDown' });
    enter();
    expect(onSec).toHaveBeenCalledWith(expect.objectContaining({ ad: 'KART-B' }));
    expect((kutu() as HTMLInputElement).value).toBe('KART-B');
  });
});
