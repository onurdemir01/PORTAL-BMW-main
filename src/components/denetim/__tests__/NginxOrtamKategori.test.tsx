// src/components/denetim/__tests__/NginxOrtamKategori.test.tsx
//
// Nginx Hub ortam kategorisi (kullanıcı, 2026-11-30: "dev/test/qa/edu diye ayırmayalım, sadece
// Production ve Non-Production ... Nginx Hub altındaki tüm envanterler için").
//   OK1 eşleme: PROD/'production' -> Production; DEV/TEST/QA/EDU/ALPHA/'non-production' (küçük harf
//       dahil) -> Non-Production; BILINMIYOR/boş/tanınmayan -> Kalıp dışı (sessizce kovaya atılmaz)
//   OK2 ad, renk, sıra; kategoriyeGrupla yalnız var olanları KATEGORI_SIRA ile verir, ham listeyi korur
//   OK3 eksik metni: yalnız kategori adı (kısmi eksikte oran "(2/3)"), ham ad ekrana yazılmaz;
//       OK3b kategoriAyrintisi ham ortamları kategori kategori döker (ipucu / CSV ayrıntı kolonu)
//   OK4 rozet: kategori adı görünür, ham ortam ipucunda
//   OK5 Envanter > Sunucular: süzgeç düğmeleri kategoridir, "QA" araması ham ortamla çalışır,
//       ortam sıralaması kategori sırasıdır, CSV ortam kolonu kategori adı; Service CSV ortamları
//       kategori adı + ortam_ayrinti kolonu; OK5c Service rozeti ham ortamları ipucunda taşır
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within, render as rtlRender } from '@testing-library/react';
import { render } from '@/test/test-utils';
import {
  KATEGORI_SIRA,
  OrtamRozeti,
  eksikKategoriMetni,
  kategoriAyrintisi,
  kategoriSirala,
  kategoriyeGrupla,
  ortamAdi,
  ortamKategorisi,
  ortamRengi
} from '@/components/denetim/NginxOrtamRozeti';
import { NginxEnvanteri } from '@/components/denetim/NginxEnvanteri';
import type { NginxInventoryResult, NginxInvHost } from '@/api/denetimApi';

const api = vi.hoisted(() => ({ inv: vi.fn() }));
vi.mock('@/api/denetimApi', () => ({ denetimApi: { nginxInventory: api.inv } }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'okur', role: 'Viewer' } })
}));
const csv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadCsv: csv }));

describe('ortamKategorisi', () => {
  it('OK1 eşleme; bilinmeyen değer Non-Production’a düşmez', () => {
    for (const e of ['PROD', 'prod', 'production', 'Production', ' PROD ']) {
      expect(ortamKategorisi(e)).toBe('PROD');
    }
    for (const e of [
      'DEV',
      'TEST',
      'QA',
      'EDU',
      'ALPHA',
      'test',
      'qa',
      'non-production',
      'NONPROD'
    ]) {
      expect(ortamKategorisi(e)).toBe('NONPROD');
    }
    for (const e of ['BILINMIYOR', '', 'XYZ', 'PREPROD', 'UAT', null, undefined]) {
      expect(ortamKategorisi(e)).toBe('BILINMIYOR');
    }
  });

  it('OK2 ad, renk, sıra ve gruplama', () => {
    expect(KATEGORI_SIRA).toEqual(['PROD', 'NONPROD', 'BILINMIYOR']);
    expect(['PROD', 'QA', 'BILINMIYOR', 'XYZ'].map(ortamAdi)).toEqual([
      'Production',
      'Non-Production',
      'Kalıp dışı',
      'Kalıp dışı'
    ]);
    expect(ortamRengi('PROD')).toBe('var(--nh-hub)');
    expect(ortamRengi('DEV')).toBe('var(--accent)');
    expect(ortamRengi('EDU')).toBe('var(--accent)');
    expect(ortamRengi('BILINMIYOR')).toBe('var(--status-neutral)');
    expect(['BILINMIYOR', 'TEST', 'PROD', 'DEV'].sort(kategoriSirala)).toEqual([
      'PROD',
      'DEV',
      'TEST',
      'BILINMIYOR'
    ]);
    expect(kategoriyeGrupla(['DEV', 'TEST', 'EDU', 'QA', 'PROD', 'BILINMIYOR', 'QA'])).toEqual([
      { kat: 'PROD', ortamlar: ['PROD'] },
      { kat: 'NONPROD', ortamlar: ['DEV', 'TEST', 'EDU', 'QA'] },
      { kat: 'BILINMIYOR', ortamlar: ['BILINMIYOR'] }
    ]);
    expect(kategoriyeGrupla(['test'])).toEqual([{ kat: 'NONPROD', ortamlar: ['test'] }]);
    expect(kategoriyeGrupla([])).toEqual([]);
  });

  it('OK3 eksik metni yalnız kategori adı ve oran; ham ad yazılmaz', () => {
    const hepsi = ['DEV', 'QA', 'EDU', 'PROD'];
    expect(eksikKategoriMetni(['PROD'], hepsi)).toBe('Production');
    expect(eksikKategoriMetni(['QA', 'EDU'], hepsi)).toBe('Non-Production (2/3)');
    expect(eksikKategoriMetni(['DEV', 'QA', 'EDU'], hepsi)).toBe('Non-Production');
    expect(eksikKategoriMetni(['QA', 'PROD'], hepsi)).toBe('Production, Non-Production (1/3)');
    expect(eksikKategoriMetni(['TEST'], ['TEST', 'PROD'])).toBe('Non-Production');
    // yanıtta olmayan ortam eksikse paydaya girer (tek ortamlı kategoriyle karışmaz)
    expect(eksikKategoriMetni(['QA'], ['TEST', 'PROD'])).toBe('Non-Production (1/2)');
    // kalıp dışı da ayrı kategori olarak adıyla yazılır, Non-Production'a karışmaz
    expect(eksikKategoriMetni(['XYZ'], ['XYZ', 'QA'])).toBe('Kalıp dışı');
  });

  it('OK3b kategori ayrıntısı ham ortamları kategori kategori döker', () => {
    expect(kategoriAyrintisi(['QA', 'PROD', 'DEV', 'XYZ', 'QA'])).toBe(
      'Production: PROD · Non-Production: QA, DEV · Kalıp dışı: XYZ'
    );
    expect(kategoriAyrintisi([])).toBe('');
  });

  it('OK4 rozet kategori adını gösterir, ham ortam ipucunda', () => {
    const { container, rerender } = rtlRender(<OrtamRozeti ortam="QA" />);
    const span = () => container.firstElementChild as HTMLElement;
    expect(span().textContent).toBe('Non-Production');
    expect(span().getAttribute('title')).toBe('Non-Production · QA');
    rerender(<OrtamRozeti ortam="PROD" />);
    expect(span().textContent).toBe('Production');
    expect(span().getAttribute('title')).toBeNull();
    rerender(<OrtamRozeti ortam="NONPROD" />);
    expect(span().getAttribute('title')).toBeNull();
    rerender(<OrtamRozeti ortam="XYZ" />);
    expect(span().textContent).toBe('Kalıp dışı');
    expect(span().getAttribute('title')).toBe('Kalıp dışı · XYZ');
    rerender(<OrtamRozeti ortam="DEV" title="özel" />);
    expect(span().getAttribute('title')).toBe('özel');
  });
});

const host = (o: Partial<NginxInvHost>): NginxInvHost => ({
  hostname: 'H',
  fqdn: null,
  env: 'non-production',
  location: 'pendik',
  service: null,
  services: 'glomo',
  service_count: 1,
  domain: null,
  ip: null,
  subnet: null,
  os: 'RHEL 8',
  kernel: null,
  architecture: null,
  cpu: 4,
  memory: '16G',
  nginx_version: '1.24.0',
  nginx_user: 'www',
  nginx_prefix: null,
  config_count: 3,
  disk_usr_nginx: null,
  disk_web_log: null,
  source_last_update: null,
  metadata_version: 1,
  ...o
});
const size = { totalGiB: 0, parsed: 0, unparsed: 0 };
const veri = (): NginxInventoryResult => ({
  ok: true,
  lastUpdate: '2026-11-30T06:30:00',
  totals: {
    hosts: 5,
    envs: 2,
    services: 1,
    servicesUnlisted: [],
    nginxVersions: 1,
    osVersions: 1,
    cpuTotal: 20,
    memory: size,
    diskNginx: size,
    diskWebLog: size
  },
  byEnv: [],
  byService: [
    {
      service: 'glomo',
      hosts: 5,
      envs: ['production', 'non-production'],
      hostnames: ['ORNGXD01', 'ORNGXP01', 'ORNGXE01', 'ORNGXQ01', 'ORNWEB01']
    }
  ],
  versions: { nginx: [], os: [], kernel: [], architecture: [], metadata: [] },
  resources: {
    cpu: [],
    memory: [],
    diskNginx: [],
    diskWebLog: [],
    configCount: [],
    serviceCount: []
  },
  other: { domain: [], subnet: [], nginxUser: [] },
  hosts: [
    host({ hostname: 'ORNGXD01', envByName: 'DEV' }),
    host({ hostname: 'ORNGXP01', envByName: 'PROD', env: 'production' }),
    host({ hostname: 'ORNGXE01', envByName: 'EDU' }),
    host({ hostname: 'ORNGXQ01', envByName: 'QA' }),
    host({ hostname: 'ORNWEB01', envByName: 'BILINMIYOR' })
  ]
});

const satirAdlari = () =>
  screen
    .getAllByTestId('sunucu-satiri')
    .map((r) => r.querySelector('td')!.textContent!.trim().split(/\s/)[0]);

describe('NginxEnvanteri — iki kategori', () => {
  beforeEach(() => {
    api.inv.mockReset().mockResolvedValue(veri());
    csv.mockReset();
  });

  it('OK5 Sunucular: süzgeç, arama, sıralama ve CSV kategoriyle', async () => {
    render(<NginxEnvanteri />);
    fireEvent.click(await screen.findByRole('tab', { name: /Sunucular/ }));
    const grup = screen.getByRole('group', { name: 'Ortam süzgeci' });
    expect(
      within(grup)
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(['Tümü5', 'Production1', 'Non-Production3', 'Kalıp dışı1']);
    fireEvent.click(within(grup).getByRole('button', { name: /^Non-Production/ }));
    expect(satirAdlari()).toEqual(['ORNGXD01', 'ORNGXE01', 'ORNGXQ01']);
    fireEvent.click(within(grup).getByRole('button', { name: /^Kalıp dışı/ }));
    expect(satirAdlari()).toEqual(['ORNWEB01']);
    fireEvent.click(within(grup).getByRole('button', { name: /^Tümü/ }));

    // Ham ortam aramada çalışmaya devam eder; kategori adı da aranır.
    const ara = screen.getByPlaceholderText(/sunucu, service/);
    fireEvent.change(ara, { target: { value: 'QA' } });
    expect(satirAdlari()).toEqual(['ORNGXQ01']);
    fireEvent.change(ara, { target: { value: 'non-production' } });
    expect(satirAdlari()).toEqual(['ORNGXD01', 'ORNGXE01', 'ORNGXQ01']);
    fireEvent.change(ara, { target: { value: '' } });

    // Ortam sıralaması: Production, Non-Production, Kalıp dışı (aynı kategoride ada göre).
    fireEvent.click(screen.getByRole('button', { name: /^Ortam/ }));
    expect(satirAdlari()).toEqual(['ORNGXP01', 'ORNGXD01', 'ORNGXE01', 'ORNGXQ01', 'ORNWEB01']);
    const qaSatiri = screen
      .getAllByTestId('sunucu-satiri')
      .find((r) => r.textContent!.startsWith('ORNGXQ01'))!;
    expect(within(qaSatiri).getByTitle('Non-Production · QA').textContent).toBe('Non-Production');

    fireEvent.click(screen.getByRole('button', { name: /^CSV$/ }));
    const [ad, baslik, satirlar] = csv.mock.calls[0];
    expect(ad).toBe('nginx_envanteri');
    const i = baslik.indexOf('ortam');
    expect(satirlar.map((r: unknown[]) => [r[0], r[i]])).toEqual([
      ['ORNGXP01', 'Production'],
      ['ORNGXD01', 'Non-Production'],
      ['ORNGXE01', 'Non-Production'],
      ['ORNGXQ01', 'Non-Production'],
      ['ORNWEB01', 'Kalıp dışı']
    ]);
  });

  it('OK5b Service CSV ortamları kategori adı; kalıp dışı ayrı', async () => {
    render(<NginxEnvanteri />);
    fireEvent.click(await screen.findByRole('tab', { name: /Service'ler/ }));
    fireEvent.click(screen.getByRole('button', { name: /^CSV$/ }));
    const [ad, baslik, satirlar] = csv.mock.calls[0];
    expect(ad).toBe('nginx_envanter_service');
    expect(satirlar[0][baslik.indexOf('ortamlar')]).toBe('Production; Non-Production; Kalıp dışı');
    expect(satirlar[0][baslik.indexOf('ortam_ayrinti')]).toBe(
      'Production: PROD · Non-Production: DEV, EDU, QA · Kalıp dışı: BILINMIYOR'
    );
  });

  it('OK5c Service rozeti kategori adı; ham ortamlar rozetin ipucunda', async () => {
    render(<NginxEnvanteri />);
    fireEvent.click(await screen.findByRole('tab', { name: /Service'ler/ }));
    const np = screen.getByTitle('Non-Production · DEV, EDU, QA');
    expect(np.textContent).toBe('Non-Production');
    expect(screen.getByTitle('Production · PROD').textContent).toBe('Production');
    expect(screen.getByTitle('Kalıp dışı · BILINMIYOR').textContent).toBe('Kalıp dışı');
  });
});
