// src/components/common/__tests__/VeriKaynagi.test.tsx — veri kaynağı şeridi ve Admin › Veri İşleri.
//   VK1 Admin olmayan: kaynak, zamanlama, son başarılı koşu, bayat uyarısı; "Şimdi çalıştır" YOK; tazeleme metni
//   VK2 Admin: onay penceresi yeniden başlatılacak koşuyu söyler; onayla → POST; AWX işi izlenir
//   VK3 çalışan iş varken düğme kapalı; şablon çözülemeyen işte "son koşu okunamadı"
//   VK4 liste okunamazsa "okunamadı" (boş şerit değil)
//   VK5 Admin sekmesi: süzgeç (bayat / şablonu çözülemeyen) ve belirsiz şablonu sabitleme (PUT)
//   VK6 saf kurallar: tazeleme metni ve süzgeç
//   VK7 okunamama sebebi: AWX hatası metni, şablon durumu; zamanlanmış koşu okunamadıysa tetik engeli onu söyler
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import VeriKaynagi from '@/components/common/VeriKaynagi';
import VeriIsleriTab from '@/components/admin/tabs/VeriIsleriTab';
import { tazelemeMetni } from '@/components/common/veriKaynagiSaf';
import { suzgecteMi } from '@/components/admin/tabs/veriIsleriSaf';
import { veriIsleriTazele, type VeriIsi } from '@/api/veriIsleriApi';
import { okunamamaSebebi, tetikEngeli } from '@/hooks/useVeriIsiTetik';

const kosu = (id: number, tur = 'scheduled', bitis: string | null = '2026-12-09T02:00:00Z') => ({
  id,
  durum: 'successful',
  tur,
  baslangic: bitis,
  bitis
});

const IS: VeriIsi = {
  id: 'server_hub_scan',
  ad: 'Server Hub taraması',
  alan: 'Server Hub',
  playbooklar: ['bmw_automation_folder/server_hub/server_hub_scan.yml'],
  tablolar: ['TBMWANS.Server_Hub_Hosts'],
  ekranlar: [{ ad: 'Server Hub', yol: '/server-hub' }],
  zamanlama: 'Günde bir, gece',
  bayatSaat: 36,
  tetik: { tur: 'awx' },
  secimliTetik: 'Sunucu seçip “Tara”.',
  onay: 'Filodaki her sunucuya bağlanır.',
  sablon: { durum: 'hazir', kaynak: 'kesif', serverId: 1, templateId: 41 },
  kosu: {
    son: kosu(900),
    sonBasarili: kosu(900),
    calisan: null,
    yenidenCalistirilacak: kosu(900)
  },
  tazelik: 'bayat'
};
const BELIRSIZ: VeriIsi = {
  ...IS,
  id: 'nginx_audit',
  ad: 'Nginx Audit',
  alan: 'Nginx Denetim',
  tazelik: 'bilinmiyor',
  kosu: null,
  sablon: {
    durum: 'belirsiz',
    adaylar: [
      { serverId: 1, serverAd: 'awx1', templateId: 41, ad: 'A', playbook: 'a.yml' },
      { serverId: 2, serverAd: 'awx2', templateId: 42, ad: 'B', playbook: 'b.yml' }
    ]
  }
};

type Yanit = { status?: number; govde: unknown };
let yanitlar: Record<string, Yanit>;
let cagrilar: { url: string; method: string; body?: string }[];

function fetchKur() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method || 'GET';
      cagrilar.push({ url, method, body: init?.body as string | undefined });
      const anahtar = `${method} ${url.replace(/\?.*$/, '')}`;
      const y = yanitlar[anahtar] || { status: 404, govde: { ok: false, message: 'yok' } };
      return new Response(JSON.stringify(y.govde), {
        status: y.status ?? 200,
        headers: { 'Content-Type': 'application/json' }
      });
    })
  );
}

const liste = (admin: boolean, isler: VeriIsi[]) => ({
  'GET /api/veri-isleri': { govde: { ok: true, admin, isler } }
});

beforeEach(() => {
  veriIsleriTazele();
  cagrilar = [];
  yanitlar = {};
  fetchKur();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('VeriKaynagi', () => {
  it('VK1 Admin olmayan: kaynak, son koşu, bayat; tetik düğmesi yok', async () => {
    yanitlar = liste(false, [{ ...IS, sablon: { durum: 'hazir' } }]);
    render(<VeriKaynagi isler={['server_hub_scan']} />);
    const satir = await screen.findByTestId('veri-kaynagi-server_hub_scan');
    expect(satir.textContent).toContain('Server Hub taraması');
    expect(satir.textContent).toContain('son başarılı koşu');
    expect(satir.textContent).toContain('bayat (36 saatten eski)');
    expect(screen.queryByRole('button', { name: /Şimdi çalıştır/ })).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: 'ayrıntı' }));
    expect(satir.textContent).toContain('TBMWANS.Server_Hub_Hosts');
    expect(satir.textContent).toContain('Günde bir, gece');
    expect(satir.textContent).toContain('Tamamını Admin istediği an yeniden çalıştırabilir');
  });

  it('VK2 Admin: onay yeniden başlatılacak koşuyu söyler, onayla POST, iş izlenir', async () => {
    yanitlar = {
      ...liste(true, [IS]),
      'POST /api/veri-isleri/server_hub_scan/calistir': {
        govde: { ok: true, jobId: 1001, durum: 'pending', yenidenBaslatilan: kosu(900) }
      }
    };
    render(<VeriKaynagi isler={['server_hub_scan']} />);
    fireEvent.click(await screen.findByRole('button', { name: /Şimdi çalıştır/ }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toContain('Filodaki her sunucuya bağlanır.');
    expect(pencere.textContent).toContain('AWX #900 (zamanlanmış');
    expect(cagrilar.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Çalıştır' }));
    await screen.findByText(/AWX #1001: pending/);
    expect(cagrilar.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([
      '/api/veri-isleri/server_hub_scan/calistir'
    ]);
  });

  it('VK3 çalışan işte düğme kapalı; şablonu çözülemeyen işte okunamadı', async () => {
    yanitlar = liste(true, [
      { ...IS, kosu: { ...IS.kosu!, calisan: { ...kosu(901, 'manual', null), durum: 'running' } } },
      BELIRSIZ
    ]);
    render(<VeriKaynagi isler={['server_hub_scan', 'nginx_audit']} />);
    const satir = await screen.findByTestId('veri-kaynagi-server_hub_scan');
    expect(within(satir).getByRole('button', { name: /Şimdi çalıştır/ })).toHaveProperty(
      'disabled',
      true
    );
    expect(satir.textContent).toContain('çalışıyor (AWX #901)');
    const diger = screen.getByTestId('veri-kaynagi-nginx_audit');
    expect(diger.textContent).toContain('son koşu okunamadı: birden çok AWX şablonu uyuyor');
    expect(within(diger).getByRole('button', { name: /Şimdi çalıştır/ })).toHaveProperty(
      'disabled',
      true
    );
  });

  it('VK4 liste okunamazsa okunamadı yazar', async () => {
    yanitlar = { 'GET /api/veri-isleri': { status: 500, govde: { ok: false, message: 'DB yok' } } };
    render(<VeriKaynagi isler={['server_hub_scan']} />);
    expect((await screen.findByRole('status')).textContent).toContain(
      'Veri kaynağı okunamadı: DB yok'
    );
  });
});

describe('VeriIsleriTab', () => {
  it('VK5 süzgeç ve belirsiz şablonu sabitleme', async () => {
    yanitlar = {
      ...liste(true, [IS, BELIRSIZ]),
      'PUT /api/veri-isleri/nginx_audit/sablon': {
        govde: { ok: true, sabit: { serverId: 2, templateId: 42 } }
      }
    };
    render(<VeriIsleriTab />);
    await screen.findByText('Nginx Audit');
    fireEvent.click(screen.getByRole('button', { name: 'Bayat' }));
    expect(screen.queryByText('Nginx Audit')).toBeNull();
    expect(screen.getByText('Server Hub taraması')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Şablonu çözülemeyen' }));
    expect(screen.queryByText('Server Hub taraması')).toBeNull();
    expect(screen.getByText('belirsiz: 2 aday')).toBeTruthy();
    const sec = screen.getByLabelText('Nginx Audit için AWX şablonu');
    fireEvent.change(sec, { target: { value: '2:42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sabitle' }));
    await waitFor(() => expect(cagrilar.some((c) => c.method === 'PUT')).toBe(true));
    const put = cagrilar.find((c) => c.method === 'PUT')!;
    expect(JSON.parse(put.body!)).toEqual({ serverId: 2, templateId: 42 });
  });
});

describe('saf kurallar', () => {
  it('VK6 tazeleme metni ve süzgeç', () => {
    expect(tazelemeMetni(IS, true)).toBe('Sunucu seçip “Tara”. Tamamı için “Şimdi çalıştır”.');
    expect(
      tazelemeMetni(
        { ...IS, tetik: { tur: 'modul', ekran: '/server-hub', not: 'Koşu başlat' } },
        true
      )
    ).toBe('Koşu başlat');
    expect(tazelemeMetni({ ...IS, tetik: { tur: 'yok', sebep: 'survey' } }, false)).toBe('survey');
    expect(suzgecteMi(IS, 'bayat')).toBe(true);
    expect(suzgecteMi(BELIRSIZ, 'bayat')).toBe(false);
    expect(suzgecteMi(BELIRSIZ, 'yapilandirilmamis')).toBe(true);
    expect(
      suzgecteMi({ ...BELIRSIZ, tetik: { tur: 'yok', sebep: 'x' } }, 'yapilandirilmamis')
    ).toBe(false);
    expect(suzgecteMi(IS, 'calisiyor')).toBe(false);
  });

  it('VK7 okunamama sebebi ve tetik engeli', () => {
    expect(okunamamaSebebi(IS)).toBeNull();
    const dusen = { ...IS, kosu: null, kosuOkunamadi: 'AWX HTTP 502' };
    expect(okunamamaSebebi(dusen)).toBe('AWX HTTP 502');
    expect(tetikEngeli(dusen)).toBe('Son koşu okunamadı: AWX HTTP 502');
    expect(tetikEngeli({ ...IS, kosu: null, sablon: { durum: 'bulunamadi' } })).toContain(
      'şablonu bulunamadı'
    );
    const secimli = { ...IS, kosu: { ...IS.kosu!, calisan: null, yenidenCalistirilacak: null } };
    expect(tetikEngeli(secimli)).toContain('zamanlanmış koşu da bulunamadı');
    expect(tetikEngeli({ ...secimli, zamanliOkunamadi: 'zaman aşımı' })).toContain(
      'okunamadı: zaman aşımı'
    );
  });
});
