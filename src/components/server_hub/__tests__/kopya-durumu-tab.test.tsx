// src/components/server_hub/__tests__/kopya-durumu-tab.test.tsx — Server Hub › Kopya Durumu (2026-11-14).
//
// Kullanıcı: "Bazı JBoss uygulamaları production'da toplam 5 makinede sadece birinde açık."
//   KDT1 varsayılan yalnız tutarsız gruplar; "çalışan 1 / 5", kopya başına bir parça (durum tokenı), kapalı
//        sunucular, auto-start çipi, eşleşme sınırı (farklı JVM adı) ve aktif / pasif notu yazılı
//   KDT2 süzgeçler: Hepsi, ortam, nesil, arama (uygulama ya da sunucu); bilinmiyor kapalı sayılmaz
//   KDT3 bağlantılar: Bulgular KOPYA_TUTARSIZ + uygulama adı, Retirement, sunucu paneli
//   KDT4 CSV: grup başına satır, kopyalar ve bayat işareti; saf süzgeç / CSV fonksiyonları
//   KDT5 gizli sekmede istek yok
//   KDT6 sekme kaydı: liste, görünürlük anahtarı, SekmeKabi, seed default_visible 1, Bulgular q süzgeci
//   KDT7 yenileme hatası eski verinin üstünde görünür; Yenile istek sürerken kapalı
//   KDT8 çubuk duruma göre sıralı ve biçimle ayrılır; PROD düğmesi; ortam sırası; taramadan düşen; panel aç / kapa
//   KDT9 (2026-12-02) "Durdur + auto-start kapat": UYGUN → düğme (0/N grupta "Auto-start kapat"), PASIF → pasif düğme +
//        neden (ipucu ve satırda), YOK / karar yok → düğme yok; saf kapatDugmesi
//   KDT10 aktif kopya kapatma işi: bütün satır düğmeleri pasif ("iş #n sürüyor"), iş paneli açık
//   KDT11 UYGUN düğme önizleme panelini açar (plan tablosu); Kapat paneli kapatır
//   KDT12 (2026-12-16) toplu: yalnız UYGUN satırda seçim kutusu; çubuk seçili grup / JVM / prod sayar; "Uygunların
//         hepsini seç" süzülmüş satırları seçer; toplu düğme toplu paneli açar; JVM tavanı ve aktif iş düğmeyi kapatır;
//         saf kdTopluSecim
//   KDT13 sunucu paneli yalnız o sunucunun etiketlerini okur; okunamazsa sebebi panele geçer
//   KDT14 bir grubun ret metni, sonra açılan grubun planında kalmaz; biten işin paneli yeni plana yerini bırakır
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import type { ShKopyaGrubu, ShKopya } from '@/api/serverHubApi';

const m = vi.hoisted(() => ({
  kopyaDurumu: vi.fn(),
  kopyaKapatListe: vi.fn(),
  kopyaKapatDurum: vi.fn(),
  kopyaKapatOlustur: vi.fn(),
  retireEtiketleri: vi.fn()
}));
const csvM = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock('@/api/serverHubApi', async (orig) => ({
  ...(await orig<typeof import('@/api/serverHubApi')>()),
  serverHubApi: m
}));
vi.mock('@/utils/csv', async (orig) => ({
  ...(await orig<typeof import('@/utils/csv')>()),
  downloadCsv: csvM.downloadCsv
}));
vi.mock('@/components/server_hub/SunucuPaneli', () => ({
  default: ({
    host,
    retire,
    retireHata,
    onEtiketDegisti
  }: React.ComponentProps<typeof import('@/components/server_hub/SunucuPaneli').default>) => (
    <button
      type="button"
      data-testid="sunucu-paneli"
      data-etiket={retireHata || (retire ? 'okundu' : 'okunuyor')}
      onClick={onEtiketDegisti}
    >
      {host}
    </button>
  )
}));

import KopyaDurumuTab, {
  kdSuz,
  kdCsv,
  kapatDugmesi,
  kdTopluSecim,
  KK_TOPLU_JVM_AZAMI
} from '@/components/server_hub/KopyaDurumuTab';
import { SekmeKabi } from '@/components/server_hub/sekmeGorunurlugu';
import { _sifirlaForTest } from '@/components/server_hub/shOnbellek';

const kopya = (host: string, durum: ShKopya['durum'], ek: Partial<ShKopya> = {}): ShKopya => ({
  host,
  running: durum === 'bilinmiyor' ? null : durum === 'calisiyor',
  durum,
  autoStart: 'true',
  serverState: durum === 'calisiyor' ? 'running' : 'stopped',
  fresh: true,
  scanDate: '2026-11-14',
  sapma: durum === 'kapali' ? ['calisma'] : [],
  retirement: [],
  ocp: [],
  ...ek
});
const grup = (
  app: string,
  env: string,
  copies: ShKopya[],
  ek: Partial<ShKopyaGrubu> = {}
): ShKopyaGrubu => {
  const running = copies.filter((k) => k.durum === 'calisiyor').length;
  const stopped = copies.filter((k) => k.durum === 'kapali').length;
  return {
    anahtar: `${env}|7|${app.toLowerCase()}`,
    app,
    env,
    gen: 7,
    total: copies.length,
    running,
    stopped,
    unknown: copies.length - running - stopped,
    calismaTutarsiz: running > 0 && stopped > 0,
    autoStartTutarsiz: false,
    tutarsiz: running > 0 && stopped > 0,
    autoStartUyumsuz: 0,
    autoStartAcik: copies.length,
    autoStartKapali: 0,
    stoppedHosts: copies.filter((k) => k.durum === 'kapali').map((k) => k.host),
    retirement: [],
    ocp: [],
    copies,
    ...ek
  };
};
const PAY = grup(
  'PAY',
  'PROD',
  [
    kopya('P1', 'calisiyor'),
    kopya('P2', 'kapali'),
    kopya('P3', 'kapali'),
    kopya('P4', 'kapali', { autoStart: 'false', sapma: ['calisma', 'autostart'] }),
    kopya('P5', 'kapali', { retirement: [{ kayit: 12, hedef: 7, durum: 'stopped' }] })
  ],
  {
    autoStartUyumsuz: 1,
    autoStartAcik: 4,
    autoStartKapali: 1,
    retirement: [{ kayit: 12, hedef: 7, durum: 'stopped' }]
  }
);
const CRM = grup('CRM', 'QA', [
  kopya('Q1', 'calisiyor'),
  kopya('Q2', 'bilinmiyor', { fresh: false, running: false })
]);
const ESKI = grup('ESKI', 'PROD', [kopya('P8', 'kapali'), kopya('P9', 'calisiyor')], {
  gen: 8,
  anahtar: 'PROD|8|eski',
  ocp: [{ namespace: 'eski-prod', cluster: 'c1' }]
});
const SIFIR = grup('SIF', 'TEST', [kopya('T1', 'kapali'), kopya('T2', 'kapali')], {
  anahtar: 'TEST|7|sif'
});
const DORT = grup('DRT', 'TEST', [kopya('T3', 'calisiyor'), kopya('T4', 'kapali')], {
  anahtar: 'TEST|7|drt'
});
/** Sunucu kararının (kopya-durumu.cjs kapatKarari) şekli; kural istemcide yok. */
const kapatKarari = (
  durum: 'UYGUN' | 'PASIF' | 'YOK',
  durdur: number
): NonNullable<ShKopyaGrubu['kapat']> => ({
  durum,
  neden: durum === 'UYGUN' ? 'çalışan kopyalar azınlıkta' : 'karar yok',
  prod: false,
  ozet: { durdur, autostartKapat: 1, dokunulmaz: 0 },
  trafik: durdur ? 'YOK' : null,
  ogeler:
    durum === 'UYGUN'
      ? [
          {
            host: 'P1',
            jvm: 'PAY',
            gen: 7,
            eylem: durdur ? 'DURDUR_VE_KAPAT' : 'YALNIZ_AUTOSTART_KAPAT',
            neden: 'çalışıyor (azınlık)',
            autoStart: 'true',
            trafik: durdur ? { durum: 'YOK', req7d: 0 } : null
          }
        ]
      : []
});
const yanit = () => ({
  ok: true,
  tableMissing: false,
  latestScan: '2026-11-14',
  eslesme: {
    kural: 'Aynı ortam + aynı JBoss nesli + aynı JVM adı.',
    kacirabilir: 'Farklı JVM adıyla kurulmuş kopyalar aynı grup sayılmaz.',
    aktifPasif: 'Aktif / pasif (DR) kurgusunda bir kopyanın kapalı durması beklenen olabilir.',
    bayat: 'Bayat kopya bilinmiyor sayılır.'
  },
  gruplar: [PAY, ESKI, CRM],
  ozet: { grup: 3, tutarsiz: 2, prodTutarsiz: 2, calismaTutarsiz: 2, autoStartTutarsiz: 1 }
});

beforeEach(() => {
  _sifirlaForTest();
  m.kopyaDurumu.mockReset().mockResolvedValue(yanit());
  m.kopyaKapatListe.mockReset().mockResolvedValue({ ok: true, aktif: null, son: [] });
  m.kopyaKapatDurum.mockReset();
  m.kopyaKapatOlustur.mockReset();
  m.retireEtiketleri.mockReset().mockResolvedValue({ ok: true, etiketler: [], kurallar: [] });
  csvM.downloadCsv.mockReset();
});

describe('Kopya Durumu', () => {
  it('KDT1 varsayılan tutarsız; çalışan x / y, parça çubuğu, kapalı sunucular, notlar', async () => {
    render(<KopyaDurumuTab />);
    const satirlar = await screen.findAllByTestId('kopya-satiri');
    expect(satirlar.map((s) => within(s).getAllByRole('button')[0].textContent)).toEqual([
      'PAY',
      'ESKI'
    ]);
    const pay = satirlar[0];
    expect(within(pay).getByText('çalışan 1 / 5')).toBeTruthy();
    const parcalar = pay.querySelectorAll('[data-durum]');
    expect([...parcalar].map((p) => p.getAttribute('data-durum'))).toEqual([
      'calisiyor',
      'kapali',
      'kapali',
      'kapali',
      'kapali'
    ]);
    expect((parcalar[0] as HTMLElement).style.background).toBe('var(--status-success)');
    expect((parcalar[1] as HTMLElement).style.borderColor).toBe('var(--status-danger)');
    expect(within(pay).getByText('P2')).toBeTruthy();
    expect(within(pay).getByText('1 kopya farklı')).toBeTruthy();
    expect(screen.getByText(/Farklı JVM adıyla kurulmuş kopyalar/)).toBeTruthy();
    expect(screen.getByText(/Aktif \/ pasif \(DR\)/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /PROD’da 2 tutarsız grup/ })).toBeTruthy();
    expect(screen.getByText(/yalnız envanterden/)).toBeTruthy();
  });

  it('KDT2 süzgeçler: Hepsi, ortam, nesil, arama; bilinmiyor kapalı sayılmaz', async () => {
    render(<KopyaDurumuTab />);
    await screen.findAllByTestId('kopya-satiri');
    fireEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
    expect(screen.getAllByTestId('kopya-satiri')).toHaveLength(3);
    const crm = screen.getAllByTestId('kopya-satiri')[2];
    expect(within(crm).getByText('çalışan 1 / 2')).toBeTruthy();
    expect(within(crm).getByText(/1 bilinmiyor/)).toBeTruthy();
    expect(crm.querySelector('[data-durum="kapali"]')).toBeNull();
    fireEvent.change(screen.getByLabelText('Ortam'), { target: { value: 'QA' } });
    expect(screen.getAllByTestId('kopya-satiri')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Ortam'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('JBoss nesli'), { target: { value: '8' } });
    expect(screen.getAllByTestId('kopya-satiri')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('JBoss nesli'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Uygulama ya da sunucu ara'), {
      target: { value: 'p9' }
    });
    const s = screen.getAllByTestId('kopya-satiri');
    expect(s).toHaveLength(1);
    expect(within(s[0]).getByText('ESKI')).toBeTruthy();
  });

  it('KDT3 bağlantılar: Bulgular, Retirement, sunucu paneli', async () => {
    const onGoFindings = vi.fn();
    const onRetirement = vi.fn();
    render(<KopyaDurumuTab onGoFindings={onGoFindings} onRetirement={onRetirement} />);
    const pay = (await screen.findAllByTestId('kopya-satiri'))[0];
    fireEvent.click(within(pay).getByRole('button', { name: 'Bulgular' }));
    expect(onGoFindings).toHaveBeenCalledWith({
      code: 'KOPYA_TUTARSIZ',
      q: 'JBoss7 PAY:',
      envGroup: 'Production'
    });
    fireEvent.click(within(pay).getByRole('button', { name: 'Retirement #12' }));
    expect(onRetirement).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('kopya-satiri')[1].textContent).toMatch(/OpenShift: eski-prod/);
    fireEvent.click(within(pay).getByRole('button', { name: 'P3' }));
    expect(screen.getByTestId('sunucu-paneli').textContent).toBe('P3');
    // satir acilimi: butun kopyalar
    fireEvent.click(within(pay).getByRole('button', { name: 'PAY' }));
    expect(screen.getByRole('button', { name: 'P1' })).toBeTruthy();
    expect(
      screen.getAllByText(/auto-start kapalı · stopped · auto-start öteki kopyalardan farklı/)
    ).toHaveLength(1);
  });

  it('KDT4 CSV: grup başına satır; saf süzgeç ve CSV', async () => {
    render(<KopyaDurumuTab />);
    await screen.findAllByTestId('kopya-satiri');
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    expect(csvM.downloadCsv).toHaveBeenCalledTimes(1);
    const [ad, baslik, satirlar] = csvM.downloadCsv.mock.calls[0];
    expect(ad).toBe('server-hub_kopya-durumu');
    expect(baslik[3]).toBe('Çalışan');
    expect(satirlar.map((r: unknown[]) => r[0])).toEqual(['PAY', 'ESKI']);
    const c = kdCsv([CRM]);
    expect(c.satirlar[0].slice(3, 8)).toEqual([1, 0, 1, 2, 'hayır']);
    expect(c.satirlar[0][10]).toBe(
      'Q1:çalışıyor/auto-start açık Q2:bilinmiyor/auto-start açık/bayat'
    );
    expect(
      kdSuz([PAY, ESKI, CRM], { yalnizTutarsiz: false, env: 'all', gen: 'all', q: 'q2' })
    ).toEqual([CRM]);
  });

  it('KDT5 gizli sekmede istek yok', async () => {
    render(
      <SekmeKabi id="kopyadurumu" etkin="findings">
        <KopyaDurumuTab />
      </SekmeKabi>
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(m.kopyaDurumu).not.toHaveBeenCalled();
  });

  it('KDT6 sekme kaydı: liste, görünürlük anahtarı, SekmeKabi, seed, Bulgular q süzgeci', () => {
    const kok = path.resolve(__dirname, '..', '..', '..', '..');
    const sh = fs.readFileSync(
      path.join(kok, 'src', 'components', 'server_hub', 'ServerHubPage.tsx'),
      'utf8'
    );
    expect(sh).toMatch(/\{ id: 'kopyadurumu', label: 'Kopya Durumu' \}/);
    expect(sh).toMatch(/canSee\('tab:serverhub:kopyadurumu'\)/);
    expect(sh).toMatch(/\(t\.id !== 'kopyadurumu' \|\| kopyaDurumuGorur\)/);
    expect(sh).toMatch(
      /kopyaDurumuGorur && acilan\.has\('kopyadurumu'\) && \(\s*<SekmeKabi id="kopyadurumu" etkin=\{tab\}>\s*<KopyaDurumuTab\s/
    );
    expect(sh).toMatch(/useState\(initial\?\.q \|\| ''\)/);
    const seed = fs.readFileSync(path.join(kok, 'server', 'db', 'mssql-setup.cjs'), 'utf8');
    expect(sh).toMatch(/onGoFindings=\{goFindings\}\s+onRetirement=/);
    expect(seed).toMatch(
      /element_key: 'tab:serverhub:kopyadurumu',\s*element_type: 'tab',\s*parent_key: 'ServerHub',[\s\S]{0,80}default_visible: 1/
    );
    const tab = fs.readFileSync(
      path.join(kok, 'src', 'components', 'server_hub', 'KopyaDurumuTab.tsx'),
      'utf8'
    );
    expect(tab).not.toMatch(/Vazge/);
  });

  it('KDT7 yenileme hatası eski verinin üstünde görünür; Yenile istek sürerken kapalı', async () => {
    render(<KopyaDurumuTab />);
    await screen.findAllByTestId('kopya-satiri');
    let coz: (v: unknown) => void = () => undefined;
    m.kopyaDurumu.mockReturnValueOnce(new Promise((r) => (coz = r)));
    const yenile = screen.getByRole('button', { name: /Yenile/ });
    fireEvent.click(yenile);
    expect((yenile as HTMLButtonElement).disabled).toBe(true);
    coz({ ok: false, message: 'Server Hub okunamadı', gruplar: [] });
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Yenileme başarısız: Server Hub okunamadı/
    );
    expect(screen.getAllByTestId('kopya-satiri')).toHaveLength(2);
    expect((yenile as HTMLButtonElement).disabled).toBe(false);
  });

  it('KDT8 çubuk sırası ve biçimi, PROD düğmesi, ortam sırası, taramadan düşen, panel aç / kapa', async () => {
    const KARISIK = grup(
      'KAR',
      'PROD',
      [
        kopya('A1', 'kapali'),
        kopya('A2', 'bilinmiyor', { fresh: false }),
        kopya('A3', 'calisiyor')
      ],
      { anahtar: 'PROD|7|kar', dusen: [{ host: 'A9', scanDate: '2026-11-10' }] }
    );
    const DEV = grup('DV', 'DEV', [kopya('D1', 'calisiyor'), kopya('D2', 'kapali')], {
      anahtar: 'DEV|7|dv'
    });
    m.kopyaDurumu.mockReset().mockResolvedValue({
      ...yanit(),
      capraz: {
        ocp: { okunamadi: true, uygulama: 0 },
        kullanim: { okunamadi: false, olcum: 0 },
        retirement: { okunamadi: false, hedef: 0 }
      },
      gruplar: [KARISIK, DEV, PAY, ESKI, CRM]
    });
    render(<KopyaDurumuTab />);
    const kar = (await screen.findAllByTestId('kopya-satiri'))[0];
    const p = [...kar.querySelectorAll('[role="img"] [data-durum]')] as HTMLElement[];
    expect(p.map((x) => x.getAttribute('data-durum'))).toEqual([
      'calisiyor',
      'kapali',
      'bilinmiyor'
    ]);
    // çalışıyor dolu; kapalı içi boş kalın kenar; bilinmiyor kesik kenar (renk körlüğünde biçimle ayrılır)
    expect(
      p.map((x) => [x.style.background.includes('var('), x.style.borderStyle, x.style.borderColor])
    ).toEqual([
      [true, 'solid', 'var(--status-success)'],
      [false, 'solid', 'var(--status-danger)'],
      [false, 'dashed', 'var(--status-neutral)']
    ]);
    expect(within(kar).getByText(/\+1 taramadan düştü/)).toBeTruthy();
    expect(screen.getByTestId('kopya-kaynak-notu').textContent).toMatch(
      /^OpenShift kaynağı okunamadı/
    );
    const ortam = screen.getByLabelText('Ortam') as HTMLSelectElement;
    expect([...ortam.options].map((o) => o.value)).toEqual(['all', 'PROD', 'QA', 'DEV']);
    fireEvent.click(screen.getByRole('button', { name: /PROD’da 2 tutarsız grup/ }));
    expect(ortam.value).toBe('PROD');
    expect(
      screen
        .getAllByTestId('kopya-satiri')
        .map((s) => within(s).getAllByRole('button')[0].textContent)
    ).toEqual(['KAR', 'PAY', 'ESKI']);
    fireEvent.click(within(kar).getByRole('button', { name: 'A1' }));
    expect(screen.getByTestId('sunucu-paneli').textContent).toBe('A1');
    fireEvent.click(within(kar).getByRole('button', { name: 'A1' }));
    expect(screen.queryByTestId('sunucu-paneli')).toBeNull();
  });

  it('KDT13 sunucu paneli yalnız o sunucunun etiketlerini okur; okunamazsa sebebi panele geçer', async () => {
    m.retireEtiketleri.mockResolvedValue({ ok: false, message: 'HTTP 503' });
    render(<KopyaDurumuTab />);
    const pay = (await screen.findAllByTestId('kopya-satiri'))[0];
    expect(m.retireEtiketleri).not.toHaveBeenCalled();
    fireEvent.click(within(pay).getByRole('button', { name: 'P3' }));
    const panel = screen.getByTestId('sunucu-paneli');
    await waitFor(() => expect(panel).toHaveAttribute('data-etiket', 'HTTP 503'));
    expect(m.retireEtiketleri).toHaveBeenCalledWith(false, 'P3');
    m.retireEtiketleri.mockResolvedValue({ ok: true, etiketler: [], kurallar: [] });
    fireEvent.click(panel);
    await waitFor(() => expect(panel).toHaveAttribute('data-etiket', 'okundu'));
    expect(m.retireEtiketleri).toHaveBeenLastCalledWith(true, 'P3');
  });

  it('KDT9 düğme: UYGUN, 0/N metni, PASIF + neden, YOK ve karar yok', async () => {
    m.kopyaDurumu.mockReset().mockResolvedValue({
      ...yanit(),
      gruplar: [
        { ...PAY, kapat: kapatKarari('UYGUN', 1) },
        { ...ESKI, kapat: { ...kapatKarari('PASIF', 0), neden: 'bilinmiyor kopya var (P8)' } },
        { ...SIFIR, kapat: kapatKarari('UYGUN', 0) },
        { ...DORT, kapat: kapatKarari('YOK', 0) },
        CRM
      ]
    });
    render(<KopyaDurumuTab />);
    await screen.findAllByTestId('kopya-satiri');
    fireEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
    const satir = (app: string) =>
      screen
        .getAllByTestId('kopya-satiri')
        .find((r) => within(r).getAllByRole('button')[0].textContent === app) as HTMLElement;
    const pay = within(satir('PAY')).getByRole('button', {
      name: 'Durdur + auto-start kapat'
    }) as HTMLButtonElement;
    expect(pay.disabled).toBe(false);
    expect(pay.getAttribute('data-kapat')).toBe('uygun');
    const eski = within(satir('ESKI')).getByRole('button', {
      name: 'Durdur + auto-start kapat'
    }) as HTMLButtonElement;
    expect(eski.disabled).toBe(true);
    const tanim = eski.getAttribute('aria-describedby') || '';
    expect(tanim).toBeTruthy();
    expect(document.getElementById(tanim)?.textContent).toBe('bilinmiyor kopya var (P8)');
    expect((eski.parentElement as HTMLElement).title).toBe('bilinmiyor kopya var (P8)');
    const sifir = within(satir('SIF')).getByRole('button', {
      name: 'Auto-start kapat'
    }) as HTMLButtonElement;
    expect(sifir.disabled).toBe(false);
    expect(satir('DRT').querySelector('[data-kapat]')).toBeNull();
    expect(satir('CRM').querySelector('[data-kapat]')).toBeNull();
    // saf
    expect(kapatDugmesi(CRM, null)).toEqual({ tur: 'yok' });
    expect(kapatDugmesi({ ...DORT, kapat: kapatKarari('YOK', 0) }, null)).toEqual({ tur: 'yok' });
    expect(kapatDugmesi({ ...PAY, kapat: kapatKarari('UYGUN', 1) }, null)).toMatchObject({
      tur: 'uygun',
      metin: 'Durdur + auto-start kapat'
    });
    expect(kapatDugmesi({ ...SIFIR, kapat: kapatKarari('PASIF', 0) }, null)).toMatchObject({
      tur: 'pasif',
      metin: 'Auto-start kapat'
    });
    expect(kapatDugmesi({ ...PAY, kapat: kapatKarari('UYGUN', 1) }, 4)).toMatchObject({
      tur: 'pasif',
      neden: 'Kopya kapatma işi #4 sürüyor; bitince yeniden deneyin.'
    });
  });

  it('KDT10 aktif kopya kapatma işi: bütün düğmeler pasif, iş paneli açık', async () => {
    const is = {
      id: 7,
      durum: 'CALISIYOR',
      olusturan: 'ayse',
      onaylayan: 'ayse',
      iptalEden: null,
      ustSinir: 20,
      aday: 1,
      planGecti: 1,
      dusen: 0,
      ok: 0,
      skip: 0,
      fail: 0,
      hata: null,
      createdAt: null,
      planBitisAt: null,
      onayAt: null,
      bitisAt: null
    };
    m.kopyaKapatListe.mockReset().mockResolvedValue({ ok: true, aktif: is, son: [] });
    m.kopyaKapatDurum.mockResolvedValue({ ok: true, is, grup: null, ogeler: [] });
    m.kopyaDurumu.mockReset().mockResolvedValue({
      ...yanit(),
      gruplar: [{ ...PAY, kapat: kapatKarari('UYGUN', 1) }]
    });
    render(<KopyaDurumuTab />);
    await screen.findByTestId('kopya-kapat-paneli');
    const dugme = () =>
      within(screen.getAllByTestId('kopya-satiri')[0]).getByRole('button', {
        name: 'Durdur + auto-start kapat'
      }) as HTMLButtonElement;
    await waitFor(() => expect(dugme().disabled).toBe(true));
    expect(screen.getAllByTestId('kopya-satiri')[0].textContent).toMatch(
      /Kopya kapatma işi #7 sürüyor/
    );
    expect(m.kopyaKapatDurum).toHaveBeenCalledWith(7);
  });

  it('KDT11 UYGUN düğme önizleme panelini açar; Kapat kapatır', async () => {
    m.kopyaDurumu.mockReset().mockResolvedValue({
      ...yanit(),
      gruplar: [{ ...PAY, kapat: kapatKarari('UYGUN', 1) }]
    });
    render(<KopyaDurumuTab />);
    const s = (await screen.findAllByTestId('kopya-satiri'))[0];
    expect(screen.queryByTestId('kopya-kapat-paneli')).toBeNull();
    fireEvent.click(within(s).getByRole('button', { name: 'Durdur + auto-start kapat' }));
    const panel = screen.getByTestId('kopya-kapat-paneli');
    expect(within(panel).getByTestId('kk-plan').textContent).toMatch(
      /P1.*durdur \+ auto-start kapat/
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByTestId('kopya-kapat-paneli')).toBeNull();
  });

  it('KDT12 toplu seçim: kutular, çubuk, hepsini seç, toplu panel, tavan ve aktif iş', async () => {
    const payK = { ...PAY, kapat: { ...kapatKarari('UYGUN', 1), prod: true } };
    const sifK = { ...SIFIR, kapat: kapatKarari('UYGUN', 0) };
    const eskiK = { ...ESKI, kapat: kapatKarari('PASIF', 0) };
    m.kopyaDurumu.mockReset().mockResolvedValue({ ...yanit(), gruplar: [payK, eskiK, sifK, CRM] });
    render(<KopyaDurumuTab />);
    await screen.findAllByTestId('kopya-satiri');
    fireEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
    expect(screen.getAllByTestId('kk-sec')).toHaveLength(2);
    const cubuk = screen.getByTestId('kk-toplu-cubuk');
    const toplu = () => screen.getByTestId('kk-toplu-dugme') as HTMLButtonElement;
    expect(toplu().disabled).toBe(true);
    expect(toplu().title).toBe('Önce tablodan en az bir grup seçin.');
    fireEvent.click(screen.getByRole('checkbox', { name: /PAY \(PROD, JBoss 7\)/ }));
    expect(cubuk.textContent).toMatch(/seçili 1 grup · 1 \/ 20 JVM · 1 PROD grup/);
    fireEvent.click(within(cubuk).getByRole('button', { name: /Uygunların hepsini seç \(2\)/ }));
    expect(cubuk.textContent).toMatch(/seçili 2 grup · 2 \/ 20 JVM/);
    // süzgeç: yalnız ekrandaki satırlar sayılır
    fireEvent.change(screen.getByLabelText('Ortam'), { target: { value: 'TEST' } });
    expect(screen.getByTestId('kk-toplu-cubuk').textContent).toMatch(/seçili 1 grup/);
    fireEvent.change(screen.getByLabelText('Ortam'), { target: { value: 'all' } });
    expect(toplu().disabled).toBe(false);
    fireEvent.click(toplu());
    const panel = screen.getByTestId('kopya-kapat-paneli');
    expect(within(panel).getAllByTestId('kk-toplu-grup')).toHaveLength(2);
    expect(within(panel).getByRole('heading').textContent).toMatch(
      /Toplu durdur \+ auto-start kapat — 2 grup \(PAY, SIF\)/
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByTestId('kopya-kapat-paneli')).toBeNull();
    fireEvent.click(
      within(screen.getByTestId('kk-toplu-cubuk')).getByRole('button', { name: 'Seçimi temizle' })
    );
    expect(screen.getByTestId('kk-toplu-cubuk').textContent).toMatch(/seçili 0 grup/);
    // saf: tavan, aktif iş, PASIF satır seçime girmez
    const cok = {
      ...payK,
      kapat: {
        ...payK.kapat,
        ogeler: Array.from({ length: KK_TOPLU_JVM_AZAMI + 1 }, (_, i) => ({
          ...payK.kapat.ogeler[0],
          host: `H${i}`
        }))
      }
    };
    const hepsi = new Set([cok.anahtar, sifK.anahtar, eskiK.anahtar]);
    expect(kdTopluSecim([cok, sifK, eskiK], hepsi, null)).toMatchObject({
      jvm: 22,
      prod: 1,
      engel: 'Tek işte en çok 20 JVM (22 seçildi): seçimi azaltın.'
    });
    expect(kdTopluSecim([cok, sifK, eskiK], hepsi, null).gruplar.map((g) => g.app)).toEqual([
      'PAY',
      'SIF'
    ]);
    expect(kdTopluSecim([sifK], new Set([sifK.anahtar]), 7).engel).toBe(
      'Kopya kapatma işi #7 sürüyor; bitince yeniden deneyin.'
    );
    expect(kdTopluSecim([sifK], new Set([sifK.anahtar]), null).engel).toBeUndefined();
  });

  it('KDT14b biten iş ekrandayken açılan plan onun yerini alır', async () => {
    const biten = { id: 9, durum: 'BITTI', olusturan: 'ali', createdAt: '2026-12-16T10:00:00Z' };
    m.kopyaDurumu.mockReset().mockResolvedValue({
      ...yanit(),
      gruplar: [{ ...PAY, kapat: kapatKarari('UYGUN', 1) }]
    });
    m.kopyaKapatListe.mockReset().mockResolvedValue({ ok: true, aktif: biten, son: [] });
    m.kopyaKapatDurum.mockResolvedValue({ ok: true, is: biten, grup: null, ogeler: [] });
    render(<KopyaDurumuTab />);
    expect(await screen.findByTestId('kk-is-durumu')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Durdur + auto-start kapat' }));
    expect(screen.getByTestId('kk-plan')).toBeTruthy();
    expect(screen.queryByTestId('kk-is-durumu')).toBeNull();
  });

  it('KDT14 bir grubun ret metni sonra açılan grubun planında kalmaz', async () => {
    m.kopyaDurumu.mockReset().mockResolvedValue({
      ...yanit(),
      gruplar: [PAY, ESKI].map((g) => ({ ...g, kapat: kapatKarari('UYGUN', 1) }))
    });
    m.kopyaKapatOlustur.mockResolvedValue({ ok: false, message: 'PAY taraması bayat.' });
    render(<KopyaDurumuTab />);
    const [pay, eski] = await screen.findAllByTestId('kopya-satiri');
    const panel = () => screen.getByTestId('kopya-kapat-paneli');
    const ac = (satir: HTMLElement) =>
      fireEvent.click(within(satir).getByRole('button', { name: 'Durdur + auto-start kapat' }));
    ac(pay);
    fireEvent.click(within(panel()).getByRole('button', { name: /^Planla/ }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Planla' })
    );
    expect((await within(panel()).findByRole('alert')).textContent).toBe('PAY taraması bayat.');
    ac(eski);
    expect(within(panel()).getByRole('heading').textContent).toMatch(/ESKI/);
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });
});
