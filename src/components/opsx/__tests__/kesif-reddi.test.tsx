// OpsX keşif adımları: durum isteğinin reddi "iş sürüyor" değildir.
//   KR1 biten işin yanıtı döner; süren iş ve kısa kesinti keşfi düşürmez
//   KR2 art arda okunamayan durum, sunucunun sebebiyle reddedilir; araya giren okuma sayacı sıfırlar
//   KR3 ekran kapandıysa sonuç yazılmaz ve yeni istek gitmez
//   KR4 üç adım da sebebi ve "Tekrar dene"yi gösterir, "yükleniyor"da kalmaz
//   KR5 biten iş liste döndürmediyse sebebi yazılır
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  discoverLegacyJvms: vi.fn(),
  legacyJvmStatus: vi.fn(),
  discoverLegacyServerConfigs: vi.fn(),
  legacyServerConfigStatus: vi.fn(),
  discoverOcpPods: vi.fn(),
  ocpPodsStatus: vi.fn()
}));
vi.mock('@/api/opsxApi', async (orijinal) => ({ ...((await orijinal()) as object), opsxApi: api }));

import { kesifSonucu } from '../kesifSonucu';
import LegacyJvmSelectStep from '../steps/LegacyJvmSelectStep';
import ServerConfigSelectStep from '../steps/ServerConfigSelectStep';
import OcpPodSelectStep from '../steps/OcpPodSelectStep';

const RED = { ok: false, message: 'İş sahipliği doğrulanamadı.' };
const SURUYOR = { ok: true, status: 'running' };
const acik = () => true;

beforeEach(() => {
  vi.useFakeTimers();
  Object.values(api).forEach((f) => f.mockReset());
});
afterEach(() => vi.useRealTimers());

/** Yoklamayı sahte saatle sonuna kadar yürütür. */
async function bitir<T>(istek: Promise<T>): Promise<T | string> {
  const sonuc = istek.catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(60_000);
  return sonuc;
}

describe('kesifSonucu', () => {
  it('KR1 süren iş ve kısa kesinti keşfi düşürmez; biten işin yanıtı döner', async () => {
    const oku = vi
      .fn()
      .mockResolvedValueOnce(SURUYOR)
      .mockRejectedValueOnce(new Error('ağ yok'))
      .mockResolvedValueOnce(RED)
      .mockResolvedValueOnce({ status: 'failed', message: 'erişilemedi' });
    expect(await bitir(kesifSonucu(oku, acik))).toEqual({
      status: 'failed',
      message: 'erişilemedi'
    });
    expect(oku).toHaveBeenCalledTimes(4);
  });

  it('KR2 art arda beş okunamayan durum sebebiyle reddedilir; araya giren okuma sayacı sıfırlar', async () => {
    const hep = vi.fn().mockResolvedValue(RED);
    expect(await bitir(kesifSonucu(hep, acik))).toBe('İş sahipliği doğrulanamadı.');
    expect(hep).toHaveBeenCalledTimes(5);

    const durumsuz = vi.fn().mockResolvedValue({ ok: true });
    expect(await bitir(kesifSonucu(durumsuz, acik))).toBe('Keşif işinin durumu okunamadı.');

    const arada = vi.fn().mockResolvedValue(RED);
    for (const y of [RED, RED, RED, RED, SURUYOR, RED, RED, RED, RED]) {
      arada.mockResolvedValueOnce(y);
    }
    arada.mockResolvedValueOnce({ ok: true, status: 'successful' });
    expect(await bitir(kesifSonucu(arada, acik))).toEqual({ ok: true, status: 'successful' });
  });

  it('KR3 ekran kapandıysa sonuç yazılmaz ve yeni istek gitmez', async () => {
    let canli = true;
    const oku = vi.fn(async () => {
      canli = false;
      return { ok: true, status: 'successful' };
    });
    expect(await bitir(kesifSonucu(oku, () => canli))).toBeNull();
    expect(await bitir(kesifSonucu(oku, () => canli))).toBeNull();
    expect(oku).toHaveBeenCalledTimes(1);
  });
});

const JVM = { application: 'app1', hosts: ['HOST1'], hostMajors: ['7'], onSubmit: () => {} };
const ADIMLAR = [
  {
    ad: 'JVM (dump)',
    baslat: api.discoverLegacyJvms,
    durum: api.legacyJvmStatus,
    ui: () => <LegacyJvmSelectStep {...JVM} />
  },
  {
    ad: 'server-config (restart)',
    baslat: api.discoverLegacyServerConfigs,
    durum: api.legacyServerConfigStatus,
    ui: () => <ServerConfigSelectStep {...JVM} operation="restart" />
  },
  {
    ad: 'pod',
    baslat: api.discoverOcpPods,
    durum: api.ocpPodsStatus,
    ui: () => (
      <OcpPodSelectStep
        env="PROD"
        tenant="ark"
        pairs={[{ namespace: 'ornek-prod', application: 'ornek' }]}
        dumpType="threaddump"
        onSubmit={() => {}}
      />
    )
  }
];

describe('Keşif adımları', () => {
  it.each(ADIMLAR)('KR4 $ad: reddedilen durum sebebiyle yazılır, yeniden denenir', async (a) => {
    a.baslat.mockResolvedValue({ ok: true, jobId: 7, awxServerId: 2 });
    a.durum.mockResolvedValue(RED);
    render(a.ui());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(a.durum).toHaveBeenCalledWith(2, 7);
    expect(screen.getByText('İş sahipliği doğrulanamadı.')).toBeTruthy();
    const deneme = a.durum.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(a.durum).toHaveBeenCalledTimes(deneme);
    fireEvent.click(screen.getByText('Tekrar dene'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(a.baslat).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('İş sahipliği doğrulanamadı.')).toBeNull();
  });

  it.each(ADIMLAR)('KR5 $ad: liste döndürmeden biten iş sebebiyle yazılır', async (a) => {
    a.baslat.mockResolvedValue({ ok: true, jobId: 7, awxServerId: 2 });
    a.durum.mockResolvedValue({ ok: true, status: 'failed', message: 'Hedefe erişilemedi.' });
    render(a.ui());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.getByText('Hedefe erişilemedi.')).toBeTruthy();
    expect(screen.getByText('Tekrar dene')).toBeTruthy();
  });
});
