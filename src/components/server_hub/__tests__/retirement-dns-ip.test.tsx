// @vitest-environment jsdom
// Retirement > DNS silme / IP iadesi: paylaşımı ölçülemeyen kayıt "silinecek" ya da "iade edilecek" gibi
// gösterilmez ve Smart'a yapıştırılacak metne girmez (kural sunucuda: server/retirement/dns-ip.cjs).
//   RD1 okunamayan kaynak bantta adıyla yazar; kopyalanan metinde yalnız ölçülmüş satırlar var
//   RD2 bütün kaynaklar okunduysa bant yoktur
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';

const api = vi.hoisted(() => ({ dnsIp: vi.fn() }));
vi.mock('@/api/retirementApi', async (orig) => ({
  ...(await orig<typeof import('@/api/retirementApi')>()),
  retirementApi: api
}));

import type { RtDnsIp } from '@/api/retirementApi';
import RetirementDnsIp, { smartMetni } from '@/components/server_hub/RetirementDnsIp';

const dns = (ad: string, durum: string, vip: string) => ({
  ad,
  vhostlar: [{ host: 'ORNGXP10', serverName: ad }],
  vip: [vip],
  cozumHata: null,
  paylasilan: [],
  tur: null,
  smartAkisi: null,
  durum
});
const vip = (ip: string, ad: string, durum: string, sebep: string | null = null) => ({
  ip,
  dnsler: [ad],
  durum,
  sebep
});
const web = (ip: string, host: string, durum: string) => ({
  ip,
  host,
  vhostlar: ['ornek'],
  durum,
  digerleri: []
});
const YANIT = {
  ok: true,
  dns: [
    dns('olculen.ornek.invalid', 'silinecek', 'VIP-1'),
    dns('olculmeyen.ornek.invalid', 'olculemedi', 'VIP-2')
  ],
  vip: [
    vip('VIP-1', 'olculen.ornek.invalid', 'iade'),
    vip('VIP-2', 'olculmeyen.ornek.invalid', 'olculemedi', 'paylaşımı ölçülemedi (örnek)')
  ],
  vhostIp: [web('WEB-1', 'ORNGXP10', 'iade'), web('WEB-2', 'ORNGXP11', 'olculemedi')],
  hubHata: null,
  certHata: null,
  taranmayan: []
} as unknown as RtDnsIp;

/** Bölümü açar (jsdom `toggle` olayını kendisi üretmez). */
async function ac(o: Partial<RtDnsIp> = {}) {
  api.dnsIp.mockResolvedValue({ ...YANIT, ...o });
  const { container, unmount } = render(<RetirementDnsIp id={7} app="CRM" />);
  const kutu = container.querySelector('details') as HTMLDetailsElement;
  kutu.open = true;
  fireEvent(kutu, new Event('toggle'));
  expect(await screen.findByText('DNS kayıtları', { exact: false })).toBeTruthy();
  return { metin: () => container.textContent || '', unmount };
}

beforeEach(() => api.dnsIp.mockReset());

describe('Retirement DNS / IP listesi', () => {
  it('RD1 okunamayan kaynak yazılır; ölçülemeyen kayıt Smart metnine girmez', async () => {
    for (const [o, beklenen] of [
      [{ hubHata: 'zaman aşımı (örnek)' }, /Server Hub okunamadı \(zaman aşımı \(örnek\)\)/],
      [{ taranmayan: ['ORNGXP11'] }, /taranmamış web sunucusu: ORNGXP11/],
      [{ certHata: 'izin yok (örnek)' }, /Sertifika envanteri okunamadı \(izin yok \(örnek\)\)/]
    ] as [Partial<RtDnsIp>, RegExp][]) {
      const { metin, unmount } = await ac(o);
      expect(metin()).toMatch(beklenen);
      expect(screen.getAllByText('ölçülemedi — elle doğrulayın')).toHaveLength(3);
      unmount();
    }
    const yaz = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: yaz }
    });
    await ac();
    fireEvent.click(screen.getByRole('button', { name: /Smart için metni kopyala/ }));
    await waitFor(() => expect(yaz).toHaveBeenCalledWith(smartMetni('CRM', YANIT)));
    const metin = String(yaz.mock.calls[0][0]);
    for (const x of ['olculen.ornek.invalid', 'VIP-1', 'WEB-1']) {
      expect(metin).toContain(x);
    }
    expect(metin).not.toMatch(/olculmeyen|VIP-2|WEB-2/);
  });

  it('RD2 bütün kaynaklar okunduysa "ölçülemedi" bandı yok', async () => {
    const { metin } = await ac();
    expect(metin()).not.toMatch(/okunamadı|taranmamış/);
  });
});
