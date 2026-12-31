// @vitest-environment jsdom
// Geçmiş işlerin süresi (LogX).
//   SM1 süre yazımı   SM2 benzer işler: ortanca ve aralık   SM3 benzer yoksa en yakın iş olduğu gibi
//   SM4 boyut bilinmiyorsa karşılaştırılmaz   SM5 bu işin süresi   SM6 bileşen: okunamadı ≠ yok
//   SM8 sunucu özeti: sunucudaki hesapla aynı örnek (sure-gecmisi.test.js SG8)
//   SM9 tahmin satırı: süre, aralık, model; az iş, hata; eski seçimin tahmini yenisinde durmaz
//   SM10 çok büyük iş ve aşılan tahmin   SM11 geçmiş gecikince tahmin beklemez, hata sonraki seçimde yeniden okunur
//   SM12 süre satırı düğmenin altında; seçim yokken özet şeridi yer tutar
//   SM13 OpenShift sepeti başlamadan önce süreyi söyler
//   SM7 sunucu / dosya seçince metin ekranda; seçim yokken yok
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { sahteSir } from '@/test/sahteSir';
import { render } from '@/test/test-utils';
import {
  buIsinSuresi,
  gecmisMetni,
  isOlcusu,
  istekIsi,
  sunucuOzeti,
  sureYaz,
  tahminMetni,
  taramaIsi
} from '../shared/sureMetni';
import SureGecmisi from '../shared/SureGecmisi';
import HostSelectStep from '../steps/legacy/HostSelectStep';
import FileSelectionStep from '../steps/legacy/FileSelectionStep';
import SelectedTargetsBar from '../steps/ocp/SelectedTargetsBar';
import JobProgress from '../shared/JobProgress';
import DownloadStep from '../shared/DownloadStep';
import type { LogXv2Job, LogXv2Request, OcpFetchTarget, SureOlcumu } from '@/api/logxV2Api';

const api = vi.hoisted(() => ({
  sureGecmisi: vi.fn(),
  sureTahmini: vi.fn(),
  legacyHosts: vi.fn(),
  jobStatus: vi.fn()
}));
vi.mock('@/api/logxV2Api', async (orig) => ({ ...((await orig()) as object), logxV2Api: api }));

// jsdom yerleşim yapmaz: sanal liste bütün satırları çizsin.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (o: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: o.count }, (_, index) => ({ index, key: index, start: 0, size: 30 })),
    getTotalSize: () => o.count * 30,
    measureElement: () => {},
    scrollToIndex: () => {}
  })
}));

const MB = 1024 * 1024;
const is = (saniye: number, dosya: number, sunucu: number, mb: number): SureOlcumu => ({
  saniye,
  dosya,
  sunucu,
  bayt: mb * MB
});
const GECMIS = [is(30, 8, 5, 90), is(70, 12, 6, 140), is(42, 10, 6, 120), is(900, 200, 30, 9000)];

const istek = {
  platform: 'legacy',
  input: { hosts: ['H1', 'H2'] },
  selectedFiles: [
    { host: 'H1', path: '/log/a.log' },
    { host: 'H2', path: '/log/a.log' }
  ],
  discoveryResult: {
    overall_status: 'success',
    hosts: [
      {
        host: 'H1',
        status: 'ok',
        files: [
          { path: '/log/a.log', size: 3 * MB },
          { path: '/log/b.log', size: 50 * MB }
        ]
      },
      { host: 'H2', status: 'ok', files: [{ path: '/log/a.log', size: MB }] }
    ]
  }
} as unknown as LogXv2Request;
const isKaydi = (jobType: string, saniye: number) =>
  ({
    jobType,
    startedAt: '2026-12-31T10:00:00.000Z',
    finishedAt: new Date(Date.UTC(2026, 11, 31, 10, 0, saniye)).toISOString()
  }) as LogXv2Job;

const TAHMIN = {
  ok: true,
  isSayisi: 120,
  enAzIs: 8,
  tahmin: { saniye: 48.4, alt: 35, ust: 65, parametre: 87, sapmaYuzde: 18 }
};

beforeEach(() => {
  api.sureGecmisi
    .mockReset()
    .mockResolvedValue({ ok: true, tarama: [], indirme: GECMIS, ocpIndirme: [] });
  api.sureTahmini.mockReset().mockResolvedValue(TAHMIN);
  api.legacyHosts.mockReset().mockResolvedValue({ ok: true, hosts: [] });
});

describe('süre metni', () => {
  it('SM1 süreyi okunur yazar', () => {
    expect([0.2, 42, 60, 70, 3600, 3900].map(sureYaz)).toEqual([
      '1 sn',
      '42 sn',
      '1 dk',
      '1 dk 10 sn',
      '1 sa',
      '1 sa 5 dk'
    ]);
  });

  it('SM2 yalnız benzer işlerin ortancasını ve aralığını söyler', () => {
    expect(gecmisMetni('indirme', GECMIS, { dosya: 10, sunucu: 6, bayt: 120 * MB })).toBe(
      'Geçmişte benzer 3 iş (8 – 12 dosya, 5 – 6 sunucu, 90 MB – 140 MB) genelde 42 sn sürmüş; en kısa 30 sn, en uzun 1 dk 10 sn.'
    );
    const cift = [is(10, 1, 1, 1), is(20, 1, 1, 1), is(40, 1, 1, 1), is(80, 1, 1, 1)];
    expect(gecmisMetni('indirme', cift, { dosya: 1, sunucu: 1, bayt: MB })).toContain(
      '(1 dosya, 1 sunucu, 1.0 MB) genelde 30 sn'
    );
  });

  it('SM3 yeterli benzer iş yoksa en yakın işi olduğu gibi verir', () => {
    expect(gecmisMetni('indirme', GECMIS, { dosya: 150, sunucu: 28, bayt: 8000 * MB })).toBe(
      'Bu büyüklükte yeterli geçmiş iş yok. En yakını: 200 dosya, 30 sunucu, 8.8 GB, 15 dk sürmüş.'
    );
    expect(gecmisMetni('indirme', [], { dosya: 1, sunucu: 1, bayt: 0 })).toMatch(/henüz/);
  });

  it('SM4 bilinmeyen boyut karşılaştırmayı bozmaz', () => {
    expect(gecmisMetni('ocpIndirme', GECMIS, { dosya: 10, sunucu: 6, bayt: 0 })).toMatch(
      /benzer 3 iş \(8 – 12 uygulama, 5 – 6 cluster/
    );
    expect(gecmisMetni('indirme', GECMIS, { dosya: 10, sunucu: 6, bayt: 9000 * MB })).toMatch(
      /yeterli geçmiş iş yok/
    );
  });

  it('SM5 bu işin büyüklüğü ve süresi; süre yoksa susar', () => {
    const jobs = [isKaydi('legacy_discovery', 22), isKaydi('legacy_transfer', 48)];
    expect(buIsinSuresi(istek, jobs)).toBe(
      'Bu iş: 2 dosya, 2 sunucu, 4.0 MB. Tarama 22 sn, log çekme 48 sn sürdü.'
    );
    expect(buIsinSuresi(istek, jobs.slice(0, 1))).toBeNull();
    const ocp = {
      platform: 'openshift',
      input: { clusters: ['c1'], targets: [{}, {}] }
    } as unknown as LogXv2Request;
    expect(buIsinSuresi(ocp, [isKaydi('ocp_discover_fetch', 90)])).toBe(
      'Bu iş: 2 uygulama, 1 cluster. Log çekme 1 dk 30 sn sürdü.'
    );
    expect(isOlcusu('tarama', istekIsi(istek, 'tarama'))).toEqual({ sunucu: 2, dosya: 0, bayt: 0 });
  });
});

describe('tahmin', () => {
  it('SM8 sunucu özeti', () => {
    expect(
      sunucuOzeti([
        { host: 'H1', path: '/log/a.log', bayt: 100 },
        { host: 'H1', path: '/log/b.log.GZ', bayt: 40 },
        { host: 'H1', path: '/log1/c.log', bayt: 7 },
        { host: 'H2', path: '/log/a.log', bayt: 0 }
      ])
    ).toEqual([
      { ad: 'H1', dosya: 3, bayt: 147, enBuyuk: 100, sikisik: 40, dizin: 2 },
      { ad: 'H2', dosya: 1, bayt: 0, enBuyuk: 0, sikisik: 0, dizin: 1 }
    ]);
  });

  it('SM9 metin ve model satırı; seçim değişince eski tahmin kalkar', async () => {
    expect(tahminMetni({ isSayisi: 3, enAzIs: 8, tahmin: null })).toBe(
      'Tahmin için en az 8 tamamlanmış iş gerekiyor (şu an 3).'
    );
    const { rerender } = render(<SureGecmisi tur="tarama" is={taramaIsi('ODEME', ['H1'])} />);
    const satir = await screen.findByTestId('logx-sure-tahmini');
    await vi.waitFor(() =>
      expect(satir).toHaveTextContent('Tahmini süre: 48 sn (çoğunlukla 35 sn – 1 dk 5 sn).')
    );
    expect(screen.getByTestId('logx-sure-model')).toHaveTextContent(
      'Tahmin 120 işten öğrenildi: 87 parametre, tipik sapma %18.'
    );
    expect(api.sureTahmini).toHaveBeenCalledTimes(1);
    expect(api.sureTahmini.mock.calls[0][1].uygulamalar).toEqual(['ODEME']);

    api.sureTahmini.mockRejectedValue(new Error('503'));
    rerender(<SureGecmisi tur="tarama" is={taramaIsi('ODEME', ['H1', 'H2'])} />);
    expect(screen.getByTestId('logx-sure-tahmini')).toHaveTextContent('hesaplanıyor');
    expect(screen.queryByTestId('logx-sure-model')).toBeNull();
    await vi.waitFor(() =>
      expect(screen.getByTestId('logx-sure-tahmini')).toHaveTextContent('hesaplanamadı')
    );
  });
});

describe('uç durumlar', () => {
  it('SM10 çok büyük işte kesin sayı ve sapma yazılmaz; aşılan tahmin söylenir', async () => {
    const asiyor = { ...TAHMIN, tahmin: { ...TAHMIN.tahmin, saniye: 804, asiyor: true } };
    expect(tahminMetni(asiyor)).toBe(
      'Bu iş geçmiştekilerden çok büyük; 13 dk 24 sn ya da daha uzun sürebilir.'
    );
    expect(tahminMetni(TAHMIN, 65)).toContain('Tahmini süre: 48 sn');
    expect(tahminMetni(TAHMIN, 66)).toBe(
      'Tahmin edilen süre (en çok 1 dk 5 sn) aşıldı; iş sürüyor.'
    );
    api.sureTahmini.mockResolvedValue(asiyor);
    render(<SureGecmisi tur="tarama" is={taramaIsi('ODEME', ['H1'])} />);
    expect(await screen.findByTestId('logx-sure-model')).not.toHaveTextContent('sapma');
  });

  it('SM11 geçmiş gecikse de tahmin görünür; okunamayan geçmiş sonraki seçimde yeniden okunur', async () => {
    api.sureGecmisi.mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = render(<SureGecmisi tur="tarama" is={taramaIsi('ODEME', ['H1'])} />);
    expect(await screen.findByTestId('logx-sure-model')).toBeInTheDocument();
    expect(screen.getByTestId('logx-sure-gecmisi')).toHaveTextContent('okunuyor');
    unmount();

    api.sureGecmisi.mockRejectedValue(new Error('503'));
    const { rerender } = render(<SureGecmisi tur="indirme" is={taramaIsi('ODEME', ['H1'])} />);
    expect(await screen.findByText('Geçmiş iş süreleri okunamadı.')).toBeInTheDocument();
    api.sureGecmisi.mockResolvedValue({ ok: true, tarama: [], indirme: GECMIS, ocpIndirme: [] });
    rerender(<SureGecmisi tur="indirme" is={taramaIsi('ODEME', ['H1', 'H2'])} />);
    await vi.waitFor(() =>
      expect(screen.getByTestId('logx-sure-gecmisi')).toHaveTextContent('En yakını')
    );
  });

  it('SM10 iş ekranı geçen süreyi bildirir', async () => {
    vi.useFakeTimers();
    try {
      api.jobStatus.mockResolvedValue({ status: 'running', elapsedSec: 12 });
      const onSure = vi.fn();
      render(<JobProgress jobId={1} onSure={onSure} onDone={vi.fn()} />);
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(onSure).toHaveBeenCalledWith(12);
    } finally {
      vi.useRealTimers();
    }
  });

  it('SM12 süre satırı düğmenin altında; özet şeridi baştan durur', async () => {
    render(
      <FileSelectionStep app="ODEME" result={istek.discoveryResult as never} onSubmit={vi.fn()} />
    );
    expect(screen.getByText('Henüz dosya seçilmedi')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.queryByText('Henüz dosya seçilmedi')).toBeNull();
    const satir = await screen.findByTestId('logx-sure-tahmini');
    const dugme = screen.getByRole('button', { name: /indirmeye hazırla/ });
    expect(dugme.compareDocumentPosition(satir)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe('ekran', () => {
  it('SM13 OpenShift sepetinde tahmin düğmenin altında', async () => {
    const hedef = { namespace: 'ns1', appName: 'app1' } as OcpFetchTarget;
    const bos = vi.fn();
    render(
      <SelectedTargetsBar
        targets={[hedef]}
        clusters={['c1']}
        max={20}
        onRemove={bos}
        onClear={bos}
        onSubmit={bos}
      />
    );
    expect(await screen.findByTestId('logx-sure-model')).toBeInTheDocument();
    expect(api.sureTahmini).toHaveBeenCalledWith('ocpIndirme', {
      sunucular: [expect.objectContaining({ ad: 'c1' })],
      uygulamalar: ['ns1/app1']
    });
  });

  it('SM6 okunamayan geçmiş "yok" diye gösterilmez', async () => {
    api.sureGecmisi.mockRejectedValue(new Error('503'));
    render(<SureGecmisi tur="tarama" is={taramaIsi('ODEME', ['H1'])} />);
    expect(await screen.findByTestId('logx-sure-gecmisi')).toHaveTextContent('okunamadı');
  });

  it('SM7 sunucu eklenince tarama geçmişi görünür', async () => {
    api.sureGecmisi.mockResolvedValue({ ok: true, tarama: [is(25, 0, 1, 0)], indirme: [] });
    render(<HostSelectStep app="ODEME" initialManual={['H1']} onSubmit={vi.fn()} />);
    expect(await screen.findByTestId('logx-sure-gecmisi')).toHaveTextContent(
      'En yakını: 1 sunucu, 25 sn sürmüş.'
    );
  });

  it('SM7 dosya seçilince görünür, seçim yokken görünmez', async () => {
    render(
      <FileSelectionStep app="ODEME" result={istek.discoveryResult as never} onSubmit={vi.fn()} />
    );
    await vi.waitFor(() => expect(api.sureGecmisi).toHaveBeenCalled());
    expect(screen.queryByTestId('logx-sure-gecmisi')).toBeNull();
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(await screen.findByTestId('logx-sure-gecmisi')).toHaveTextContent('dosya');
    await vi.waitFor(() => expect(api.sureTahmini).toHaveBeenCalled());
    const [tur, is] = api.sureTahmini.mock.calls[0];
    expect(tur).toBe('indirme');
    expect(is.uygulamalar).toEqual(['ODEME']);
    expect(is.sunucular[0].bayt).toBeGreaterThan(0);
  });

  it('SM7 indirme ekranı bu işin süresini gösterir', () => {
    const d = {
      token: sahteSir(),
      filename: 'a.zip',
      sizeBytes: 1,
      expiresAt: '2026-12-31T10:00:00Z'
    };
    render(<DownloadStep download={d} onRestart={vi.fn()} sure="Bu iş: 2 dosya" />);
    expect(screen.getByTestId('logx-sure')).toHaveTextContent('Bu iş: 2 dosya');
  });
});
