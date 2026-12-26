// src/components/server_hub/__tests__/retire-arayuz.test.tsx — Retirement etiketleri arayüzü (2026-11-06).
//
// Kullanıcı: "bulgular ekranında bir sunucuya tıklanırsa da ui simple aksiyona yönelik ve açılır kapanır
// şekilde detay gösteren gerçek sonuç gösteren şekilde olsun"; "retiere etiketi ayrı olsun bulgular ayrı
// olsun ... admin tarafından editlenebilir olsun"; "Manuel kontrol de gerekecek".
//   RA1 yardımcılar: süzgeç (yanlış alarm varsayılan gizli), komut yer tutucusu, Retirement uygulama adı,
//       doğrulama adımları (tekil, dolu), zincir katmanı, EAR durumu "temiz" demez, yeşil yalnız doğrulandı
//   RA2 etiket listesi: satır açılır, düşme nedenleri, komutlar konuyla dolu; Retirement düğmesi yalnız
//       KESİN + DOĞRULANDI; kök girdisi Retirement konusu değil; Uygulama Envanteri okunamadı bandı
//   RA3 manuel kontrol: not zorunlu, imza gider, 409 listeyi yeniler, kayıtlar okunamazken form yok, geri al
//   RA4 sunucu paneli: yalnız "Ne yapmalı" açık; zincir kartı (parametre farkı, EAR, web katmanı, trafik);
//       bağsız EAR; doğrulama adımları dolu; auto-start düğmesi; okunamadı -> LoadError
//   RA5 Bulgular: sunucuya tıklayınca panel satırın altında açılır / kapanır; Retirement etiketleri görünümü
//   RA6 Kurallar: etiket seviyesi gerekçesiz kaydedilmez; yok sayma listesi kaydı
//   RA7 Retirement: etiketten gelen öneri kayıt formunu uygulama adı ve notla açar, keşif başlar
//   RA8 Faz 2: zincir kartında deployment satırı (kontrol kapalı / JVM kapalı / yok / FAILED / ölçülemedi)
//   RA9 etiket tablosu: kural sözlüğü (ad + koşul + şu anki seviye), hızlı süzgeç (yanlış alarm varsayılan
//       gizli, sayılar), sütun süzgeci dropdown'u (Etiket / Kural / Zincir), kopya tablosunda kural adı
//   RA12 sunucu paneli özeti (2026-11-07): beş kart, kart kendi bölümünü açar; sonraki adım (yeniden tara, elle
//       kontrol, etiketler); elle kapatılan bölüm izlenir; zincir kartı önce rozet, ayrıntı kapalı; detay
//       verilince ayrıntı yeniden istenmez
//   RA11 Bulgular tablosu EarTablo (2026-11-07): üst seçiciler ön süzgeç, sütun süzgeci üstüne; hazır görünüm;
//       CSV süzülenlerin tamamı; İşlem düğmesi satırı açmaz, tek (host, jvm) için onay ister
//   RA10 çapraz kontrol (2026-11-06): çok kurallı etiket tek kurala göre süzülür (değer listesi her kuralı
//       ayrı sayar, CSV birleşik metin); Retirement kolonu (#kayıt · hedef durumu) süzülür; yeni hızlı
//       çipler (auto-start uyumsuz, çapraz kontrol, Retirement kaydı var); okunamayan çapraz kaynak bandı
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import type { ShHostDetail, ShRetireEtiket, ShRetireSonuc, ShKurallar } from '@/api/serverHubApi';

// Liste ucu OZET doner (kopyalar yok); ayrinti ucu tam etiketi buradan verir.
const TAM = new Map<string, ShRetireEtiket>();

const m = vi.hoisted(() => ({
  findings: vi.fn(),
  host: vi.fn(),
  retireEtiketleri: vi.fn(),
  retireEtiketAyrinti: vi.fn(),
  retireKontrol: vi.fn(),
  jvmAutoStart: vi.fn(),
  kurallar: vi.fn(),
  etiketSeviyesi: vi.fn(),
  kokYoksay: vi.fn(),
  iliskiKarar: vi.fn(),
  iliskiKararlar: vi.fn(),
  seviyeDegistir: vi.fn(),
  limitDegistir: vi.fn()
}));
const rt = vi.hoisted(() => ({ list: vi.fn(), config: vi.fn(), discover: vi.fn(), apps: vi.fn() }));
const toastM = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const csvM = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', async (orig) => ({
  ...(await orig<typeof import('@/utils/csv')>()),
  downloadCsv: csvM
}));
vi.mock('@/api/serverHubApi', async (orig) => ({
  ...(await orig<typeof import('@/api/serverHubApi')>()),
  serverHubApi: m
}));
vi.mock('@/api/retirementApi', async (orig) => ({
  ...(await orig<typeof import('@/api/retirementApi')>()),
  retirementApi: rt
}));
vi.mock('@/hooks/useToast', () => ({ toast: toastM }));
vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn(), jobs: [] })
}));

import RetireEtiketleriGorunum, { KontrolFormu } from '@/components/server_hub/RetireEtiketleri';
import SunucuPaneli from '@/components/server_hub/SunucuPaneli';
import { FindingsTab, SunucuRetireKanit } from '@/components/server_hub/ServerHubPage';
import RetirementAnaliziSekmesi from '@/components/server_hub/RetirementAnaliziSekmesi';
import { KodGorunurSaglayici } from '@/components/server_hub/kodGorunurlugu';
import KurallarTab from '@/components/server_hub/KurallarTab';
import RetirementTab from '@/components/server_hub/RetirementTab';
import * as shOnbellek from '@/components/server_hub/shOnbellek';
import {
  KONTROL_DURUM,
  ETIKET_SEVIYE,
  komutDoldur,
  retirementUygulamasi,
  dogrulamaAdimlari,
  zincirKartlari,
  earDurumMetni,
  bulgudanJvm,
  deploymentMetni
} from '@/components/server_hub/retireEtiket';

const APP = 'ORCJAP01';
const WEB = 'ORCJWP01';
const KURALLAR: ShRetireSonuc['kurallar'] = [
  {
    kural: 'R1',
    tur: 'JVM',
    ad: 'Kapalı + auto-start açık + trafik yok',
    kosul: 'k1',
    varsayilan: 'KESIN',
    gecerli: 'KESIN',
    degistiren: null,
    zaman: null,
    aciklama: '',
    dogrulama: {
      neden: 'N-R1',
      eksik: 'E-R1',
      kontrol: [
        'jboss-cli.sh --command="ls host=master/server-config=<JVM>"',
        'zgrep x <ACCESS_LOG>*'
      ]
    }
  },
  {
    kural: 'R4',
    tur: 'GIRDI',
    ad: 'Kökte .ear ile bitmeyen girdi',
    kosul: 'k4',
    varsayilan: 'SUPHELI',
    gecerli: 'SUPHELI',
    degistiren: null,
    zaman: null,
    aciklama: '',
    dogrulama: { neden: 'N-R4', eksik: 'E-R4', kontrol: ['ls -la /vhosting/<GIRDI>'] }
  }
];
const etiket = (o: Partial<ShRetireEtiket> = {}): ShRetireEtiket => ({
  anahtar: 'JVM|OLDAPP|PROD|7',
  tur: 'JVM',
  ad: 'oldapp',
  ortam: 'PROD',
  gen: 7,
  nesil: null,
  kok: null,
  seviye: 'KESIN',
  hamSeviye: 'KESIN',
  kurallar: ['R1'],
  nedenler: [],
  notlar: [],
  tier: ['3'],
  hostlar: [APP],
  kopyalar: [
    {
      host: APP,
      kurallar: ['R1'],
      gen: 7,
      calisiyor: false,
      autoStart: 'true',
      trafik: 'NO_RECENT_TRAFFIC',
      esleme: 'WEB_APP',
      tier: '3',
      taze: true,
      web: [
        {
          host: WEB,
          vhost: 'oldapp.bmw.local',
          trafik: 'NO_RECENT_TRAFFIC',
          istek7g: 0,
          log: '/l/oldapp',
          tur: 'WEB_APP'
        }
      ],
      engel: null
    }
  ],
  imza: 'a'.repeat(32),
  kontrol: null,
  durum: 'BEKLIYOR',
  retirementHazir: false,
  ...o
});
const GIRDI = etiket({
  anahtar: 'GIRDI|ESKI.war|PROD|/vhosting',
  tur: 'GIRDI',
  ad: 'ESKI.war',
  gen: null,
  kok: '/vhosting',
  seviye: 'SUPHELI',
  hamSeviye: 'SUPHELI',
  kurallar: ['R4'],
  tier: [],
  kopyalar: [
    {
      host: APP,
      kurallar: ['R4'],
      kok: '/vhosting',
      tip: 'F',
      hedef: null,
      taranma: '2026-11-06T02:00:00Z'
    }
  ],
  imza: 'b'.repeat(32)
});
const sonuc = (etiketler: ShRetireEtiket[], o: Partial<ShRetireSonuc> = {}): ShRetireSonuc => ({
  ok: true,
  kurallar: KURALLAR,
  etiketler: etiketler.map((e) => {
    TAM.set(e.anahtar, e);
    const { kopyalar, ...oz } = e;
    return { ...oz, kopyaSayisi: kopyalar.length };
  }),
  ozet: {
    toplam: etiketler.length,
    kesin: 1,
    supheli: 1,
    dusurulen: 0,
    bekliyor: 1,
    dogrulandi: 0,
    yanlisAlarm: 0,
    retirementHazir: 0
  },
  ear: { okunamadi: false, hostSayisi: 1 },
  kontrolOkunamadi: false,
  ...o
});
const HOST = (o: Partial<ShHostDetail> = {}): ShHostDetail =>
  ({
    host: APP,
    scanDate: '2026-11-06',
    fresh: true,
    products: ['JBOSS7'],
    status: 'danger',
    counts: { danger: 1, warning: 1, info: 0 },
    wallS: 1,
    cpuS: 0.1,
    vhosts: [],
    unusedIps: 0,
    topFinding: null,
    findings: [
      {
        severity: 'danger',
        area: 'jvm',
        code: 'STOPPED_AUTOSTART_ON',
        text: "JBoss7 oldapp kapalı ama auto-start AÇIK — reboot'ta açılacak",
        fix: { action: 'jboss_autostart_off', gen: 7, jvm: 'oldapp' },
        dogrulama: {
          neden: 'N-SA',
          eksik: 'E-SA',
          kontrol: ['jboss-cli.sh --command="ls host=master/server-config=<JVM>"']
        }
      },
      {
        severity: 'warning',
        area: 'ear',
        code: 'EAR_WAR_YOK',
        text: '/vhosting/BOS.ear: EAR içinde WAR yok',
        fix: null,
        ear: { kok: '/vhosting', ad: 'BOS.ear' },
        dogrulama: { neden: 'N-EW', eksik: 'E-EW', kontrol: ['ls -la /vhosting/<EAR>'] }
      }
    ],
    jvms: [
      {
        gen: 7,
        name: 'oldapp',
        group: 'g',
        running: false,
        autoStart: 'true',
        serverState: 'stopped',
        ports: [],
        argFark: 1,
        tier: '3',
        req24h: null,
        req7d: null,
        matchKind: null,
        vhosts: [
          {
            host: WEB,
            product: 'IHS',
            serverName: 'oldapp.bmw.local',
            req24h: 0,
            req7d: 0,
            hc24h: 1,
            sampled: false,
            trafficState: 'NO_RECENT_TRAFFIC'
          }
        ]
      },
      {
        gen: 7,
        name: 'yerel',
        group: 'g',
        running: true,
        autoStart: 'true',
        serverState: 'running',
        ports: [],
        req24h: null,
        req7d: null,
        matchKind: null,
        vhosts: [
          {
            host: APP,
            product: 'IHS',
            serverName: 'yerel.local',
            req24h: 1,
            req7d: 12,
            hc24h: 1,
            sampled: false,
            trafficState: 'ACTIVE'
          }
        ]
      }
    ],
    ear: {
      durum: 'VAR',
      taranma: '2026-11-06T02:00:00Z',
      yasGun: 0,
      uygulamalar: [
        {
          kok: '/vhosting',
          ad: 'ODEME.ear',
          jboss: '7',
          durum: 'TAM',
          warSayisi: 2,
          xml: { durum: 'VAR', jvmler: [{ ad: 'oldapp' }] }
        },
        {
          kok: '/vhosting',
          ad: 'BOS.ear',
          jboss: '7',
          durum: 'TAM',
          warSayisi: 0,
          xml: { durum: 'JVM_YOK', neden: 'TANIM_YOK' }
        }
      ]
    },
    retireAdaylari: [],
    init: [],
    jboss: [],
    web: [],
    ips: [],
    sshd: null,
    ...o
  }) as unknown as ShHostDetail;

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  Object.values(rt).forEach((f) => f.mockReset());
  toastM.success.mockReset();
  toastM.error.mockReset();
  shOnbellek._sifirlaForTest();
  TAM.clear();
  // EarTablo sütun süzgeçlerini localStorage'da tutar: testler birbirine sızmasın.
  window.localStorage.clear();
  m.retireEtiketAyrinti.mockImplementation(async (anahtar: string) =>
    TAM.has(anahtar)
      ? { ok: true, etiket: TAM.get(anahtar) }
      : { ok: false, message: 'etiket yok', _httpStatus: 409 }
  );
});

describe('RA1 yardımcılar', () => {
  it('komut yer tutucusu, Retirement adı, JVM adı', () => {
    expect(komutDoldur('a <JVM> b <EAR> c <X>', { JVM: 'j1' })).toBe('a j1 b <EAR> c <X>');
    expect(retirementUygulamasi({ tur: 'EAR', ad: 'ODEME.EAR' })).toBe('ODEME');
    expect(retirementUygulamasi({ tur: 'JVM', ad: 'oldapp' })).toBe('oldapp');
    expect(retirementUygulamasi({ tur: 'GIRDI', ad: 'x.bak' })).toBeNull();
    expect(bulgudanJvm('JBoss8 odeme çalışıyor')).toBe('odeme');
    expect(bulgudanJvm('/vhosting/X.ear: ...')).toBeNull();
  });
  it('doğrulama adımları tekil ve konuyla dolu', () => {
    const h = HOST();
    // Ayni bulgu iki kez gelse de komut bir kez yazilir.
    const a = dogrulamaAdimlari([...h.findings, h.findings[0]], [etiket()], KURALLAR, bulgudanJvm);
    expect(a.map((x) => x.baslik)).toEqual([
      'STOPPED_AUTOSTART_ON',
      'EAR_WAR_YOK',
      'R1 · Kapalı + auto-start açık + trafik yok'
    ]);
    expect(a[0].komutlar).toEqual(['jboss-cli.sh --command="ls host=master/server-config=oldapp"']);
    expect(a[1].komutlar).toEqual(['ls -la /vhosting/BOS.ear']);
    expect(a[2].komutlar).toEqual([
      'jboss-cli.sh --command="ls host=master/server-config=oldapp"',
      'zgrep x /l/oldapp*'
    ]);
  });
  it('zincir: ayrı web / aynı sunucu / eşlenemedi; bağsız EAR', () => {
    const z = zincirKartlari(HOST());
    expect(z.kartlar.map((k) => [k.jvm.name, k.katman, k.earlar.map((u) => u.ad)])).toEqual([
      ['oldapp', 'ayri-web', ['ODEME.ear']],
      ['yerel', 'ayni-sunucu', []]
    ]);
    expect(z.bagsizEarlar.map((u) => u.ad)).toEqual(['BOS.ear']);
    const es = zincirKartlari(
      HOST({ jvms: [{ ...HOST().jvms[0], vhosts: [] }], ear: { durum: 'ESKI', yasGun: 50 } })
    );
    expect(es.kartlar[0].katman).toBe('eslenemedi');
    expect(es.bagsizEarlar).toEqual([]); // eski EAR verisi zincire girmez
  });
  it('EAR durumu "temiz" demez; yeşil yalnız doğrulandı', () => {
    for (const e of [null, { durum: 'YOK' as const }, { durum: 'OKUNAMADI' as const }]) {
      expect(earDurumMetni(e)).toMatch(/“temiz” demek değil/);
    }
    expect(earDurumMetni({ durum: 'ESKI', yasGun: 40 })).toMatch(/eski \(40 gün\)/);
    const yesil = [...Object.entries(KONTROL_DURUM), ...Object.entries(ETIKET_SEVIYE)]
      .filter(([, b]) => b.ton === 'iyi')
      .map(([k]) => k);
    expect(yesil).toEqual(['DOGRULANDI']);
  });
});

describe('RA2 etiket listesi', () => {
  it('satır açılır: komutlar dolu; Retirement düğmesi yalnız KESİN + DOĞRULANDI', async () => {
    const onR = vi.fn();
    const hazir = etiket({
      durum: 'DOGRULANDI',
      retirementHazir: true,
      kontrol: {
        sonuc: 'DOGRULANDI',
        aciklama: 'CMDB kapalı',
        isaretleyen: 'ayse',
        zaman: '2026-11-06T09:00:00Z'
      }
    });
    const { rerender } = render(
      <RetireEtiketleriGorunum
        veri={sonuc([etiket(), GIRDI])}
        yukleniyor={false}
        onYenile={vi.fn()}
        onRetirementAc={onR}
      />
    );
    const liste = screen.getByTestId('retire-etiketleri');
    expect(within(liste).getByText('1–2 / 2')).toBeInTheDocument();
    fireEvent.click(within(liste).getByText('oldapp (JBoss 7)'));
    const d = await screen.findByTestId('etiket-ayrinti');
    expect(
      within(d).getByText('jboss-cli.sh --command="ls host=master/server-config=oldapp"')
    ).toBeInTheDocument();
    expect(within(d).getByText('zgrep x /l/oldapp*')).toBeInTheDocument();
    expect(within(d).queryByRole('button', { name: /Retirement kaydı aç/ })).toBeNull();
    expect(within(d).getByText(/elle “doğrulandı” işaretlenince açılabilir/)).toBeInTheDocument();
    rerender(
      <RetireEtiketleriGorunum
        veri={sonuc([hazir, GIRDI])}
        yukleniyor={false}
        onYenile={vi.fn()}
        onRetirementAc={onR}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retirement kaydı aç (oldapp)' }));
    expect(onR).toHaveBeenCalledWith(
      'oldapp',
      expect.stringContaining('ayse doğruladı — CMDB kapalı')
    );
  });
  it('düşme nedenleri; kök girdisi Retirement konusu değil; envanter okunamadı bandı', async () => {
    const dusen = etiket({ seviye: 'SUPHELI', nedenler: ['ORCJAP02: eşlenik kopya çalışıyor'] });
    const kesinGirdi = {
      ...GIRDI,
      seviye: 'KESIN' as const,
      durum: 'DOGRULANDI' as const,
      retirementHazir: true
    };
    render(
      <RetireEtiketleriGorunum
        veri={sonuc([dusen, kesinGirdi], {
          ear: { okunamadi: true, hata: 'kolon yok', hostSayisi: 0 }
        })}
        yukleniyor={false}
        onYenile={vi.fn()}
        onRetirementAc={vi.fn()}
      />
    );
    expect(
      screen.getByText(/Uygulama Envanteri okunamadı: EAR ve kök girdisi etiketleri listede YOK/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('oldapp (JBoss 7)'));
    expect(await screen.findByText('Kural “kesin” diyor ama şüpheliye indi:')).toBeInTheDocument();
    fireEvent.click(screen.getByText('/vhosting/ESKI.war'));
    expect(
      await screen.findByText('Kök girdisi Retirement akışının konusu değil; elle temizlenir.')
    ).toBeInTheDocument();
  });
});

describe('RA2b özet liste + ayrıntı', () => {
  it('liste kopya taşımaz; açılan satır ayrıntıyı çeker; etiket yoksa (409) liste yenilenir', async () => {
    const onY = vi.fn();
    const v = sonuc([etiket()]);
    expect(v.etiketler[0]).not.toHaveProperty('kopyalar');
    expect(v.etiketler[0].kopyaSayisi).toBe(1);
    const { unmount } = render(
      <RetireEtiketleriGorunum veri={v} yukleniyor={false} onYenile={onY} />
    );
    fireEvent.click(screen.getByText('oldapp (JBoss 7)'));
    const d = await screen.findByTestId('etiket-ayrinti');
    expect(await within(d).findByText(/oldapp\.bmw\.local/)).toBeInTheDocument();
    expect(m.retireEtiketAyrinti).toHaveBeenCalledWith('JVM|OLDAPP|PROD|7');
    unmount();
    TAM.clear();
    render(<RetireEtiketleriGorunum veri={v} yukleniyor={false} onYenile={onY} />);
    fireEvent.click(screen.getByText('oldapp (JBoss 7)'));
    expect(await screen.findByText('Eşlenik kopyalar okunamadı')).toBeInTheDocument();
    expect(onY).toHaveBeenCalledWith(false);
  });
});

describe('RA3 manuel kontrol', () => {
  it('not zorunlu; imza gider; başarıda yenilenir', async () => {
    const onD = vi.fn();
    m.retireKontrol.mockResolvedValue({ ok: true, etiket: null });
    render(<KontrolFormu e={etiket()} onDegisti={onD} />);
    const kaydet = screen.getByRole('button', { name: 'Kaydet' });
    fireEvent.change(screen.getByLabelText('Kontrol notu'), { target: { value: 'kısa' } });
    expect(kaydet).toBeDisabled();
    fireEvent.click(screen.getByLabelText('yanlış alarm'));
    fireEvent.change(screen.getByLabelText('Kontrol notu'), {
      target: { value: 'MQ ile tetikleniyor' }
    });
    fireEvent.click(kaydet);
    await waitFor(() => expect(onD).toHaveBeenCalled());
    expect(m.retireKontrol).toHaveBeenCalledWith({
      anahtar: 'JVM|OLDAPP|PROD|7',
      sonuc: 'YANLIS_ALARM',
      aciklama: 'MQ ile tetikleniyor',
      imza: 'a'.repeat(32)
    });
  });
  it('409: hata gösterilir ve liste yenilenir; başka hata yenilemez', async () => {
    const onD = vi.fn();
    m.retireKontrol.mockResolvedValueOnce({
      ok: false,
      message: 'kanıt değişti',
      _httpStatus: 409
    });
    render(<KontrolFormu e={etiket()} onDegisti={onD} />);
    fireEvent.change(screen.getByLabelText('Kontrol notu'), { target: { value: 'CMDB kapalı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(toastM.error).toHaveBeenCalledWith('kanıt değişti'));
    expect(onD).toHaveBeenCalledTimes(1);
    m.retireKontrol.mockResolvedValueOnce({ ok: false, message: 'kısa not', _httpStatus: 400 });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(toastM.error).toHaveBeenCalledWith('kısa not'));
    expect(onD).toHaveBeenCalledTimes(1);
  });
  it('kayıtlar okunamazken form yok; mevcut karar geri alınır', async () => {
    const { unmount } = render(
      <KontrolFormu e={etiket({ durum: 'BILINMIYOR' })} onDegisti={vi.fn()} />
    );
    expect(screen.queryByLabelText('Kontrol notu')).toBeNull();
    expect(screen.getByText(/Şimdi kayıt yazılamaz/)).toBeInTheDocument();
    unmount();
    m.retireKontrol.mockResolvedValue({ ok: true });
    const e = etiket({
      durum: 'VERI_DEGISTI',
      kontrol: { sonuc: 'DOGRULANDI', aciklama: 'eski not', isaretleyen: 'ayse', zaman: null }
    });
    render(<KontrolFormu e={e} onDegisti={vi.fn()} />);
    expect(screen.getByText(/önceki karar:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'geri al' }));
    await waitFor(() =>
      expect(m.retireKontrol).toHaveBeenCalledWith(
        expect.objectContaining({ sonuc: 'GERI_AL', aciklama: '' })
      )
    );
  });
});

describe('RA4 sunucu paneli', () => {
  it('yalnız "Ne yapmalı" açık; zincir, bağsız EAR, doğrulama, auto-start', async () => {
    m.host.mockResolvedValue({ ok: true, host: HOST() });
    m.iliskiKarar.mockResolvedValue({
      ok: true,
      tur: 'sunucu',
      siniflar: [],
      notOkunamadi: false,
      kopyalar: [],
      notlar: []
    });
    const onAS = vi.fn();
    render(
      <SunucuPaneli
        host={APP}
        retireHata=""
        retire={sonuc([etiket()])}
        onEtiketDegisti={vi.fn()}
        onAutoStart={onAS}
      />
    );
    const p = await screen.findByTestId('sunucu-paneli');
    expect(m.host).toHaveBeenCalledWith(APP);
    // Retirement Analizi rozeti: ayni karar, grafik anahtari ile (Sunucular / Bulgular / pencere)
    expect(
      await within(p).findByText('Bu sunucuda karar verilecek uygulama kopyası yok.')
    ).toBeInTheDocument();
    expect(m.iliskiKarar).toHaveBeenCalledWith(`sunucu:${APP}`);
    expect(screen.getByTestId('bolum-ne-yapmali')).toHaveAttribute('open');
    for (const id of [
      'bolum-uygulamalar',
      'bolum-bulgular',
      'bolum-etiketler',
      'bolum-dogrulama'
    ]) {
      expect(screen.getByTestId(id)).not.toHaveAttribute('open');
    }
    const ne = screen.getByTestId('bolum-ne-yapmali');
    expect(within(ne).getByText(/Uygulama Envanteri: bugün tarandı/)).toBeInTheDocument();
    fireEvent.click(within(ne).getByRole('button', { name: 'oldapp: auto-start KAPAT' }));
    expect(onAS).toHaveBeenCalledWith({
      host: APP,
      code: 'STOPPED_AUTOSTART_ON',
      fix: { action: 'jboss_autostart_off', gen: 7, jvm: 'oldapp' }
    });
    const kartlar = within(p).getAllByTestId('zincir-karti');
    expect(within(kartlar[0]).getByText('parametre farkı var')).toBeInTheDocument();
    expect(
      within(kartlar[0]).getByText(/\/vhosting\/ODEME\.ear \(2 WAR, TAM\)/)
    ).toBeInTheDocument();
    expect(within(kartlar[0]).getByText(/Web \(ayrı web sunucusu\)/)).toBeInTheDocument();
    expect(kartlar[0].textContent).toContain(
      `${WEB}/oldapp.bmw.local → NO_RECENT_TRAFFIC (0 / 7 gün)`
    );
    expect(within(kartlar[1]).getByText(/Web \(aynı sunucu\)/)).toBeInTheDocument();
    expect(
      within(screen.getByTestId('bolum-uygulamalar')).getByText(
        /\/vhosting\/BOS\.ear — 0 WAR · JVM yok \(TANIM_YOK\)/
      )
    ).toBeInTheDocument();
    const dg = screen.getByTestId('bolum-dogrulama');
    expect(
      within(dg).getAllByText('jboss-cli.sh --command="ls host=master/server-config=oldapp"').length
    ).toBeGreaterThan(0);
    expect(within(dg).getByText('ls -la /vhosting/BOS.ear')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('bolum-etiketler')).getByText('oldapp (JBoss 7)')
    ).toBeInTheDocument();
    // Kapali etiket ayrinti indirmez; acilinca bir kez indirir.
    expect(m.retireEtiketAyrinti).not.toHaveBeenCalled();
    const et = screen
      .getByTestId('bolum-etiketler')
      .querySelector('details details') as HTMLDetailsElement;
    et.open = true;
    fireEvent(et, new Event('toggle'));
    await waitFor(() => expect(m.retireEtiketAyrinti).toHaveBeenCalledTimes(1));
    expect(await within(et).findByTestId('etiket-ayrinti')).toBeInTheDocument();
  });
  it('RA4b "Kodları göster" kapalıyken panel ve etiket ayrıntısı ham kod yazmaz (2026-11-11)', async () => {
    m.host.mockResolvedValue({ ok: true, host: HOST() });
    m.iliskiKarar.mockResolvedValue({
      ok: true,
      tur: 'sunucu',
      siniflar: [],
      notOkunamadi: false,
      kopyalar: [],
      notlar: []
    });
    const ciz = async (goster: boolean) => {
      const r = render(
        <KodGorunurSaglayici goster={goster} ad={(k) => `ad-${k.length}`}>
          <SunucuPaneli
            host={APP}
            retireHata=""
            retire={sonuc([etiket()])}
            onEtiketDegisti={vi.fn()}
          />
        </KodGorunurSaglayici>
      );
      const p = await screen.findByTestId('sunucu-paneli');
      await within(p).findByText('Bu sunucuda karar verilecek uygulama kopyası yok.');
      const et = screen
        .getByTestId('bolum-etiketler')
        .querySelector('details details') as HTMLDetailsElement;
      et.open = true;
      fireEvent(et, new Event('toggle'));
      await within(et).findByTestId('etiket-ayrinti');
      const metin = p.textContent || '';
      r.unmount();
      return metin;
    };
    const acik = await ciz(true);
    expect(acik).toMatch(/R\d{1,2} · /);
    expect(acik).toContain('STOPPED_AUTOSTART_ON');
    const kapali = await ciz(false);
    expect(kapali).not.toMatch(/R\d{1,2} · /);
    expect(kapali).not.toContain('STOPPED_AUTOSTART_ON');
  });
  it('eski EAR verisi söylenir; okunamazsa LoadError', async () => {
    m.host.mockResolvedValueOnce({
      ok: true,
      host: HOST({ ear: { durum: 'ESKI', yasGun: 50 }, findings: [] })
    });
    const { unmount } = render(
      <SunucuPaneli host={APP} retireHata="" retire={sonuc([])} onEtiketDegisti={vi.fn()} />
    );
    expect(await screen.findByText(/taraması eski \(50 gün\)/)).toBeInTheDocument();
    unmount();
    m.host.mockResolvedValueOnce({ ok: false, message: 'tarama verisi yok' });
    render(<SunucuPaneli host={APP} retireHata="" retire={null} onEtiketDegisti={vi.fn()} />);
    expect(await screen.findByText(`${APP} ayrıntısı okunamadı`)).toBeInTheDocument();
  });
});

describe('Etiketler okunamadığında', () => {
  it('panel "yükleniyor" ya da "yok" demez: başlık, özet kartı ve bölüm söyler; tekrar denenir', async () => {
    m.host.mockResolvedValue({ ok: true, host: HOST() });
    const tekrar = vi.fn();
    const panel = (hata: string) => (
      <SunucuPaneli host={APP} retire={null} retireHata={hata} onEtiketDegisti={tekrar} />
    );
    const { rerender } = render(panel(''));
    const bolum = await screen.findByTestId('bolum-etiketler');
    expect(bolum).toHaveTextContent('Retirement etiketleri (…)');
    expect(bolum).toHaveTextContent('Etiketler yükleniyor…');
    rerender(panel('HTTP 503'));
    expect(bolum).toHaveTextContent('Retirement etiketleri (okunamadı)');
    expect(bolum).not.toHaveTextContent('yükleniyor');
    expect(bolum).not.toHaveTextContent('retirement etiketi yok');
    const kutu = within(bolum).getByTestId('etiketler-okunamadi');
    expect(kutu).toHaveTextContent('HTTP 503');
    fireEvent.click(within(kutu).getByText('Tekrar dene'));
    expect(tekrar).toHaveBeenCalledTimes(1);
  });

  it('bulgusuz sunucunun özeti, okunmayan etiketler için "yok" demez', async () => {
    m.host.mockResolvedValue({ ok: true, host: { ...HOST(), findings: [] } });
    const panel = (retire: ShRetireSonuc | null, hata: string) => (
      <SunucuPaneli host={APP} retire={retire} retireHata={hata} onEtiketDegisti={vi.fn()} />
    );
    const { rerender } = render(panel(null, ''));
    const okunmadi = (neden: string) =>
      `Bu sunucuda eylem gerektiren bulgu yok (retirement etiketleri: ${neden}).`;
    expect(await screen.findByText(okunmadi('…'))).toBeInTheDocument();
    rerender(panel(null, 'HTTP 503'));
    expect(screen.getByText(okunmadi('okunamadı'))).toBeInTheDocument();
    rerender(panel(sonuc([]), ''));
    expect(
      screen.getByText('Bu sunucuda eylem gerektiren bulgu ya da retirement etiketi yok.')
    ).toBeInTheDocument();
  });

  it('etiket görünümü sebebi yazar; tekrar denenince liste gelir', async () => {
    m.iliskiKararlar.mockReturnValue(new Promise(() => {}));
    m.retireEtiketleri
      .mockResolvedValueOnce({ ok: false, message: 'envanter kilitli' })
      .mockResolvedValue(sonuc([etiket()]));
    render(<RetirementAnaliziSekmesi />);
    fireEvent.click(screen.getByRole('tab', { name: /Retirement etiketleri/ }));
    const kutu = await screen.findByTestId('etiketler-okunamadi');
    expect(kutu).toHaveTextContent('envanter kilitli');
    expect(screen.getByText('Etiketler okunamadı.')).toBeInTheDocument();
    expect(screen.queryByText('Retirement etiketi yok.')).toBeNull();
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    expect(
      await screen.findByRole('tab', { name: /Retirement etiketleri \(1\)/ })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('etiketler-okunamadi')).toBeNull();
  });
});

describe('RA5 Bulgular', () => {
  it('sunucuya tıklayınca panel açılır / kapanır; etiket görünümü Retirement Analizi sekmesinde (2026-11-11)', async () => {
    m.findings.mockResolvedValue({
      ok: true,
      tableMissing: false,
      latestScan: '2026-11-06',
      findings: [
        {
          host: APP,
          products: ['JBOSS7'],
          env: 'PROD',
          envGroup: 'Production',
          scanDate: '2026-11-06',
          severity: 'danger',
          area: 'jvm',
          code: 'STOPPED_AUTOSTART_ON',
          text: 'JBoss7 oldapp kapalı',
          fixable: true,
          fix: { action: 'jboss_autostart_off', gen: 7, jvm: 'oldapp' }
        }
      ]
    });
    m.host.mockResolvedValue({ ok: true, host: HOST() });
    m.retireEtiketleri.mockResolvedValue(sonuc([etiket(), GIRDI]));
    render(<FindingsTab />);
    // Bulgular tablosu EarTablo (2026-11-07): satır düğmesi adlı ve aria-expanded taşır.
    const dugme = await screen.findByRole('button', {
      name: `${APP} · STOPPED_AUTOSTART_ON ayrıntısı`
    });
    expect(dugme).toHaveAttribute('aria-expanded', 'false');
    expect(m.retireEtiketleri).not.toHaveBeenCalled();
    fireEvent.click(dugme);
    expect(await screen.findByTestId('sunucu-paneli')).toBeInTheDocument();
    expect(dugme).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(m.retireEtiketleri).toHaveBeenCalledTimes(1));
    fireEvent.click(dugme);
    expect(screen.queryByTestId('sunucu-paneli')).toBeNull();
    // Bulgular tek başına: alt sekme yok (etiket listesi Retirement Analizi'ne taşındı).
    expect(screen.queryByRole('tab', { name: /Retirement etiketleri/ })).toBeNull();
    expect(m.retireEtiketleri).toHaveBeenCalledTimes(1);
  });

  it('Retirement Analizi sekmesi: etiket listesi ayrı görünüm, yalnız açılınca indirilir', async () => {
    m.iliskiKararlar.mockReturnValue(new Promise(() => {}));
    m.retireEtiketleri.mockResolvedValue(sonuc([etiket(), GIRDI]));
    render(<RetirementAnaliziSekmesi />);
    expect(screen.getByRole('tab', { name: 'Karar analizi' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(m.retireEtiketleri).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: /Retirement etiketleri/ }));
    expect(await screen.findByTestId('retire-etiketleri')).toBeInTheDocument();
    expect(
      await screen.findByRole('tab', { name: /Retirement etiketleri \(2\)/ })
    ).toBeInTheDocument();
    expect(m.retireEtiketleri).toHaveBeenCalledTimes(1);
  });
});

describe('RA6 Kurallar', () => {
  const kv = (): ShKurallar => ({
    ok: true,
    okunamadi: false,
    taramaTarihi: '2026-11-06',
    sayimOlculdu: true,
    alanlar: { ear: 'Uygulama (EAR)' },
    maddeler: [
      {
        id: 'ear-war',
        alan: 'ear',
        alanAd: 'Uygulama (EAR)',
        ad: 'EAR içeriği (WAR)',
        neTaranir: 'x',
        ciktilar: [
          {
            kod: 'EAR_WAR_YOK',
            kosul: 'WAR yok',
            varsayilan: 'warning',
            gecerli: 'warning',
            bulgu: 1,
            sunucu: 1,
            dogrulama: { neden: 'N-EW', eksik: 'E-EW', kontrol: ['ls -la /vhosting/<EAR>'] }
          },
          { kod: null, kosul: 'ok', varsayilan: 'ok', gecerli: 'ok' }
        ]
      }
    ],
    limitler: [],
    etiketKurallari: [
      { ...KURALLAR[1], kural: 'R2', ad: 'Kapalı + auto-start kapalı + trafik var', tur: 'JVM' }
    ],
    kokYoksay: {
      gecerli: ['scripts', 'tmp'],
      varsayilan: ['scripts', 'tmp'],
      degistiren: null,
      zaman: null,
      not: ''
    },
    gecmis: []
  });
  it('etiket seviyesi gerekçesiz kaydedilmez; yok sayma listesi kaydedilir; doğrulama görünür', async () => {
    m.kurallar.mockResolvedValue(kv());
    m.etiketSeviyesi.mockResolvedValue({ ok: true });
    m.kokYoksay.mockResolvedValue({ ok: true });
    render(<KurallarTab />);
    const b = await screen.findByLabelText('Retirement etiket kuralları');
    fireEvent.change(within(b).getByLabelText('R2 etiketi'), { target: { value: 'KESIN' } });
    const kaydet = within(b).getByRole('button', { name: 'Kaydet' });
    expect(kaydet).toBeDisabled();
    fireEvent.change(within(b).getByLabelText('R2 değişiklik gerekçesi'), {
      target: { value: 'PROD trafik testi' }
    });
    fireEvent.click(kaydet);
    await waitFor(() =>
      expect(m.etiketSeviyesi).toHaveBeenCalledWith('R2', 'KESIN', 'PROD trafik testi')
    );
    const y = screen.getByLabelText('Kökte yok sayılan girdiler');
    fireEvent.change(within(y).getByLabelText('Yok sayılan girdi adları (virgülle)'), {
      target: { value: 'scripts, tmp\nyedek' }
    });
    const yk = within(y).getByRole('button', { name: 'Kaydet (3 ad)' });
    expect(yk).toBeDisabled();
    fireEvent.change(within(y).getByLabelText('Yok sayma listesi gerekçesi'), {
      target: { value: 'yedek klasörü' }
    });
    fireEvent.click(yk);
    await waitFor(() =>
      expect(m.kokYoksay).toHaveBeenCalledWith(['scripts', 'tmp', 'yedek'], 'yedek klasörü')
    );
    expect(screen.getByText('nasıl doğrulanır?')).toBeInTheDocument();
  });
});

describe('RA7 Retirement öneri', () => {
  it('etiketten gelen öneri formu uygulama adı ve notla açar, keşif başlar', async () => {
    rt.list.mockResolvedValue({ ok: true, records: [] });
    rt.config.mockResolvedValue({ ok: false });
    rt.discover.mockResolvedValue({
      ok: true,
      base: 'oldapp',
      targets: [],
      summary: {
        total: 0,
        bySite: { Pendik: 0, Ankara: 0 },
        byEnv: {},
        webMatched: 0,
        prod: false
      }
    });
    rt.apps.mockResolvedValue({ ok: true, apps: [] });
    render(
      <RetirementTab
        oneri={{ uygulama: 'oldapp', not: 'Server Hub etiketi: ayse doğruladı', no: 1 }}
      />
    );
    await waitFor(() => expect(rt.discover).toHaveBeenCalledWith('oldapp'));
    expect(screen.getByLabelText('Not')).toHaveValue('Server Hub etiketi: ayse doğruladı');
  });
});

describe('RA8 Faz 2 deployment satırı', () => {
  const dep = (jvmler: unknown[]) =>
    HOST({ ear: { ...HOST().ear!, deployment: { kesik: false, jvmler } } as ShHostDetail['ear'] });
  const J = (o: object = {}) => ({
    name: 'yerel',
    gen: 7,
    running: true,
    runningKnown: true,
    ...o
  });
  const D = (ad: string, durum: string, deploymentlar: unknown = null) => ({
    nesil: '7',
    ad,
    durum,
    rc: 0,
    hata: null,
    deploymentlar
  });
  it('durumlar ve tonlar; yeşil yok', () => {
    expect(deploymentMetni(HOST(), J())).toEqual({
      metin: expect.stringMatching(/kontrol kapalı/),
      ton: 'notr'
    });
    expect(deploymentMetni(dep([]), J({ running: false })).metin).toMatch(/JVM kapalı/);
    expect(deploymentMetni(dep([]), J()).metin).toMatch(/ölçülmedi/);
    expect(deploymentMetni(dep([D('yerel', 'OK', [])]), J())).toEqual({
      metin: 'hiçbir deployment yok',
      ton: 'kotu'
    });
    expect(
      deploymentMetni(
        dep([
          D('yerel', 'OK', [
            { ad: 'A.ear', calisma_adi: 'A.ear', etkin: true, durum: 'OK' },
            { ad: 'B.ear', calisma_adi: null, etkin: false, durum: 'FAILED' }
          ])
        ]),
        J()
      )
    ).toEqual({ metin: 'A.ear OK · B.ear FAILED (devre dışı)', ton: 'kotu' });
    expect(deploymentMetni(dep([D('yerel', 'CLI_YOK')]), J())).toEqual({
      metin: 'ölçülemedi (CLI_YOK)',
      ton: 'uyari'
    });
    expect(
      deploymentMetni(dep([{ ...D('yerel', 'OK', []), nesil: '8' }]), J()).metin,
      'nesil ayrimi'
    ).toMatch(/ölçülmedi/);
  });
  it('panelde JVM kartında görünür', async () => {
    m.host.mockResolvedValue({
      ok: true,
      host: dep([
        D('yerel', 'OK', [{ ad: 'YEREL.ear', calisma_adi: 'YEREL.ear', etkin: true, durum: 'OK' }])
      ])
    });
    render(<SunucuPaneli host={APP} retireHata="" retire={sonuc([])} onEtiketDegisti={vi.fn()} />);
    const satirlar = await screen.findAllByTestId('deployment-satiri');
    expect(satirlar.map((x) => x.textContent)).toEqual([
      'Deployment (JBoss CLI): JVM kapalı — deployment okunmaz',
      'Deployment (JBoss CLI): YEREL.ear OK'
    ]);
  });
});

describe('RA9 etiket tablosu: sözlük, hızlı süzgeç, sütun dropdownları', () => {
  const ya = etiket({ anahtar: 'JVM|YA|PROD|7', ad: 'ya', durum: 'YANLIS_ALARM' });
  const dusen = etiket({
    anahtar: 'JVM|DUSEN|TEST|7',
    ad: 'dusen',
    ortam: 'TEST',
    seviye: 'SUPHELI',
    nedenler: ['ORCJAT02: eşlenik kopya çalışıyor']
  });
  const ciz = () =>
    render(
      <RetireEtiketleriGorunum
        veri={sonuc([etiket(), GIRDI, ya, dusen], {
          ozet: {
            toplam: 4,
            kesin: 1,
            supheli: 2,
            dusurulen: 1,
            bekliyor: 3,
            dogrulandi: 0,
            yanlisAlarm: 1,
            retirementHazir: 0
          }
        })}
        yukleniyor={false}
        onYenile={vi.fn()}
      />
    );
  it('kural sözlüğü kodu okunur adla ve şu anki seviyeyle verir', () => {
    ciz();
    const sz = screen.getByTestId('kural-sozlugu');
    expect(within(sz).getByText(/Kurallar ne demek\?/)).toBeInTheDocument();
    expect(within(sz).getByText('Kapalı + auto-start açık + trafik yok')).toBeInTheDocument();
    expect(within(sz).getByText('Kökte .ear ile bitmeyen girdi')).toBeInTheDocument();
    expect(within(sz).getAllByText('kesin').length).toBeGreaterThan(0);
  });
  it('hızlı süzgeç: yanlış alarm varsayılan gizli; düğmeler sayılı', () => {
    ciz();
    expect(screen.getByText('1–3 / 3')).toBeInTheDocument();
    expect(screen.queryByText('ya (JBoss 7)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /yanlış alarm 1/ }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('ya (JBoss 7)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /kesinden şüpheliye inen 1/ }));
    expect(screen.getByText('dusen (JBoss 7)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^hepsi/ }));
    expect(screen.getByText('1–4 / 4')).toBeInTheDocument();
  });
  it('sütun dropdownları: Etiket, Kural (okunur ad), Zincir', async () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Etiket süz' }));
    fireEvent.click(await screen.findByLabelText('Etiket: şüpheli'));
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    expect(screen.getByText('1–2 / 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Kural süz' }));
    const k = await screen.findByRole('dialog', { name: 'Kural süzgeci' });
    fireEvent.click(await within(k).findByLabelText('Kural: R4 · Kökte .ear ile bitmeyen girdi'));
    fireEvent.click(within(k).getByRole('button', { name: 'Uygula' }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('/vhosting/ESKI.war')).toBeInTheDocument();
  });
  it('zincir süzgeci: kesinden inenler', async () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Zincir süz' }));
    fireEvent.click(await screen.findByLabelText('Zincir: kesinden şüpheliye indi'));
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('dusen (JBoss 7)')).toBeInTheDocument();
  });
  it('kopya tablosunda kural kodu okunur adla', async () => {
    ciz();
    fireEvent.click(screen.getByText('oldapp (JBoss 7)'));
    const d = await screen.findByTestId('etiket-ayrinti');
    await within(d).findByText(/oldapp\.bmw\.local/);
    expect(within(d).getAllByText('Kapalı + auto-start açık + trafik yok').length).toBeGreaterThan(
      0
    );
  });
});

describe('RA10 çapraz kontrol: çok kurallı etiket, Retirement kolonu, yeni çipler, okunamayan kaynak', () => {
  const kural = (k: string, ad: string) => ({
    ...KURALLAR[0],
    kural: k,
    ad,
    varsayilan: 'SUPHELI' as const,
    gecerli: 'SUPHELI' as const
  });
  const ek = [
    kural('R8', 'Kapalı + auto-start açık'),
    kural('R9', 'Kopyalar tutarsız'),
    kural('R12', 'Retirement kaydıyla çelişiyor')
  ];
  const pay = etiket({
    anahtar: 'JVM|PAY|PROD|7',
    ad: 'pay',
    seviye: 'SUPHELI',
    hamSeviye: 'SUPHELI',
    kurallar: ['R8', 'R9', 'R12'],
    retirement: [{ kayit: 4, hedef: 9, durum: 'stopped', host: 'ORCJAP02' }]
  });
  const ciz = (o: Partial<ShRetireSonuc> = {}) =>
    render(
      <RetireEtiketleriGorunum
        veri={sonuc([etiket(), GIRDI, pay], { kurallar: [...KURALLAR, ...ek], ...o })}
        yukleniyor={false}
        onYenile={vi.fn()}
      />
    );
  it('kural süzgeci tek kurala göre seçer; değer listesi her kuralı ayrı sayar; CSV birleşik', async () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Kural süz' }));
    const k = await screen.findByRole('dialog', { name: 'Kural süzgeci' });
    expect(await within(k).findByLabelText('Kural: R9 · Kopyalar tutarsız')).toBeInTheDocument();
    expect(within(k).queryByLabelText(/Kural: R8 · .* \+ R9/)).toBeNull();
    fireEvent.click(within(k).getByLabelText('Kural: R12 · Retirement kaydıyla çelişiyor'));
    fireEvent.click(within(k).getByRole('button', { name: 'Uygula' }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('pay (JBoss 7)')).toBeInTheDocument();
    // "CSV (N)" ekrandaki süzgeçlerin TAMAMINDAN sonra kalan satırları verir (2026-11-07; eskiden sütun
    // süzgeci uygulanmıyordu ve 1 satır görünürken 3 satır iniyordu).
    csvM.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /^CSV \(1\)/ }));
    const [ad, basliklar, satirlar] = csvM.mock.calls[0] as [string, string[], string[][]];
    expect([ad, satirlar.length]).toEqual(['retirement-etiketleri', 1]);
    const satir = satirlar[0];
    expect(satir[basliklar.indexOf('Kural')]).toBe(
      'R8 · Kapalı + auto-start açık + R9 · Kopyalar tutarsız + R12 · Retirement kaydıyla çelişiyor'
    );
    expect(satir[basliklar.indexOf('Retirement')]).toBe('#4 · DURDURULDU');
  });
  it('Retirement kolonu: kayıt ve hedef durumu; süzülür', async () => {
    ciz();
    expect(screen.getByText('#4 · DURDURULDU')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retirement süz' }));
    fireEvent.click(await screen.findByLabelText('Retirement: #4 · DURDURULDU'));
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('pay (JBoss 7)')).toBeInTheDocument();
  });
  it('hızlı çipler: auto-start uyumsuz, çapraz kontrol, Retirement kaydı var (sayılı)', () => {
    ciz();
    expect(screen.getByText('1–3 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /auto-start uyumsuz \(R7\/R8\) 1/ }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('pay (JBoss 7)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /çapraz kontrol \(R9–R12\) 1/ }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retirement kaydı var 1/ }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.queryByText('oldapp (JBoss 7)')).toBeNull();
  });
  it('okunamayan çapraz kaynak bandı; hepsi okunduysa bant yok', () => {
    const ok = { okunamadi: false, hata: '' };
    const { unmount } = ciz({
      capraz: {
        ocp: { ...ok, uygulama: 3 },
        kullanim: { okunamadi: true, hata: 'timeout', olcum: 0 },
        retirement: { okunamadi: true, hata: 'x', hedef: 0 }
      }
    });
    expect(
      screen.getByText(
        /Çapraz kontrol kaynağı okunamadı: Dynatrace kullanımı \(R11’de istek\), Retirement kayıtları \(R12, Retirement kolonu\)\./
      )
    ).toBeInTheDocument();
    unmount();
    ciz({
      capraz: {
        ocp: { ...ok, uygulama: 3 },
        kullanim: { ...ok, olcum: 1 },
        retirement: { ...ok, hedef: 0 }
      }
    });
    expect(screen.queryByText(/Çapraz kontrol kaynağı okunamadı/)).toBeNull();
  });
});

describe('RA11 Bulgular tablosu (EarTablo)', () => {
  const B = (
    host: string,
    code: string,
    severity: 'danger' | 'warning' | 'info',
    area: string,
    ek = {}
  ) => ({
    host,
    products: ['JBOSS7'],
    env: host.includes('T') ? 'TEST' : 'PROD',
    envGroup: host.includes('T') ? 'Non-Production' : 'Production',
    scanDate: '2026-11-07',
    severity,
    area,
    code,
    text: `${code} metni ${host}`,
    fixable: false,
    fix: null,
    ...ek
  });
  const BULGULAR = [
    B('ORCJAP01', 'REBOOT_RISK', 'danger', 'jvm', {
      fixable: true,
      fix: { action: 'jboss_autostart_on', gen: 7, jvm: 'pay' }
    }),
    B('ORCJAP02', 'KOPYA_TUTARSIZ', 'warning', 'capraz'),
    B('ORCJAT01', 'STOPPED_AUTOSTART_ON', 'danger', 'jvm'),
    B('ORCJAP01', 'SCAN_COST', 'info', 'scan')
  ];
  beforeEach(() => {
    m.findings.mockResolvedValue({
      ok: true,
      tableMissing: false,
      latestScan: '2026-11-07',
      findings: BULGULAR
    });
  });
  it('üst seçici + sütun süzgeci + hazır görünüm + CSV', async () => {
    render(<FindingsTab />);
    expect(await screen.findByText('1–4 / 4')).toBeInTheDocument();
    // Üst seçici ön süzgeç: alan JVM.
    fireEvent.change(screen.getByLabelText('alan'), { target: { value: 'jvm' } });
    expect(screen.getByText('1–2 / 2')).toBeInTheDocument();
    // Sütun süzgeci üstüne: ortam PROD.
    fireEvent.click(screen.getByRole('button', { name: 'Ortam süz' }));
    fireEvent.click(await screen.findByLabelText('Ortam: PROD'));
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    csvM.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /^CSV \(1\)/ }));
    const [, bas, satir] = csvM.mock.calls[0] as [string, string[], string[][]];
    expect(satir).toHaveLength(1);
    // Kodlar varsayilan kapali (2026-11-11): CSV ekrandakini yazar, kolon 'Bulgu türü' + okunur ad.
    expect(satir[0][bas.indexOf('Bulgu türü')]).toBe(
      'JVM çalışıyor ama auto-start kapalı — reboot sonrası açılmaz'
    );
    // Hazır görünüm: çapraz kontrol (alan seçicisi "tümü"ne dönünce).
    fireEvent.change(screen.getByLabelText('alan'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Görünümler' }));
    fireEvent.click(screen.getByRole('button', { name: /^Çapraz kontrol/ }));
    expect(screen.getByRole('button', { name: 'Görünüm: Çapraz kontrol' })).toBeInTheDocument();
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('KOPYA_TUTARSIZ metni ORCJAP02')).toBeInTheDocument();
  });
  it('hazır görünüm: retire edilebilir sunucular (JBoss 7 / IHS) yalnız SUNUCU_RETIRE_ADAYI satırını gösterir', async () => {
    m.findings.mockResolvedValue({
      ok: true,
      tableMissing: false,
      latestScan: '2026-11-07',
      findings: [
        ...BULGULAR,
        B('TSJBWP01', 'SUNUCU_RETIRE_ADAYI', 'warning', 'sunucu', {
          products: ['IHS'],
          sunucuRetire: {
            urunler: ['IHS'],
            jvmSayisi: 0,
            vhostSayisi: 2,
            hcToplam24h: 0,
            kontrol: ['x']
          }
        })
      ]
    });
    render(<FindingsTab />);
    expect(await screen.findByText('1–5 / 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Görünümler' }));
    fireEvent.click(screen.getByRole('button', { name: /^Retire edilebilir sunucular/ }));
    expect(
      screen.getByRole('button', { name: 'Görünüm: Retire edilebilir sunucular (JBoss 7 / IHS)' })
    ).toBeInTheDocument();
    expect(screen.getByText('1–1 / 1')).toBeInTheDocument();
    expect(screen.getByText('SUNUCU_RETIRE_ADAYI metni TSJBWP01')).toBeInTheDocument();
    // Alan seçicisinde yeni alan var (Sunucu)
    expect(
      within(screen.getByLabelText('alan')).getByRole('option', { name: 'Sunucu' })
    ).toBeInTheDocument();
  });
  it('sunucu paneli: SUNUCU_RETIRE_ADAYI kanıtı (ürün, sayılar, LB sağlık kontrolü) ve kontrol listesi görünür', () => {
    const f = {
      severity: 'warning' as const,
      area: 'sunucu' as const,
      code: 'SUNUCU_RETIRE_ADAYI',
      text: 't',
      fix: null,
      sunucuRetire: {
        urunler: ['IHS', 'JBOSS7'],
        jvmSayisi: 2,
        vhostSayisi: 3,
        hcToplam24h: 6,
        kontrol: ['kontrol bir', 'TARANMAYAN (elle doğrula): süreçler']
      }
    };
    const { container } = render(<SunucuRetireKanit f={f} />);
    expect(
      screen.getByText(
        'Sunucu retire kanıtı: IHS + JBOSS7 · 2 kapalı JVM · 3 boş vhost · LB sağlık kontrolü 24 saatte 6'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('TARANMAYAN (elle doğrula): süreçler')).toBeInTheDocument();
    // Baska kodun bulgusunda hic cizilmez
    const { container: bos } = render(<SunucuRetireKanit f={{ ...f, sunucuRetire: undefined }} />);
    expect(bos.querySelector('[data-testid="sunucu-retire-kanit"]')).toBeNull();
    expect(container.querySelector('[data-testid="sunucu-retire-kanit"]')).not.toBeNull();
  });
  it('İşlem düğmesi satırı açmaz; tek JVM için onay ister', async () => {
    m.jvmAutoStart.mockResolvedValue({ ok: true, jobId: 5 });
    render(<FindingsTab />);
    const d = await screen.findByRole('button', { name: 'Auto-start AÇ' });
    fireEvent.click(d);
    // Portal ici onay penceresi (2026-11-08; eskiden window.confirm): onaylanmadan is baslamaz.
    const pencere = await screen.findByRole('dialog');
    expect(pencere).toHaveTextContent('ORCJAP01 üzerinde pay (JBoss 7) için auto-start AÇILACAK.');
    expect(pencere).toHaveTextContent('Yalnız bu JVM etkilenir.');
    expect(m.jvmAutoStart).not.toHaveBeenCalled();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Auto-start aç' }));
    await waitFor(() =>
      expect(m.jvmAutoStart).toHaveBeenCalledWith({
        host: 'ORCJAP01',
        gen: 7,
        jvm: 'pay',
        enable: true
      })
    );
    expect(screen.queryByTestId('sunucu-paneli')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'ORCJAP01 · REBOOT_RISK ayrıntısı' })
    ).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('RA12 sunucu paneli özeti', () => {
  it('kart bölümünü açar; sonraki adım; zincir kartı rozet + ayrıntı', async () => {
    m.host.mockResolvedValue({ ok: true, host: HOST() });
    const onTara = vi.fn();
    render(
      <SunucuPaneli
        host={APP}
        retireHata=""
        retire={sonuc([etiket()])}
        onEtiketDegisti={vi.fn()}
        onTara={onTara}
      />
    );
    const ozet = await screen.findByTestId('ozet-kartlari');
    expect(within(ozet).getAllByRole('button')).toHaveLength(5);
    expect(screen.getByTestId('bolum-bulgular')).not.toHaveAttribute('open');
    fireEvent.click(within(ozet).getByRole('button', { name: /^Bulgular: \d+ kritik/ }));
    expect(screen.getByTestId('bolum-bulgular')).toHaveAttribute('open');
    expect(screen.getByTestId('bolum-ne-yapmali')).toHaveAttribute('open');
    expect(screen.getByTestId('bolum-uygulamalar')).not.toHaveAttribute('open');
    fireEvent.click(within(ozet).getByRole('button', { name: 'Retirement etiketi: kesin · 1' }));
    expect(screen.getByTestId('bolum-etiketler')).toHaveAttribute('open');
    fireEvent.click(within(ozet).getByRole('button', { name: /^Auto-start uyumsuz: / }));
    expect(screen.getByTestId('bolum-uygulamalar')).toHaveAttribute('open');
    const sa = screen.getByTestId('sonraki-adim');
    fireEvent.click(within(sa).getByRole('button', { name: 'Yeniden tara' }));
    expect(onTara).toHaveBeenCalledWith(APP);
    fireEvent.click(within(sa).getByRole('button', { name: /^Elle kontrol et \(\d+ adım\)/ }));
    expect(screen.getByTestId('bolum-dogrulama')).toHaveAttribute('open');
    // Elle kapatılan bölüm izlenir; kart yeniden açar.
    const bul = screen.getByTestId('bolum-bulgular') as HTMLDetailsElement;
    bul.open = false;
    fireEvent(bul, new Event('toggle'));
    expect(bul).not.toHaveAttribute('open');
    fireEvent.click(within(ozet).getByRole('button', { name: /^Bulgular: / }));
    expect(bul).toHaveAttribute('open');
    // Zincir kartı: ilk satır rozetler (kapalı + auto-start açık = uyumsuz), ayrıntı kapalı details içinde.
    const kart = screen.getAllByTestId('zincir-karti')[0];
    expect(within(kart).getByText('kapalı')).toBeInTheDocument();
    expect(within(kart).getByText('auto-start açık')).toBeInTheDocument();
    expect(kart.querySelector('details')).not.toHaveAttribute('open');
  });

  it('detay verilirse ayrıntıyı yeniden istemez; etiketler yüklenmeden "yükleniyor"', async () => {
    render(
      <SunucuPaneli
        host={APP}
        detay={HOST()}
        retireHata=""
        retire={null}
        onEtiketDegisti={vi.fn()}
      />
    );
    expect(screen.getByTestId('sunucu-paneli')).toBeInTheDocument();
    // Yükleme ertelenen effect'te başlar (useAsyncEffect): bir tur beklemeden "istek yok" ölçülemez.
    await new Promise((r) => setTimeout(r, 30));
    expect(m.host).not.toHaveBeenCalled();
    expect(
      within(screen.getByTestId('ozet-kartlari')).getByRole('button', {
        name: 'Retirement etiketi: yükleniyor'
      })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('sonraki-adim')?.textContent || '').not.toContain('Yeniden tara');
  });
});
