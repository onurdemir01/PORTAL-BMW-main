// src/components/nginx_console/__tests__/NginxSpaDiscovery.test.tsx
//
// Nginx Hub > "Gerçek SPA Keşfi" — ekranın DAVRANIŞ bekçileri (doğrulama bulguları, 2026-10-01).
//
// NEDEN VAR:
//   1. Sunucu 8 MB önbellek sınırı için yanıt gövdesini KIRPIYOR (varsayılanlar ve boş diziler
//      yazılmıyor). İstemci bunları geri doldurmadan ekran `a.staleClusters.includes` üzerinde
//      çöküyordu (sayfa bomboş) ve `rp` alanı olmayan satır "ölçülemedi" görünecekti
//      (uygulanamaz ≠ ölçülemedi — KESİN KURAL). Gövde burada SUNUCUNUN KENDİ kodundan
//      (spaYanitGovdesi) üretilir: iki taraf ayrışırsa bu test kırmızıya döner.
//   2. "Yenile" sonrası açık ayrıntı paneli yeniden çekilmiyordu; satır yeni, panel eski
//      hesabı gösteriyordu. Panelin hesabı tablodan farklıysa bu da AÇIKÇA yazılmalı.
//   3. Sunucunun yeni kodları (paylasimli, belirsiz, ayrilamaz, rpIstekNeden) ekranda ham kod,
//      "undefined" ya da yanlış yedek etiket ("ölçülemedi") olarak görünüyordu.
//   4. Satıra tıklamak 10 bin satırın hepsini yeniden çiziyordu (tık başına 300-400 ms).
//   5. (2026-10-03) Kolon düzeni sıkılaştırıldı (kullanıcı: "kolonlar çok geniş, okumakta
//      zorlanıyorum"): Uygulama+namespace ve SPA+ad kalıbı tek hücre, "Reverse proxy" üst
//      başlığı altında Ağ / Tanım / İstek, Adresler ve Cluster'lar ilk öğe + "+N", yoğunluk ve
//      gizlenebilir kolonlar. Hücreler artık SIRA NUMARASIYLA DEĞİL `data-kolon` ile bulunur;
//      başlık sırası ile her satırın hücre sırasının AYNI olduğu ayrıca ölçülür ("kolon
//      düzeni" testi) — eski sıra-numarası bekçisinin taşıdığı güvence orada.
//   6. (2026-12-02, ADIM C) Sadeleştirme: özet matrisi ve Glomo kapsam seçicisi kalktı; liste yalnız SPA'lar
//      (SPA olmayan listelenmez, sayısı yazar; ölçülemeyen ayrı sayı + "göster"); Ağ = Özet ile aynı sınıf
//      (agSinifi), süzgeç Tümü / Intranet / Internet / Diğer; yeni Paket ve OpenShift sütunları (özet
//      satırlarından; ölçülemedi / kapsam dışı asla "eşit" yazmaz).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, act } from '@testing-library/react';
import { createRequire } from 'node:module';
import NginxSpaDiscovery from '@/components/nginx_console/NginxSpaDiscovery';
import {
  spaUygulamaDoldur,
  type NgSpaApp,
  type NgSpaDiscovery,
  type SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { farkliSunucuSayisi } from '@/components/nginx_console/spaUygulamaPaketSaf';
import { downloadCsv } from '@/utils/csv';

// CSV içeriği (K3 süzgeç/CSV tutarlılığı): indirme yerine çağrı argümanları okunur.
vi.mock('@/utils/csv', async (orijinal) => ({
  ...(await orijinal<typeof import('@/utils/csv')>()),
  downloadCsv: vi.fn()
}));

const requireCjs = createRequire(import.meta.url);
const KOK = '../../../../server';
const { buildSpaDiscovery, spaYanitGovdesi, YANIT_SUNUCU_ICI } = requireCjs(
  `${KOK}/nginx-console/spa-discovery.cjs`
);
const { internetRpHosts } = requireCjs(`${KOK}/audit/nginx-hosts.cjs`);
const { rpTanimlari } = requireCjs(`${KOK}/nginx-console/spa-rp.cjs`);
const RP = internetRpHosts() as { byEnv: Record<string, string[]>; all: Set<string> };

const GUN = '2026-10-01';
type Satir = Record<string, unknown>;
const D = (o: Satir): Satir => ({
  cluster: 'orocptest1',
  namespace: 'kart-test',
  route: 'r',
  host: '',
  termination: 'passthrough',
  workload_kind: 'Deployment',
  workload: 'app',
  is_spa: 1,
  signal: 'image',
  image: '',
  note: '',
  match_by: 'selector',
  scan_date: GUN,
  ...o
});
const A = (app: string, ns: string, o: Satir = {}) =>
  D({
    route: app,
    workload: app,
    namespace: ns,
    host: `${app}-${ns}.apps-t.fw.sirket.invalid`,
    ...o
  });
const LOC = (host: string, ns: string, app: string): Satir => ({
  host,
  vhost: 'KART-TEST',
  service: 'KART',
  env: 'TEST',
  location_path: `/${app}/`,
  application: app,
  namespace: ns,
  status: 'OK',
  kind: 'spa',
  upstream_name: null,
  target_url: null,
  scan_date: GUN
});
const IZ = (host: string) => ({ ...LOC(host, 'iz-yok-test', 'iz'), vhost: 'IZ-X' });

/** Sunucunun GERÇEK hesabı: SPA / SPA değil / intranet / tanımlı / tanımsız / envanter karışık. */
function sunucuSonucu(hesaplandi: string) {
  const disc = [
    A('kart-ui', 'kart-test'),
    A('bos-ui', 'kart-test'),
    A('api-svc', 'kart-test', { is_spa: 0 }),
    A('intra-ui', 'kart-test', { termination: 'reencrypt' }),
    A('cok-route', 'kart-test'),
    A('cok-route', 'kart-test', {
      route: 'cok-route-int',
      host: 'cok-route-int-kart-test.apps-t.fw.sirket.invalid',
      cluster: 'orocptest2'
    }),
    A('esles-yok', 'kart-test', { note: 'servis bulunamadi: x', is_spa: 0, match_by: '' })
  ];
  const inv = [
    {
      cluster_name: 'orocptest1',
      namespace_name: 'kart-test',
      route_name: 'cok-route',
      route_address: 'x',
      termination_type: 'passthrough'
    }
  ];
  const use = [
    {
      cluster: 'orocptest1',
      namespace: 'kart-test',
      app: 'kart-ui',
      scan_date: GUN,
      window_days: 7,
      req_total: 42,
      services_total: 1,
      measured: 1
    }
  ];
  const cfg = [
    ...RP.byEnv.TEST.map(IZ),
    LOC('ORNGXT33', 'kart-test', 'kart-ui'),
    LOC('ORNGXT34', 'kart-test', 'kart-ui')
  ];
  const kaynak = {
    prxKolon: 4,
    cfg,
    dir: [],
    ups: [],
    trf: [],
    tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' }
  };
  const r = buildSpaDiscovery(disc, inv, use, [], kaynak);
  return { ok: true, tableMissing: false, scanDate: GUN, ...r, hesaplandi };
}

const yanit = (body: unknown) => ({
  ok: true,
  status: 200,
  headers: { get: () => 'application/json' },
  json: async () => JSON.parse(JSON.stringify(body)),
  text: async () => JSON.stringify(body)
});

interface Sahte {
  ana: string[];
  rp: string[];
  /** Ana uç her çağrıda bunu döndürür (çağrı sırası verilir). */
  govde: (n: number) => unknown;
  /** Ayrıntı ucunun `hesaplandi` değeri. */
  rpHesap: () => string;
  /** Ayrıntı ucunun tanım listesi (varsayılan boş). */
  rpTanim?: (u: URL) => unknown[];
  /** SPA özeti ucu (Paket / OpenShift sütunları); çağrılar ayrı sayılır. */
  ozet: () => unknown;
  ozetCagri: string[];
}
let sahte: Sahte;
beforeEach(() => {
  // Görünüm tercihi (yoğunluk / gizli kolon) localStorage'da: testler birbirine sızmasın.
  localStorage.clear();
  sahte = {
    ana: [],
    rp: [],
    govde: () => spaYanitGovdesi(sunucuSonucu('H1')),
    rpHesap: () => 'H1',
    ozet: () => ({ ok: true, satirlar: [], veriSagligi: {} }),
    ozetCagri: []
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/spa-discovery/envanter/ozet')) {
        sahte.ozetCagri.push(u);
        return yanit(sahte.ozet());
      }
      if (u.includes('/spa-discovery/rp')) {
        sahte.rp.push(u);
        return yanit({
          ok: true,
          tanimlar: sahte.rpTanim ? sahte.rpTanim(new URL(u, 'http://x')) : [],
          beklenen: [],
          kapsam: null,
          hesaplandi: sahte.rpHesap()
        });
      }
      if (u.includes('/spa-discovery')) {
        sahte.ana.push(u);
        return yanit(sahte.govde(sahte.ana.length));
      }
      throw new Error('beklenmeyen istek: ' + u);
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const satirlar = (c: HTMLElement) =>
  [...c.querySelectorAll('tbody tr.cursor-pointer')] as HTMLElement[];
const satirOf = (c: HTMLElement, app: string) => {
  const s = satirlar(c).find((tr) => tr.querySelector('td')?.textContent?.includes(app));
  if (!s) {
    throw new Error('satır yok: ' + app);
  }
  return s;
};
/** Kolon kimlikleri (başlık ve satır aynı listeden çizilir; sıra "kolon düzeni" testinde). */
type Kolon =
  | 'uygulama'
  | 'ag'
  | 'paket'
  | 'ocp'
  | 'istek'
  | 'rp'
  | 'rpIstek'
  | 'envanter'
  | 'adresler'
  | 'clusterlar';
const hucre = (tr: HTMLElement, kolon: Kolon) => {
  const td = tr.querySelector(`:scope > td[data-kolon="${kolon}"]`);
  if (!td) {
    throw new Error(`hücre yok: ${kolon}`);
  }
  return td as HTMLElement;
};
/** Hücrenin ipucu: td'nin ilk öğesi bütün hücrenin title'ını taşır. */
const ipucu = (td: HTMLElement) => td.firstElementChild?.getAttribute('title') || '';

describe('NginxSpaDiscovery — kırpılmış gövde', () => {
  it('sunucunun KIRPILMIŞ gövdesiyle tablo çizilir; varsayılan alanlar istemcide geri doldurulur', async () => {
    const hatalar: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...x: unknown[]) => {
      hatalar.push(String(x[0]));
    });
    const govde = sahte.govde(1) as { apps: Satir[] };
    // Ön koşul: gövde GERÇEKTEN kırpılmış (aksi halde bu test hiçbir şeyi ölçmez).
    expect(govde.apps.some((a) => !('staleClusters' in a))).toBe(true);
    expect(govde.apps.some((a) => !('rp' in a))).toBe(true);

    const { container } = render(<NginxSpaDiscovery />);
    // 2026-12-02: liste YALNIZ SPA'lar (kırpılmış gövdenin SPA satırlarının hepsi çizilir).
    const spaSayisi = govde.apps.filter((a) => a.spa === 'evet').length;
    expect(spaSayisi).toBeGreaterThan(0);
    await waitFor(() => expect(satirlar(container).length).toBe(spaSayisi));
    expect(hatalar.filter((h) => !h.includes('act('))).toEqual([]);
    // SPA OLMAYAN satır listelenmez ama sessizce de düşmez: sayısı sayfa üstündeki veri tazeliği uyarılarında
    // (2026-12-04, P1; aynı sunucu hesabıyla spa-veri-tazeligi.test.tsx VT2). Bölüm içi veri notları katlanırı yok.
    expect(() => satirOf(container, 'api-svc')).toThrow();
    expect(container.querySelector('[data-testid="veri-notlari"]')).toBeNull();
    expect(container.textContent).not.toContain('Kolonlar ne anlatıyor?');
    // Tanımsız SPA'nın hücresi kendi etiketiyle.
    expect(hucre(satirOf(container, 'bos-ui'), 'rp').textContent).toBe('tanımsız');
    // SPA olup olmadığı ÖLÇÜLEMEYEN ayrı sayı + bağlantı; tıklayınca listelenir, RP hücresi "uygulanamaz"
    // (—), "ölçülemedi" DEĞİL.
    const olc = container.querySelector('[data-testid="spa-olculemedi"]') as HTMLButtonElement;
    expect(olc.textContent).toContain('+1 uygulamanın SPA olup olmadığı ölçülemedi');
    fireEvent.click(olc);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const yok = satirOf(container, 'esles-yok');
    expect(hucre(yok, 'rp').textContent).toBe('—');
    expect(hucre(yok, 'rpIstek').textContent).toBe('—');
    expect(olc.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(olc);
    await waitFor(() => expect(satirlar(container).length).toBe(spaSayisi));
  });

  it('gidiş-dönüş: doldurulan satır sunucunun TAM satırına eşit (ekranın kullandığı her alan)', () => {
    const tam = sunucuSonucu('H1') as unknown as { apps: NgSpaApp[] };
    const govde = spaYanitGovdesi(tam) as { apps: Partial<NgSpaApp>[] };
    expect(govde.apps.length).toBe(tam.apps.length);
    tam.apps.forEach((t, i) => {
      const tamJ = JSON.parse(JSON.stringify(t)) as Record<string, unknown>;
      const dolu = spaUygulamaDoldur(govde.apps[i]) as unknown as Record<string, unknown>;
      // routes: adreste geçen route adı yazılmaz (ekran adres varken route göstermez);
      // invRoutes/routeCount: yalnız envanter 'kismen' iken gelir (ekran yalnız orada okur).
      for (const k of Object.keys(tamJ)) {
        if (k === 'routes') {
          continue;
        }
        // Yalniz sunucu ici alan (routeDetay): ekran kullanmaz, govdede OLMAMALI (sizma da kirmizi).
        if (YANIT_SUNUCU_ICI.includes(k)) {
          expect(k in govde.apps[i], `${t.application}.${k} HTTP govdesine yazildi`).toBe(false);
          continue;
        }
        if ((k === 'invRoutes' || k === 'routeCount') && tamJ.inventory !== 'kismen') {
          continue;
        }
        expect(dolu[k], `${t.application}.${k}`).toEqual(tamJ[k]);
      }
      const eksik = (t.routes || []).filter((r) => !(dolu.routes as string[]).includes(r));
      for (const r of eksik) {
        expect(
          t.hosts.some((h) => h.toLowerCase().includes(r.toLowerCase())),
          `${t.application}: ${r}`
        ).toBe(true);
      }
    });
  });
});

describe('NginxSpaDiscovery — ayrıntı paneli', () => {
  it('"Yenile" sonrası AÇIK panel yeniden çekilir (satır ile panel aynı hesaptan)', async () => {
    sahte.govde = (n) => spaYanitGovdesi(sunucuSonucu(`H${n}`));
    sahte.rpHesap = () => `H${sahte.ana.length}`;
    const { container, getAllByText } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBeGreaterThan(0));
    fireEvent.click(satirOf(container, 'kart-ui'));
    await waitFor(() => expect(sahte.rp.length).toBe(1));
    fireEvent.click(getAllByText('Yenile')[0]);
    await waitFor(() => expect(sahte.ana.at(-1)).toContain('fresh=1'));
    await waitFor(() => expect(sahte.rp.length).toBe(2));
    expect(container.querySelector('[data-testid="rp-ayrinti-farkli-hesap"]')).toBeNull();
  });

  it('panelin hesabı tablodan FARKLIYSA açık uyarı gösterilir; aynıysa gösterilmez', async () => {
    sahte.rpHesap = () => '2026-10-01T09:00:00.000Z';
    sahte.govde = () => spaYanitGovdesi(sunucuSonucu('2026-10-01T08:00:00.000Z'));
    const r1 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r1.container).length).toBeGreaterThan(0));
    fireEvent.click(satirOf(r1.container, 'kart-ui'));
    await waitFor(() =>
      expect(r1.container.querySelector('[data-testid="rp-ayrinti-farkli-hesap"]')).not.toBeNull()
    );
    r1.unmount();

    sahte.rpHesap = () => '2026-10-01T08:00:00.000Z';
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container).length).toBeGreaterThan(0));
    fireEvent.click(satirOf(r2.container, 'kart-ui'));
    await waitFor(() => expect(sahte.rp.length).toBe(2));
    await waitFor(() => expect(r2.container.textContent).toContain('internet RP tanımı yok'));
    expect(r2.container.querySelector('[data-testid="rp-ayrinti-farkli-hesap"]')).toBeNull();
  });
});

/** Elle kurulmuş (kırpılmış) satır: sunucunun yeni kodları. */
const elle = (o: Partial<NgSpaApp>): Partial<NgSpaApp> => ({
  application: 'x',
  namespace: 'odeme-prod',
  env: 'prod',
  spa: 'evet',
  pattern: 'uyuyor',
  istek: 'olcum-yok',
  ag: 'internet',
  agSay: { passthrough: 1 },
  inventory: 'kayitli',
  clusters: ['orocpprod1'],
  hosts: ['x.apps.fw.sirket.invalid'],
  ...o
});
const govdeElle = (apps: Partial<NgSpaApp>[]): NgSpaDiscovery =>
  ({
    ok: true,
    tableMissing: false,
    scanDate: GUN,
    apps,
    hesaplandi: 'H1',
    rpKapsam: {
      configTarih: GUN,
      dizinTarih: GUN,
      trafikTarih: GUN,
      upsTarih: GUN,
      proxyKolonu: true,
      tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' },
      hostlar: [],
      taranmayan: { PROD: ['ORRVPAP03', 'ORRVPAP04'] },
      cozulemeyen: {},
      hedefCozulemeyen: { PROD: 1 },
      belirsiz: 0,
      dizinFarkli: false,
      envanterOkunamadi: false,
      dynatraceOkunamadi: false
    }
  }) as unknown as NgSpaDiscovery;

describe('NginxSpaDiscovery — yeni kodların etiketleri', () => {
  it('paylaşımlı / ayrılamaz / kısmi(host-taranmadi) / hedef-cozulemedi ham kod ya da yanlış yedek etiket göstermez', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'pay-ui',
          rp: 'tanimli',
          rpYol: ['proxy'],
          rpHost: '1/14',
          rpEsles: 'paylasimli',
          rpIstek: 'ayrilamaz'
        }),
        elle({
          application: 'kis-ui',
          rp: 'tanimli',
          rpYol: ['proxy'],
          rpHost: '1/14',
          rpIstek: 'kismi',
          rpIstekNeden: ['host-taranmadi'],
          rpReq7: 0,
          rpReq24: 0,
          rpOlcum: '1/1',
          rpPencereSa: 720
        }),
        elle({ application: 'hed-ui', rp: 'olculemedi', rpNeden: 'hedef-cozulemedi' }),
        elle({
          application: 'bel-ui',
          namespace: 'a-test',
          env: 'test',
          rp: 'olculemedi',
          rpNeden: 'belirsiz'
        }),
        elle({ application: 'tar-ui', rp: 'olculemedi', rpNeden: 'tarih-farkli:dizin' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(5));
    const pay = satirOf(container, 'pay-ui');
    expect(hucre(pay, 'rpIstek').textContent).toBe('ayrılamaz');
    expect(hucre(pay, 'rp').firstElementChild?.getAttribute('title') || '').toContain('ayrılamaz');
    const kis = satirOf(container, 'kis-ui');
    expect(hucre(kis, 'rpIstek').textContent).toContain('sunucu taranmadı');
    const kisIpucu = hucre(kis, 'rpIstek').firstElementChild?.getAttribute('title') || '';
    expect(kisIpucu).toContain('taranmayan: ORRVPAP03, ORRVPAP04');
    expect(kisIpucu).not.toContain('pencere 7 günden kısa');
    for (const [app, parca] of [
      ['hed-ui', 'arka ucu bulunamayan'],
      ['bel-ui', 'birden çok namespace'],
      ['tar-ui', 'farklı günden']
    ] as const) {
      const t = hucre(satirOf(container, app), 'rp').firstElementChild?.getAttribute('title') || '';
      expect(t, app).toContain(parca);
    }
    // Ayrıntı satırı: eşleşme adı 'undefined' basmaz.
    fireEvent.click(pay);
    await waitFor(() => expect(sahte.rp.length).toBe(1));
    expect(container.textContent).not.toContain('undefined');
    expect(container.textContent).toContain("aynı adresi paylaşan route'lar");
  });
});

describe('NginxSpaDiscovery — satır memo', () => {
  it('satıra tıklamak YALNIZ açılan satırı yeniden çizer (tüm tabloyu değil)', async () => {
    const N = 200;
    sahte.govde = () =>
      govdeElle(
        Array.from({ length: N }, (_, i) =>
          elle({
            application: `app-${i}`,
            istek: 'var',
            reqShown: 1000 + i,
            rp: 'tanimli',
            rpYol: ['proxy'],
            rpIstek: 'var',
            rpReq7: 70 + i,
            rpReq24: 10 + i
          })
        )
      );
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(N));
    // Özet (Paket / OpenShift) de gelmiş olsun: geç gelen özet ölçümü bozmasın.
    await waitFor(() =>
      expect(container.querySelector('[data-testid="paket"]')?.textContent).not.toBe('…')
    );
    // Sayı biçimleme satır başına en az 4 kez çağrılır (Uygulama isteği, RP isteği hücresi ve
    // ipucu); memo'suz bir tıklama bunu N satırın HEPSİ için yeniden yapar.
    const spy = vi.spyOn(Number.prototype, 'toLocaleString');
    await act(async () => {
      fireEvent.click(satirOf(container, 'app-7'));
    });
    const cagri = spy.mock.calls.length;
    expect(cagri, `tıklamada ${cagri} sayı biçimleme: tüm satırlar yeniden çizildi`).toBeLessThan(
      N
    );
    // YOĞUNLUK tablo özniteliğinde (CSS): Sıkı/Rahat geçişi satırları yeniden ÇİZMEZ.
    spy.mockClear();
    const rahat = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Rahat');
    if (!rahat) {
      throw new Error('Rahat düğmesi yok');
    }
    await act(async () => {
      fireEvent.click(rahat);
    });
    expect(container.querySelector('table.ng-spa-tablo')?.getAttribute('data-yogunluk')).toBe(
      'rahat'
    );
    const yog = spy.mock.calls.length;
    expect(yog, `yoğunlukta ${yog} sayı biçimleme: tüm satırlar yeniden çizildi`).toBeLessThan(N);
  });
});

// ── KULLANICI KARARLARI (2026-10-02): ORTAM DIŞI TANIM + YENİ PROD HOST KİPİ ─────────────
// Gövde ve ayrıntı SUNUCUNUN GERÇEK hesabından (buildSpaDiscovery / rpTanimlari) gelir.
const PROD_ALL = RP.byEnv.PROD;
const PA = (app: string) =>
  A(app, 'odeme-prod', {
    cluster: 'orocpprod1',
    host: `${app}-odeme-prod.apps.fw.sirket.invalid`
  });
const DIZIN = (host: string, app: string): Satir => ({
  host,
  namespace: 'odeme-prod',
  application: app,
  hys_deployed: 1,
  app_deployed: 1,
  conf_exists: 1,
  conf_name: `${app}-odeme-prod.conf`,
  scan_date: GUN
});
const HTRF = (host: string, vhost: string, o: Satir = {}): Satir => ({
  host,
  vhost,
  service: null,
  env: null,
  location: `@${vhost}.irp.ornekbanka.invalid`,
  req_24h: 0,
  req_7d: 0,
  hc_24h: 0,
  sampled: 0,
  last_seen: null,
  error: null,
  first_seen: '20260901000000',
  scan_date: GUN,
  ...o
});
function kararSonucu() {
  const disc = [A('disi-ui', 'kart-test'), PA('yp-var'), PA('yp-kova'), PA('yp-err')];
  const cfg = [
    ...RP.byEnv.TEST.map(IZ),
    ...PROD_ALL.map(IZ),
    // TEST uygulaması YALNIZ PROD RP'de (proxy_pass test adresine).
    {
      host: 'ORRVPP07',
      vhost: 'GLOMO-PROD',
      service: 'GLOMO',
      env: 'PROD',
      location_path: '/disi/',
      application: 'disi-ui-kart-test',
      namespace: null,
      status: 'NON_PROD_TARGET',
      kind: 'proxy',
      upstream_name: 'disi-ui-kart-test.apps-t.fw.sirket.invalid',
      target_url: 'disi-ui-kart-test.apps-t.fw.sirket.invalid',
      scan_date: GUN
    }
  ];
  const dir = [
    DIZIN('ORNGXP40', 'yp-var'),
    DIZIN('ORNGXP41', 'yp-kova'),
    DIZIN('ORNGXP44', 'yp-err')
  ];
  const trf = [
    HTRF('ORNGXP40', 'yp-var-odeme-prod', { req_7d: 50, req_24h: 5 }),
    HTRF('ORNGXP41', 'yp-kova-odeme-prod'),
    { ...HTRF('ORNGXP41', '_'), location: '@_', req_7d: 31 },
    {
      ...HTRF('ORNGXP44', 'yp-err-odeme-prod'),
      req_24h: null,
      req_7d: null,
      hc_24h: null,
      first_seen: null,
      error: 'access_log off - vhost loglamiyor'
    }
  ];
  const kaynak = {
    prxKolon: 4,
    cfg,
    dir,
    ups: [],
    trf,
    tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' }
  };
  // rpDetay sayılamaz alan: yayma (spread) onu kopyalamaz, ayrıca taşınır.
  const s = buildSpaDiscovery(disc, [], [], [], kaynak);
  return {
    sonuc: { ok: true, tableMissing: false, scanDate: GUN, ...s, hesaplandi: 'H1' },
    detay: s.rpDetay
  };
}

describe('NginxSpaDiscovery — ortam dışı tanım ve yeni PROD host kipi', () => {
  beforeEach(() => {
    const { sonuc, detay } = kararSonucu();
    sahte.govde = () => spaYanitGovdesi(sonuc);
    sahte.rpTanim = (u) => rpTanimlari(detay, u.searchParams.get('ns'), u.searchParams.get('app'));
  });

  it('yalnız başka ortamın RP\'sinde tanımlı: hücre "tanımsız" + ortam dışı uyarısı, "tanımsız" süzgecinde görünür', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    const disi = hucre(satirOf(container, 'disi-ui'), 'rp');
    expect(disi.textContent).toContain('tanımsız');
    expect(disi.textContent).toContain("PROD RP'sinde tanımlı");
    expect(disi.firstElementChild?.getAttribute('title') || '').toContain('TEST için sayılmaz');
    // "tanımsız" süzgeci bu satırı getirir (eskiden 'tanımlı' görünüp süzgeçte çıkmıyordu).
    const rpSec = container.querySelector('select[title="Reverse proxy\'de tanımlı mı"]');
    if (!rpSec) {
      throw new Error('RP süzgeci yok');
    }
    fireEvent.change(rpSec, { target: { value: 'tanimsiz' } });
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    expect(satirlar(container)[0].textContent).toContain('disi-ui');
    // Panel: başka ortamın tanımı listelenir ve kendi ortamına sayılmadığı yazar.
    fireEvent.click(satirOf(container, 'disi-ui'));
    await waitFor(() =>
      expect(container.querySelector('[data-testid="rp-ayrinti-yalniz-disi"]')).not.toBeNull()
    );
    expect(container.textContent).toContain('ortam dışı');
  });

  it('yeni PROD dizin tanımı: istek sayısı satırda, kova "atanamayan istek", HLOADERR sebebi panelde', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    expect(hucre(satirOf(container, 'yp-var'), 'rpIstek').textContent).toContain('50');
    const kova = hucre(satirOf(container, 'yp-kova'), 'rpIstek');
    expect(kova.textContent).toContain('atanamayan istek');
    expect(kova.firstElementChild?.getAttribute('title') || '').toContain('varsayılan sunucuya');
    const err = hucre(satirOf(container, 'yp-err'), 'rpIstek');
    expect(err.textContent).toContain('ölçülemedi');
    expect(err.textContent).not.toContain('istek yok');
    fireEvent.click(satirOf(container, 'yp-err'));
    await waitFor(() => expect(container.textContent).toContain('access_log off'));
    expect(container.textContent).toContain('log / betik hatası');
    fireEvent.click(satirOf(container, 'yp-err'));
    fireEvent.click(satirOf(container, 'yp-var'));
    await waitFor(() =>
      expect(container.textContent).toContain('yp-var-odeme-prod.irp.ornekbanka.invalid')
    );
    expect(container.textContent).not.toContain('undefined');
  });
});

// ── K3 (2026-10-02): KARIŞIK DURUMDA RP İSTEĞİ YALNIZ KENDİ ORTAMININ TANIMLARINDAN ──────
// Eskiden karar iki ortamın TOPLAMIYDI: TEST RP'de ölçülmüş 0 alan TEST uygulaması, PROD RP'nin
// test adresine proxy'sindeki 900 istekle "var 900" görünüyordu (hücre yalnız kaynağını
// yazıyordu). K3: karar ve sayı yalnız kendi ortamının; başka ortamın isteği yalnız bilgi.
// Gövde ve ayrıntı SUNUCUNUN GERÇEK hesabından gelir. Her TEST uygulamasında PROD RP'nin test
// adresine proxy'si 900 istek alıyor:
//   k3-yok  kendi TEST tanımı ölçülmüş gerçek 0        → 'yok', 7g 0
//   k3-var  kendi TEST tanımı 50 istek                  → 'var', 7g 50 (950 DEĞİL)
//   k3-olc  kendi TEST tanımı LOADERR                   → 'olculemedi' (900 kurtarmaz)
//   k3-disi kendi ortamında tanım yok (yalnız PROD RP)  → rp 'tanimsiz', rpIstek 'uygulanamaz'
const K3_UST = (app: string) => `${app}-kart-test.apps-t.fw.sirket.invalid`;
const K3_TRF = (host: string, vhost: string, location: string, o: Satir = {}): Satir => ({
  host,
  vhost,
  location,
  req_24h: 0,
  req_7d: 0,
  hc_24h: 0,
  sampled: 0,
  last_seen: null,
  error: null,
  first_seen: '20260901000000',
  scan_date: GUN,
  ...o
});
const K3_PRX = (app: string, loc: string): Satir => ({
  host: 'ORRVPP07',
  vhost: 'GLOMO-PROD',
  service: 'GLOMO',
  env: 'PROD',
  location_path: loc,
  application: `${app}-kart-test`,
  namespace: null,
  status: 'NON_PROD_TARGET',
  kind: 'proxy',
  upstream_name: K3_UST(app),
  target_url: K3_UST(app),
  scan_date: GUN
});
function k3Sonucu() {
  const apps = ['k3-yok', 'k3-var', 'k3-olc', 'k3-disi'];
  const s = buildSpaDiscovery(
    apps.map((x) => A(x, 'kart-test')),
    [],
    [],
    [],
    {
      prxKolon: 4,
      cfg: [
        ...RP.byEnv.TEST.map(IZ),
        LOC('ORNGXT33', 'kart-test', 'k3-yok'),
        LOC('ORNGXT33', 'kart-test', 'k3-var'),
        { ...LOC('ORNGXT33', 'kart-test', 'k3-olc'), vhost: 'OLC-TEST' },
        ...apps.map((x) => K3_PRX(x, `/${x}-p/`))
      ],
      dir: [],
      ups: [],
      trf: [
        K3_TRF('ORNGXT33', 'KART-TEST', '/k3-yok/'),
        K3_TRF('ORNGXT33', 'KART-TEST', '/k3-var/', { req_7d: 50, req_24h: 5 }),
        { ...K3_TRF('ORNGXT33', 'OLC-TEST', ''), location: null, error: 'log dosyası yok' },
        ...apps.map((x) => K3_TRF('ORRVPP07', 'GLOMO-PROD', `/${x}-p/`, { req_7d: 900 }))
      ],
      tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' }
    }
  );
  return {
    sonuc: { ok: true, tableMissing: false, scanDate: GUN, ...s, hesaplandi: 'H1' },
    detay: s.rpDetay
  };
}

describe('NginxSpaDiscovery — K3: RP isteği yalnız kendi ortamından, başka ortamın isteği bilgi', () => {
  beforeEach(() => {
    const { sonuc, detay } = k3Sonucu();
    sahte.govde = () => spaYanitGovdesi(sonuc);
    sahte.rpTanim = (u) => rpTanimlari(detay, u.searchParams.get('ns'), u.searchParams.get('app'));
  });
  const ipucuOf = (h: HTMLElement) => h.firstElementChild?.getAttribute('title') || '';

  it('hücre kendi kararını ve sayısını yazar; başka ortamın 900 isteği ayrı "ortam dışı" rozeti ve ipucu bilgisi', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    // (a) kendi 0 (tam pencere) + PROD RP 900 → "istek yok"; 900 yalnız bilgi.
    const yok = hucre(satirOf(container, 'k3-yok'), 'rpIstek');
    expect(yok.textContent).toContain('istek yok');
    // Başka ortamın sayısı KENDİ rozetinde (2026-10-03: kolon "Reverse proxy › İstek" altında
    // olduğu için rozetteki "RP" sözcüğü düştü; eskiden "(ortam dışı PROD RP: 900)").
    expect(yok.querySelector('[data-testid="rp-istek-disi"]')?.textContent).toBe(
      'ortam dışı PROD: 900'
    );
    expect(ipucuOf(yok)).toContain("son 7 gün (TEST RP'leri): 0");
    expect(ipucuOf(yok)).toContain('PROD RP tanımında son 7 günde 900 istek görüldü');
    expect(ipucuOf(yok)).toContain('TEST RP isteği kararına ve sayısına girmez');
    // Kendi isteği varken sayı YALNIZ kendi (50), toplam (950) DEĞİL.
    const v = hucre(satirOf(container, 'k3-var'), 'rpIstek');
    expect(v.textContent?.startsWith('50')).toBe(true);
    expect(v.textContent).not.toContain('950');
    expect(v.textContent).toContain('ortam dışı PROD: 900');
    expect(ipucuOf(v)).toContain("son 7 gün (TEST RP'leri): 50");
    // (b) kendi tanımı ölçülemedi: 900 kararı kurtarmaz.
    const olc = hucre(satirOf(container, 'k3-olc'), 'rpIstek');
    expect(olc.textContent).toContain('ölçülemedi (0/1)');
    expect(olc.textContent).not.toContain('istek var');
    expect(olc.textContent).toContain('ortam dışı PROD: 900');
    // (c) kendi ortamında tanım yok: RP "tanımsız", RP isteği "—"; gerekçe ve 900 ipucunda.
    const disiSatir = satirOf(container, 'k3-disi');
    expect(hucre(disiSatir, 'rp').textContent).toContain('tanımsız');
    const disi = hucre(disiSatir, 'rpIstek');
    expect(disi.textContent).toBe('—');
    expect(ipucuOf(disi)).toContain(
      "Kendi ortamının (TEST) RP'sinde tanım yok — RP isteği sorulmaz"
    );
    expect(ipucuOf(disi)).toContain('PROD RP tanımında son 7 günde 900 istek görüldü');
    expect(container.textContent).not.toContain('undefined');
  });

  it('süzgeçler ve CSV aynı K3 kodlarını taşır; CSV kendi sayısını ve başka ortamın isteğini AYRI kolonda yazar', async () => {
    vi.mocked(downloadCsv).mockClear();
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    const sec = container.querySelector('select[title="RP isteği (access log)"]');
    if (!sec) {
      throw new Error('RP isteği süzgeci yok');
    }
    // Seçenek sayıları satır kodlarıyla aynı (eskiden dördü de "var" sayılırdı).
    const secenek = (v: string) =>
      sec.querySelector(`option[value="${v}"]`)?.textContent?.replace(/\s+/g, ' ') || '';
    expect(secenek('var')).toContain('(1)');
    expect(secenek('yok')).toContain('(1)');
    expect(secenek('olculemedi')).toContain('(1)');
    // 'uygulanamaz' süzgecine rp 'ölçülemedi' (tanım BULUNAMADI) ve 'kapsam dışı' satırları da
    // düşer: seçenek nitelemesiz "tanım yok" demez (doğrulama bulgusu, 2026-10-02 — hücre
    // ipucu 'bulunamadı' derken süzgeç 'yok' diyordu).
    const uyg = secenek('uygulanamaz');
    expect(uyg).toContain('kendi ortamında tanım yok, bulunamadı ya da kapsam dışı');
    if (uyg.includes('tanım yok')) {
      expect(uyg).toContain('bulunamadı');
    }
    expect(uyg).not.toMatch(/tanım yok \//);
    expect(uyg).toContain('(1)');
    for (const [deger, app] of [
      ['var', 'k3-var'],
      ['yok', 'k3-yok'],
      ['olculemedi', 'k3-olc'],
      ['uygulanamaz', 'k3-disi']
    ] as const) {
      fireEvent.change(sec, { target: { value: deger } });
      await waitFor(() => expect(satirlar(container).length).toBe(1));
      expect(satirlar(container)[0].textContent, deger).toContain(app);
    }
    fireEvent.change(sec, { target: { value: 'tumu' } });
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    const csvDugme = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('CSV')
    );
    if (!csvDugme) {
      throw new Error('CSV düğmesi yok');
    }
    fireEvent.click(csvDugme);
    expect(vi.mocked(downloadCsv)).toHaveBeenCalledTimes(1);
    const [, baslik, satir] = vi.mocked(downloadCsv).mock.calls[0] as unknown as [
      string,
      string[],
      unknown[][]
    ];
    const i = (k: string) => {
      const n = baslik.indexOf(k);
      expect(n, `CSV kolonu yok: ${k}`).toBeGreaterThanOrEqual(0);
      return n;
    };
    const [iApp, iIstek, i7, iDisi] = [
      i('uygulama'),
      i('rp_istegi'),
      i('rp_istek_7g'),
      i('rp_istek_7g_ortam_disi')
    ];
    const csvSatir = Object.fromEntries(
      satir.map((r) => [String(r[iApp]), [r[iIstek], r[i7], r[iDisi]]])
    );
    expect(csvSatir).toEqual({
      'k3-yok': ['yok', 0, 900],
      'k3-var': ['var', 50, 900],
      // Ölçülemeyen / sorulmayan RP isteğine 0 YAZILMAZ (boş hücre).
      'k3-olc': ['olculemedi', '', 900],
      'k3-disi': ['uygulanamaz', '', 900]
    });
  });

  it('ayrıntı paneli: karışık satırda başka ortamın tanımının karara girmediği, yalnız başka ortamdakinde gerekçe yazar', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    fireEvent.click(satirOf(container, 'k3-yok'));
    await waitFor(() =>
      expect(container.querySelector('[data-testid="rp-ayrinti-karisik"]')).not.toBeNull()
    );
    expect(container.querySelector('[data-testid="rp-ayrinti-yalniz-disi"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="rp-ayrinti-disi-istek"]')?.textContent || ''
    ).toContain('900 istek');
    fireEvent.click(satirOf(container, 'k3-yok'));
    fireEvent.click(satirOf(container, 'k3-disi'));
    await waitFor(() =>
      expect(container.querySelector('[data-testid="rp-ayrinti-yalniz-disi"]')).not.toBeNull()
    );
    expect(container.querySelector('[data-testid="rp-ayrinti-karisik"]')).toBeNull();
    expect(container.textContent).toContain("Kendi ortamının (TEST) RP'sinde tanım yok");
  });

  it('rp "ölçülemedi" iken RP isteği "—" ve gerekçe "tanım bulunamadı" (tanım yok DENMEZ)', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'olc-ui',
          namespace: 'kart-test',
          env: 'test',
          rp: 'olculemedi',
          rpNeden: 'host-taranmadi',
          rpSorun: ['ORTAM_DISI'],
          rpOrtamDisi: ['PROD'],
          rpReq7Disi: 900
        })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const h = hucre(satirOf(container, 'olc-ui'), 'rpIstek');
    expect(h.textContent).toBe('—');
    expect(ipucuOf(h)).toContain("Kendi ortamının (TEST) RP'sinde tanım bulunamadı");
    expect(ipucuOf(h)).not.toContain('tanım yok —');
    expect(ipucuOf(h)).toContain('900 istek');
  });
});

// ── KOLON DÜZENİ VE GÖRÜNÜM (2026-10-03) ─────────────────────────────────────────────────
// Kullanıcı: "kolonlar çok geniş görünüyor, okumakta çok zorlanıyorum". Tarayıcıda ölçüldü:
// tablo 1679 px (alan 1540), ortalama satır 204 px; Adresler 71 px'e sıkışıp adresi harf harf
// kırıyordu. Yeni düzenin DAVRANIŞ güvenceleri (görsel ölçüler jsdom'da yok; önizleme
// düzeneğinde ölçülür).
// 2026-12-02: Ağ Reverse proxy grubundan çıktı (sınıf networkDomain'den); Paket ve OpenShift eklendi.
const DUZEN: [Kolon, string][] = [
  ['uygulama', 'Uygulama'],
  ['ag', 'Ağ'],
  ['paket', 'Paket'],
  ['ocp', 'OpenShift'],
  ['istek', 'Uygulama isteği'],
  ['rp', 'Tanım'],
  ['rpIstek', 'İstek'],
  ['envanter', 'Route envanteri'],
  ['adresler', 'Adresler'],
  ['clusterlar', "Cluster'lar"]
];
const GORUNUM_ANAHTARI = 'nginx-hub:spa-kesfi:gorunum';
const tablo = (c: HTMLElement) => {
  const t = c.querySelector('table.ng-spa-tablo');
  if (!t) {
    throw new Error('tablo yok');
  }
  return t as HTMLTableElement;
};
/** Başlığın YAPRAK kolonları soldan sağa: üst satırdaki grup başlığı yerine alt satırdakiler. */
function yaprakBasliklar(c: HTMLElement) {
  const [ust, alt] = [...tablo(c).querySelectorAll(':scope > thead > tr')] as HTMLElement[];
  const altlar = [...alt.children] as HTMLTableCellElement[];
  const sonuc: HTMLTableCellElement[] = [];
  for (const th of [...ust.children] as HTMLTableCellElement[]) {
    if (th.getAttribute('scope') === 'colgroup') {
      sonuc.push(...altlar.splice(0, th.colSpan));
    } else {
      sonuc.push(th);
    }
  }
  expect(altlar, 'alt başlık satırında gruba ait olmayan başlık kaldı').toEqual([]);
  return sonuc;
}
const basligi = (th: HTMLElement) => th.firstChild?.textContent || '';
/**
 * thead'in GERÇEK YERLEŞİMİ (HTML tablo modeli): rowSpan/colSpan ızgarası; her th → x/y/w/h.
 * NEDEN (doğrulama bulgusu, 2026-10-03): yaprakBasliklar() DOM SIRASINI okur, tarayıcının
 * yerleşimini değil. Üst satırdaki rowSpan={2} düşünce (K13) Ağ başlığı Uygulama'nın, Tanım
 * SPA'nın, İstek Uygulama isteği'nin üstüne kayıyordu ve bütün testler yeşil kalıyordu.
 */
function baslikIzgarasi(c: HTMLElement) {
  const trler = [...tablo(c).querySelectorAll(':scope > thead > tr')] as HTMLTableRowElement[];
  const dolu: boolean[][] = trler.map(() => []);
  const yer = new Map<HTMLTableCellElement, { x: number; y: number; w: number; h: number }>();
  trler.forEach((tr, y) => {
    let x = 0;
    for (const th of [...tr.cells]) {
      while (dolu[y][x]) {
        x++;
      }
      const w = Math.max(1, th.colSpan);
      const h = Math.min(Math.max(1, th.rowSpan), trler.length - y);
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          dolu[y + dy][x + dx] = true;
        }
      }
      yer.set(th, { x, y, w, h });
      x += w;
    }
  });
  return { yer, satirSayisi: trler.length };
}
/** <colgroup> aralıkları [ilk sütun, son sütun + 1) — scope="colgroup" başlığının kapsamı. */
function sutunGruplari(c: HTMLElement) {
  let x = 0;
  return ([...tablo(c).querySelectorAll(':scope > colgroup')] as HTMLElement[]).map((cg) => {
    const n = cg.querySelectorAll(':scope > col').length;
    const r = [x, x + n] as const;
    x += n;
    return r;
  });
}
/**
 * Başlık yerleşimi = satır yerleşimi: her satırdaki i. hücrenin (data-kolon=k) başlığı ızgarada
 * TAM i. sütunda, tek sütun genişliğinde ve başlığın SON satırına değiyor (yaprak); "Reverse
 * proxy" grubu yalnız kendi kolonlarının üstünde ve KENDİ <colgroup>'unu kapsıyor.
 */
function basligiYerlesimleDogrula(c: HTMLElement) {
  const { yer, satirSayisi } = baslikIzgarasi(c);
  const thOf = (k: string) =>
    tablo(c).querySelector(`:scope > thead th[data-kolon="${k}"]`) as HTMLTableCellElement;
  const ornek = satirlar(c)[0];
  const kolonlar = [...ornek.children].map((td) => (td as HTMLElement).dataset.kolon || '');
  kolonlar.forEach((k, i) => {
    const p = yer.get(thOf(k));
    expect(p, `başlık yok: ${k}`).toBeDefined();
    expect([p?.x, p?.w, (p?.y ?? 0) + (p?.h ?? 0)], `${k} başlığı ${i}. sütunda değil`).toEqual([
      i,
      1,
      satirSayisi
    ]);
  });
  const grup = tablo(c).querySelector(
    ':scope > thead th[scope="colgroup"]'
  ) as HTMLTableCellElement;
  const g = yer.get(grup);
  const rpSutun = kolonlar.flatMap((k, i) => (['rp', 'rpIstek'].includes(k) ? [i] : []));
  expect([g?.x, g?.w, g?.y], 'Reverse proxy grubu kendi kolonlarının üstünde değil').toEqual([
    rpSutun[0],
    rpSutun.length,
    0
  ]);
  // scope="colgroup" başlığı AYNI sütun grubundaki hücrelere bağlanır: o grup tam RP kolonları.
  const cg = sutunGruplari(c).find(([a, b]) => a <= (g?.x ?? -1) && (g?.x ?? -1) < b);
  expect(cg, 'Reverse proxy kendi <colgroup>unda değil').toEqual([
    rpSutun[0],
    rpSutun[0] + rpSutun.length
  ]);
}

describe('NginxSpaDiscovery — kolon düzeni ve görünüm (2026-10-03)', () => {
  it('iki satırlı başlık: "Reverse proxy" altında Tanım / İstek; başlık sırası = her satırın hücre sırası', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBeGreaterThan(0));
    const grup = tablo(container).querySelector(
      'thead th[scope="colgroup"]'
    ) as HTMLTableCellElement;
    expect(grup.textContent).toBe('Reverse proxy');
    expect(grup.colSpan).toBe(2);
    const yap = yaprakBasliklar(container);
    expect(yap.map((th) => [th.dataset.kolon, basligi(th)])).toEqual(DUZEN);
    // Erişilebilirlik: her yaprak başlık scope="col"; "Uygulama isteği" Dynatrace olduğunu söyler.
    for (const th of yap) {
      expect(th.getAttribute('scope'), th.dataset.kolon).toBe('col');
    }
    expect(yap.find((th) => th.dataset.kolon === 'istek')?.getAttribute('title')).toContain(
      'Dynatrace'
    );
    // Ağ başlığı Özet ile aynı sınıfı anlatır (networkDomain), route TLS'i değil.
    expect(yap.find((th) => th.dataset.kolon === 'ag')?.getAttribute('title')).toContain(
      'networkDomain'
    );
    // data-kolon ile aranan hücre YANLIŞ kolonda durmuyor: her satır başlıkla aynı sırada ve
    // aynı sayıda hücre taşır; <col> sayısı da aynı.
    for (const tr of satirlar(container)) {
      expect([...tr.children].map((td) => (td as HTMLElement).dataset.kolon)).toEqual(
        DUZEN.map(([k]) => k)
      );
    }
    expect(tablo(container).querySelectorAll(':scope > colgroup > col').length).toBe(DUZEN.length);
    // DOM sırası yetmez: tarayıcının rowSpan/colSpan yerleşiminde de başlık doğru kolonda.
    basligiYerlesimleDogrula(container);
    // YAPIŞKAN ilk kolon ve başlık bağlantısı (görsel ölçü jsdom'da yok; bağlantı burada, CSS
    // kuralları ve kabın yükseklik sınırı nginx-console.test.js GS28'de).
    const kap = tablo(container).parentElement as HTMLElement;
    expect(kap.classList.contains('ng-spa-kap'), 'kaydırma kabı .ng-spa-kap değil').toBe(true);
    expect(kap.classList.contains('overflow-auto')).toBe(true);
    const ilkler = [
      tablo(container).querySelector(':scope > thead th[data-kolon="uygulama"]'),
      ...satirlar(container).map((tr) => hucre(tr, 'uygulama'))
    ];
    for (const el of ilkler) {
      expect(el?.classList.contains('ng-yapiskan')).toBe(true);
    }
    expect(tablo(container).querySelectorAll('.ng-yapiskan').length).toBe(ilkler.length);
    // ESNEYEN KOLON: artan genişliği YALNIZ Adresler alır (öteki <col>'lar 1px = içerik kadar).
    const genislik = [...tablo(container).querySelectorAll(':scope > colgroup > col')].map(
      (col) => (col as HTMLElement).style.width
    );
    expect(genislik).toEqual(DUZEN.map(([k]) => (k === 'adresler' ? '' : '1px')));
  });

  it('birleşik hücre: uygulama + namespace/ortam + SPA durum rozeti; ad düğmesi satırı klavyeyle açar', async () => {
    const UZUN = 'kurumsal-nakit-yonetimi-raporlama-paneli';
    sahte.govde = () =>
      govdeElle([
        // namespace ortamı İÇERMEZ: ortam etiketi ancak kendi öğesinden gelebilir (eski
        // `toContain('prod')` kontrolü 'odeme-prod' namespace'iyle zaten sağlanıyordu, K1).
        elle({
          application: 'miss-ui',
          namespace: 'odeme-merkez',
          pattern: 'uymuyor',
          patternMiss: true
        }),
        elle({ application: 'yalanci-app-v', spa: 'hayir', patternFalse: true }),
        elle({ application: `${UZUN}-app-v`, namespace: 'odeme-merkez' }),
        elle({ application: `${UZUN}-app-emb-v`, namespace: 'odeme-merkez' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    // SPA olmayan (yalanci-app-v) 2026-12-02'den beri listelenmez.
    await waitFor(() => expect(satirlar(container).length).toBe(3));
    expect(() => satirOf(container, 'yalanci-app-v')).toThrow();
    const u = hucre(satirOf(container, 'miss-ui'), 'uygulama');
    const dugme = u.querySelector('button');
    if (!dugme) {
      throw new Error('ad düğmesi yok');
    }
    // Kısaltılan (truncate) her metin ipucunda TAM okunur.
    expect(dugme.textContent).toBe('miss-ui');
    expect(dugme.getAttribute('title')).toBe('miss-ui');
    const ns = u.querySelector('[title="odeme-merkez"]') as HTMLElement | null;
    expect(ns?.textContent).toBe('odeme-merkez');
    expect(u.querySelector('[data-testid="ortam"]')?.textContent).toBe('prod');
    // KONTRAST: namespace satırı --text-secondary (MUTED küçük metinde AA altında kalıyordu).
    expect(ns?.parentElement?.getAttribute('style') || '').toContain('var(--text-secondary)');
    // ORTADAN KISALTMA: ayırt eden "-app-v" / "-app-emb-v" eki KISALMAYAN ayrı öğede; baş
    // kısım kısalır. Sondan kesmek iki kardeşi aynı gösteriyordu.
    for (const ek of ['-app-v', '-app-emb-v']) {
      const d = hucre(satirOf(container, `${UZUN}${ek}`), 'uygulama').querySelector('button');
      const [bas, son] = [...(d?.children || [])] as HTMLElement[];
      expect(d?.textContent, ek).toBe(`${UZUN}${ek}`);
      expect(d?.getAttribute('title'), ek).toBe(`${UZUN}${ek}`);
      expect(bas?.textContent, ek).toBe(UZUN);
      expect(bas?.classList.contains('truncate'), ek).toBe(true);
      expect(son?.textContent, ek).toBe(ek);
      expect(son?.classList.contains('truncate'), ek).toBe(false);
      expect(son?.classList.contains('shrink-0'), ek).toBe(true);
    }
    // Kalıp dışı adda son "-parça" ayrılır.
    expect(dugme.children[1]?.textContent).toBe('-ui');
    // SPA KOLONU KALKTI (kullanıcı, 2026-11-12): SPA satırında rozet YOK.
    expect(container.querySelector('[data-kolon="spa"]')).toBeNull();
    expect(u.querySelector('[data-testid="spa-durum"]')).toBeNull();
    // Düğmenin kendi işleyicisi yok: tıklama satıra kabarır, satır BİR kez açılır.
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme);
    await waitFor(() => expect(dugme.getAttribute('aria-expanded')).toBe('true'));
    expect(container.querySelectorAll('tr.ng-ayrinti').length).toBe(1);
  });

  it('Adresler ve Cluster\'lar: ilk öğe + "+N" çipi; TAMAMI ipucunda ve ayrıntı panelinde; eski cluster işaretli', async () => {
    const hosts = [
      'cok-ui-odeme-prod.apps.fw.sirket.invalid',
      'a2.apps.fw.sirket.invalid',
      'a3.ornekbanka.invalid'
    ];
    const clusters = ['orocpprod1', 'orocpprod2', 'orocpankprod1'];
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'cok-ui', hosts, clusters, staleClusters: ['orocpprod2'] }),
        elle({ application: 'tek-ui', hosts: ['tekui.ornekbanka.invalid'] }),
        elle({ application: 'adressiz-ui', hosts: [], routes: ['adressiz-route'] })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(3));
    const s = satirOf(container, 'cok-ui');
    const adr = hucre(s, 'adresler');
    expect(adr.textContent).toBe('cok-ui-odeme-prod.apps.fw.sirket.invalid+2');
    // ADRES İKİ PARÇA (doğrulama bulgusu, 2026-10-03): varsayılan route adresinde
    // "<uygulama>-<namespace>" öneki (1. kolonun tekrarı) ayrı ve kısalabilir öğede; ayırt eden
    // alan adı soneki AYRI öğede (index.css: flex-shrink 0, GS28). Eskiden adres sondan
    // kesiliyor, görünen kısım yalnız tekrar eden önek oluyordu.
    expect(adr.querySelector('.ng-adres-on')?.textContent).toBe('cok-ui-odeme-prod');
    expect(adr.querySelector('.ng-adres-son')?.textContent).toBe('.apps.fw.sirket.invalid');
    // Kurumsal adreste baş kısım anlamlı: bölünmez.
    const tek = hucre(satirOf(container, 'tek-ui'), 'adresler');
    expect(tek.querySelector('.ng-adres-son')).toBeNull();
    expect(tek.querySelector('.ng-adres-tek')?.textContent).toBe('tekui.ornekbanka.invalid');
    const adrIpucu = adr.firstElementChild?.getAttribute('title') || '';
    for (const h of hosts) {
      expect(adrIpucu).toContain(h);
    }
    const cl = hucre(s, 'clusterlar');
    expect(cl.textContent).toContain('orocpprod1+2');
    expect(cl.textContent).not.toContain('orocpankprod1');
    expect(cl.textContent).toContain('1/3 önceki koşudan');
    const clIpucu = cl.firstElementChild?.getAttribute('title') || '';
    expect(clIpucu).toContain('orocpprod2 · önceki koşudan');
    expect(clIpucu).toContain('orocpankprod1');
    expect(clIpucu).not.toContain('orocpprod1 · önceki');
    // Tek öğede çip yok; adres yoksa route adı (eski davranış).
    expect(hucre(satirOf(container, 'tek-ui'), 'adresler').querySelector('.ng-cip')).toBeNull();
    expect(hucre(satirOf(container, 'adressiz-ui'), 'adresler').textContent).toBe('adressiz-route');
    // Ayrıntı paneli: hepsi listelenir, eski cluster işaretli.
    fireEvent.click(s);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ayrinti-uygulama"]')).not.toBeNull()
    );
    const ayr = container.querySelector('[data-testid="ayrinti-uygulama"]')?.textContent || '';
    for (const x of [...hosts, ...clusters]) {
      expect(ayr).toContain(x);
    }
    expect(ayr).toContain('orocpprod2 önceki koşudan');
  });

  // TABLO GÜDÜMLÜ (doğrulama bulgusu, 2026-10-03): eski test yalnız istek / rp / envanter
  // kolonlarının 'olculemedi' satırına bakıyordu; RP isteği (ölçülemedi / kaynak yok kesik,
  // istek yok düz — K3'ün en kritik yeri), Ağ "bilinmiyor", SPA "Bilinmiyor" ve "ölçüm yok"
  // yer bazında hiç sınanmıyordu (K2..K6 mutantları yaşıyordu). Her (kolon, durum) çifti için
  // rozet METNİ ve kesik çerçevenin (ng-olcum) OLUP OLMADIĞI.
  const KESIK: [string, Kolon, Partial<NgSpaApp>, string, boolean][] = [
    ['i-olcumyok', 'istek', { istek: 'olcum-yok' }, 'ölçüm yok', true],
    ['i-olculemedi', 'istek', { istek: 'olculemedi' }, 'ölçülemedi', true],
    ['i-yok', 'istek', { istek: 'yok', reqShown: 0 }, 'istek yok', false],
    ['i-servisyok', 'istek', { istek: 'servis-yok' }, 'servis yok', false],
    // Ağ sınıfı (agSinifi) ölçülemedi ya da yanıtta yok: kesik "ölçülemedi"; internet / intranet DEĞİL.
    [
      'ag-olculemedi',
      'ag',
      { agSinifi: { deger: 'olculemedi', kaynak: null, sebep: 'networkDomain okunamadı' } },
      'ölçülemedi',
      true
    ],
    ['ag-sinifsiz', 'ag', { ag: 'internet' }, 'ölçülemedi', true],
    ['rp-olculemedi', 'rp', { rp: 'olculemedi', rpNeden: 'host-taranmadi' }, 'ölçülemedi', true],
    ['rp-tanimsiz', 'rp', { rp: 'tanimsiz' }, 'tanımsız', false],
    [
      'rpi-olculemedi',
      'rpIstek',
      { rp: 'tanimli', rpIstek: 'olculemedi', rpOlcum: '0/1' },
      'ölçülemedi (0/1)',
      true
    ],
    [
      'rpi-kaynakyok',
      'rpIstek',
      { rp: 'tanimli', rpIstek: 'kaynak-yok' },
      'ölçüm kaynağı yok',
      true
    ],
    ['rpi-yok', 'rpIstek', { rp: 'tanimli', rpIstek: 'yok', rpReq7: 0 }, 'istek yok', false],
    ['rpi-ayrilamaz', 'rpIstek', { rp: 'tanimli', rpIstek: 'ayrilamaz' }, 'ayrılamaz', false],
    ['env-olculemedi', 'envanter', { inventory: 'olculemedi' }, 'ölçülemedi', true],
    ['env-degil', 'envanter', { inventory: 'kayitli-degil' }, 'kayıtlı değil', false]
  ];

  it('"ölçülemedi" türü rozet "yok"tan renk DIŞINDA da ayrılır (kesik çerçeve) — her kolonda, her durumda', async () => {
    sahte.govde = () => govdeElle(KESIK.map(([app, , o]) => elle({ application: app, ...o })));
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(KESIK.length));
    for (const [app, kolon, , metin, kesik] of KESIK) {
      // Kararın rozeti hücrenin 1. satırında (2. satırdaki ikincil rozetler ayrı).
      const r = hucre(satirOf(container, app), kolon).querySelector(
        ':scope > span > span:first-child .pf-label'
      );
      expect(r?.textContent, `${app}/${kolon}`).toBe(metin);
      expect(r?.classList.contains('ng-olcum'), `${app}/${kolon} kesik çerçeve`).toBe(kesik);
    }
  });

  it('liste yalnız SPA; SPA olmayan listelenmez; ölçülemeyen ayrı sayı + "göster" ile, KESİK "SPA ölçülemedi" rozetiyle; SPA rozetsiz', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'spa-bilinmiyor',
          spa: 'bilinmiyor',
          notes: ['x-not'],
          rp: 'uygulanamaz'
        }),
        elle({ application: 'spa-hayir', spa: 'hayir', rp: 'uygulanamaz' }),
        elle({ application: 'spa-evet', spa: 'evet' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const rozet = (app: string) =>
      hucre(satirOf(container, app), 'uygulama').querySelector('[data-testid="spa-durum"]');
    expect(rozet('spa-evet')).toBeNull();
    expect(() => satirOf(container, 'spa-hayir')).toThrow();
    expect(() => satirOf(container, 'spa-bilinmiyor')).toThrow();
    expect(container.textContent).toContain('1 SPA');
    const dugme = container.querySelector('[data-testid="spa-olculemedi"]') as HTMLButtonElement;
    expect(dugme.textContent).toContain('+1 uygulamanın SPA olup olmadığı ölçülemedi');
    expect(dugme.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(dugme);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const bil = rozet('spa-bilinmiyor');
    expect(bil?.textContent).toBe('SPA ölçülemedi');
    expect(bil?.classList.contains('ng-olcum')).toBe(true);
    expect(bil?.getAttribute('title')).toContain('x-not');
    expect(hucre(satirOf(container, 'spa-bilinmiyor'), 'rp').textContent).toBe('—');
    // "SPA değil" satırı hiçbir görünümde listelenmez.
    expect(container.textContent).not.toContain('spa-hayir');
    // "süzgeçleri temizle" SPA görünümüne döner.
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'süzgeçleri temizle'
      ) as HTMLButtonElement
    );
    await waitFor(() => expect(satirlar(container)[0]?.textContent).toContain('spa-evet'));
  });

  it('"Uygulama isteği" (Dynatrace) Kolonlar menüsünden gizlenir, tercih hatırlanır; varsayılan görünür', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const r1 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r1.container).length).toBe(1));
    expect(r1.container.querySelector('td[data-kolon="istek"]')).not.toBeNull();
    fireEvent.click(r1.getByRole('button', { name: /^Kolonlar/ }));
    fireEvent.click(r1.getByRole('checkbox', { name: 'Uygulama isteği' }));
    expect(r1.container.querySelector('[data-kolon="istek"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) || 'null')).toEqual({
      yogunluk: 'siki',
      gizli: ['istek']
    });
    r1.unmount();
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container).length).toBe(1));
    expect(r2.container.querySelector('[data-kolon="istek"]')).toBeNull();
    expect(yaprakBasliklar(r2.container).map((th) => th.dataset.kolon)).toEqual(
      DUZEN.map(([k]) => k).filter((k) => k !== 'istek')
    );
    basligiYerlesimleDogrula(r2.container);
  });

  it('ölçülemedi nedeni ikinci satırda kısa adla; tam metin ipucunda', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'olc-ui', rp: 'olculemedi', rpNeden: 'host-taranmadi' }),
        elle({ application: 'yok-ui', istek: 'yok', reqShown: 0, rp: 'tanimsiz' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(2));
    const olc = satirOf(container, 'olc-ui');
    const yok = satirOf(container, 'yok-ui');
    expect(hucre(yok, 'istek').textContent).toBe('istek yok');
    expect(hucre(yok, 'rp').textContent).toBe('tanımsız');
    expect(hucre(olc, 'rp').textContent).toBe('ölçülemedi sunucu taranmadı');
    expect(ipucu(hucre(olc, 'rp'))).toContain('son taramada yok');
  });

  it('yoğunluk ve gizli kolonlar tarayıcıda hatırlanır; yeniden açılışta aynı görünüm', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const r1 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r1.container).length).toBe(1));
    expect(tablo(r1.container).dataset.yogunluk).toBe('siki');
    const rahat = r1.getByRole('button', { name: 'Rahat' });
    expect(rahat.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(rahat);
    expect(tablo(r1.container).dataset.yogunluk).toBe('rahat');
    expect(rahat.getAttribute('aria-pressed')).toBe('true');
    // YALNIZ yoğunluk değişikliği de HEMEN yazılır (doğrulama bulgusu: kolon gizleme yazımı
    // `{...gorunum}` ile 'rahat'ı da taşıdığından, Rahat tıklamasındaki eksik yazım görünmüyordu;
    // K14). Kolon menüsüne dokunmadan kayıt okunur.
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) || 'null')).toEqual({
      yogunluk: 'rahat',
      gizli: []
    });
    fireEvent.click(r1.getByRole('button', { name: /^Kolonlar/ }));
    fireEvent.click(r1.getByRole('checkbox', { name: 'Adresler' }));
    expect(r1.container.querySelector('[data-kolon="adresler"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) || 'null')).toEqual({
      yogunluk: 'rahat',
      gizli: ['adresler']
    });
    r1.unmount();
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container).length).toBe(1));
    expect(tablo(r2.container).dataset.yogunluk).toBe('rahat');
    expect(r2.container.querySelector('[data-kolon="adresler"]')).toBeNull();
    expect(r2.container.querySelector('td[data-kolon="clusterlar"]')).not.toBeNull();
    expect(r2.getByRole('button', { name: /^Kolonlar/ }).textContent).toContain('1 gizli');
    // Adresler gizliyken artan genişliği SON kolon alır; ötekiler içerik kadar.
    const g = [...tablo(r2.container).querySelectorAll(':scope > colgroup > col')].map(
      (col) => (col as HTMLElement).style.width
    );
    expect(g.at(-1)).toBe('');
    expect(g.slice(0, -1).every((w) => w === '1px')).toBe(true);
    basligiYerlesimleDogrula(r2.container);
  });

  it('tercih okunamazsa (bozuk kayıt, zorunlu kolonu gizleyen kayıt, erişim hatası) varsayılan görünüm; yazılamazsa ekran çökmez', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const kurulumlar: [string, () => void][] = [
      ['bozuk JSON', () => localStorage.setItem(GORUNUM_ANAHTARI, '{bozuk')],
      [
        'zorunlu kolon',
        () =>
          localStorage.setItem(
            GORUNUM_ANAHTARI,
            JSON.stringify({ yogunluk: 'dev', gizli: ['rp', 'uygulama', 'olmayan'] })
          )
      ],
      [
        'erişim hatası',
        () =>
          vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('SecurityError');
          })
      ]
    ];
    for (const [ad, kur] of kurulumlar) {
      localStorage.clear();
      kur();
      const r = render(<NginxSpaDiscovery />);
      await waitFor(() => expect(satirlar(r.container).length, ad).toBe(1));
      expect(tablo(r.container).dataset.yogunluk, ad).toBe('siki');
      expect(yaprakBasliklar(r.container).length, ad).toBe(DUZEN.length);
      r.unmount();
      vi.restoreAllMocks();
    }
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const r = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r.container).length).toBe(1));
    fireEvent.click(r.getByRole('button', { name: 'Rahat' }));
    expect(tablo(r.container).dataset.yogunluk).toBe('rahat');
  });

  it('gizli kolonla ayrıntı satırı ve boş sonuç satırı colSpan = görünür kolon sayısı = satırdaki hücre sayısı', async () => {
    localStorage.setItem(
      GORUNUM_ANAHTARI,
      JSON.stringify({ yogunluk: 'siki', gizli: ['envanter', 'clusterlar'] })
    );
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' }), elle({ application: 'b-ui' })]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(2));
    const n = yaprakBasliklar(container).length;
    expect(n).toBe(DUZEN.length - 2);
    for (const tr of satirlar(container)) {
      expect(tr.children.length).toBe(n);
    }
    expect(tablo(container).querySelectorAll(':scope > colgroup > col').length).toBe(n);
    fireEvent.click(satirOf(container, 'a-ui'));
    const ayr = container.querySelector('tr.ng-ayrinti > td') as HTMLTableCellElement | null;
    expect(ayr?.colSpan).toBe(n);
    const ara = container.querySelector('input[placeholder="uygulama, namespace ya da adres"]');
    if (!ara) {
      throw new Error('arama kutusu yok');
    }
    fireEvent.change(ara, { target: { value: 'hicbiri-yok' } });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="bos-sonuc"]')).not.toBeNull()
    );
    const bos = container.querySelector('[data-testid="bos-sonuc"]') as HTMLTableCellElement;
    expect(bos.colSpan).toBe(n);
    expect(bos.textContent).toContain('Bu süzgeçlerle uygulama yok; toplam 2 uygulama var.');
  });

  it('"Kolonlar" menüsü klavyeyle: aria-expanded, yalnız gizlenebilir dört kolon, Esc kapatır ve odak düğmeye döner; dışarı tık kapatır', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const { container, getByRole } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const dugme = getByRole('button', { name: /^Kolonlar/ });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    const panel = document.getElementById(dugme.getAttribute('aria-controls') || '-');
    if (!panel) {
      throw new Error('aria-controls paneli göstermiyor');
    }
    expect([...panel.querySelectorAll('label')].map((l) => l.textContent?.trim())).toEqual([
      'Uygulama isteği',
      'Route envanteri',
      'Adresler',
      "Cluster'lar"
    ]);
    const kutu = getByRole('checkbox', { name: 'Route envanteri' }) as HTMLInputElement;
    expect(kutu.checked).toBe(true);
    kutu.focus();
    fireEvent.keyDown(kutu, { key: 'Escape' });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(dugme);
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    fireEvent.mouseDown(document.body);
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
  });
});

// ── İKİNCİ SATIR: ROZETLER KIRPILMAZ + KOLON İÇERİKLERİ (doğrulama bulguları, 2026-10-03) ──
// Eskiden hücrenin 2. satırı TEK kırpılan satırdı (11rem + "…"). Rozet bölünmeyen bir kutu
// olduğundan kısa neden metninin ARDINDAKİ rozet tarayıcıda HİÇ çizilmiyordu: "ölçülemedi /
// sunucu taranmadı…" görünür, "PROD RP'sinde tanımlı" görünmez; tanımlı hücrede
// BROKEN_INCLUDE ve Ağ'daki kırmızı "RP'de tanımlı" "…" arkasında. Testler textContent'e
// baktığı için yeşil kalıyordu. Görünürlük jsdom'da ölçülemez; güvence YAPIDADIR:
//   - 2. satırda yalnız rozetler (.pf-label) ve EN SONDA en fazla bir düz metin (.ng-kisa);
//   - kırpılan tek öğe .ng-kisa (index.css: .ng-ikinci sarar, kırpmaz — GS28);
//   - kırmızı (kötü) rozet her zaman öteki rozetlerden ÖNCE.
// Ayrıca HEAD'den beri bekçisiz kalan kolon içerikleri (Ağ metni, "kısmi", sorun kodları,
// ortam dışı, zayıf kanıt, envanter farkı) burada sınanır.
const IKINCI_FIXTURE = (): Partial<NgSpaApp>[] => [
  // (b) kendi ortamında ölçülemedi + yalnız PROD RP'de tanımlı (spa-rp.cjs gerçekten üretir).
  elle({
    application: 'b-ui',
    namespace: 'kart-test',
    env: 'test',
    rp: 'olculemedi',
    rpNeden: 'host-taranmadi',
    rpSorun: ['ORTAM_DISI'],
    rpOrtamDisi: ['PROD'],
    rpReq7Disi: 900
  }),
  // (c) RP isteği kısmi (sunucu taranmadı) + başka ortamın isteği.
  elle({
    application: 'c-ui',
    namespace: 'kart-test',
    env: 'test',
    rp: 'tanimli',
    rpYol: ['include'],
    rpHost: '3/4',
    rpSorun: ['ORTAM_DISI'],
    rpOrtamDisi: ['PROD'],
    rpIstek: 'kismi',
    rpIstekNeden: ['host-taranmadi'],
    rpReq7: 0,
    rpReq24: 0,
    rpReq7Disi: 900,
    rpPencereSa: 168
  }),
  // İki sorun kodu + ortam dışı + eşleşme; Ağ: envanter farkı + intranet/RP çelişkisi.
  elle({
    application: 'cok-sorun-ui',
    ag: 'intranet',
    agSinifi: { deger: 'intranet', kaynak: 'nd', sebep: null },
    agSay: { reencrypt: 2 },
    agEnvanter: 'celisik',
    agCelisikRoute: 3,
    agCelisme: true,
    rp: 'tanimli',
    rpYol: ['proxy', 'include'],
    rpHost: '4/6',
    rpEsles: 'ek-prod',
    rpSorun: ['BROKEN_INCLUDE', 'NOT_DEPLOYED', 'ORTAM_DISI'],
    rpOrtamDisi: ['TEST'],
    rpIstek: 'var',
    rpReq7: 9
  }),
  elle({
    application: 'zayif-ui',
    weakEvidence: true,
    istek: 'var',
    reqShown: 5,
    agSinifi: { deger: 'internet', kaynak: 'nd-varsayilan', sebep: null }
  }),
  elle({ application: 'miss-ui', pattern: 'uymuyor', patternMiss: true }),
  // networkDomain kullanılamadı: sınıf route'tan (yedek) — 2. satırda "route'tan" rozeti.
  elle({
    application: 'kar-ui',
    ag: 'karisik',
    agSay: { passthrough: 1, reencrypt: 1 },
    agSinifi: { deger: 'internet', kaynak: 'route', sebep: null }
  }),
  elle({ application: 'dig-ui', ag: 'diger', agSay: { edge: 1 }, rp: 'uygulanamaz' }),
  elle({
    application: 'bil-ui',
    ag: 'bilinmiyor',
    agSay: { bos: 1 },
    agSinifi: { deger: 'olculemedi', kaynak: null, sebep: 'networkDomain bayat' }
  }),
  elle({
    application: 'eski-ui',
    clusters: ['orocpprod1', 'orocpprod2'],
    staleClusters: ['orocpprod2']
  }),
  elle({ application: 'kap-ui', rp: 'kapsam-disi', rpNeden: 'rp-listesi-yok' })
];

describe('NginxSpaDiscovery — ikinci satır ve kolon içerikleri (2026-10-03)', () => {
  beforeEach(() => {
    sahte.govde = () => govdeElle(IKINCI_FIXTURE());
  });
  const ikinci = (td: HTMLElement) => td.querySelector('.ng-ikinci') as HTMLElement | null;
  const parcalar = (td: HTMLElement) =>
    [...(ikinci(td)?.children || [])].map((el) => [
      el.classList.contains('pf-label')
        ? 'rozet'
        : el.classList.contains('ng-kisa')
          ? 'metin'
          : el.className,
      el.textContent
    ]);

  it('her hücrenin 2. satırı: önce rozetler (kırmızı en önde), en sonda tek düz metin; çıplak metin ve rozet saran kısaltma YOK', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(IKINCI_FIXTURE().length));
    const hepsi = [...tablo(container).querySelectorAll('.ng-ikinci')] as HTMLElement[];
    // Ön koşul: fixture rozet + metin karışımını gerçekten üretiyor.
    expect(hepsi.some((s) => s.querySelector('.pf-label') && s.querySelector('.ng-kisa'))).toBe(
      true
    );
    for (const s of hepsi) {
      const yer = `${s.closest('tr')?.querySelector('button')?.textContent}/${(s.closest('td') as HTMLElement)?.dataset.kolon}`;
      for (const n of [...s.childNodes]) {
        if (n.nodeType === Node.TEXT_NODE) {
          expect(n.textContent?.trim(), `${yer}: 2. satırda çıplak metin`).toBe('');
        }
      }
      const tur = [...s.children].map((el) =>
        el.classList.contains('pf-label') ? 'r' : el.classList.contains('ng-kisa') ? 'm' : '?'
      );
      expect(tur.join(''), `${yer}: 2. satır sırası`).toMatch(/^r*m?$/);
      for (const k of s.querySelectorAll('.ng-kisa')) {
        expect(k.children.length, `${yer}: kısaltılan metnin içinde öğe`).toBe(0);
      }
      const kirmizi = [...s.children].map((el) => el.classList.contains('pf-label--red'));
      expect(
        kirmizi.indexOf(false) === -1 || kirmizi.lastIndexOf(true) < kirmizi.indexOf(false),
        `${yer}: kırmızı rozet sonda`
      ).toBe(true);
    }
  });

  it('(b) ölçülemedi + ortam dışı: ortam dışı rozeti nedenden ÖNCE; (c) kısmi + başka ortamın isteği: rozet nedenden ÖNCE', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(IKINCI_FIXTURE().length));
    expect(parcalar(hucre(satirOf(container, 'b-ui'), 'rp'))).toEqual([
      ['rozet', "PROD RP'sinde tanımlı"],
      ['metin', 'sunucu taranmadı']
    ]);
    const c = hucre(satirOf(container, 'c-ui'), 'rpIstek');
    // "kısmi" bir ALT SINIRDIR: "istek yok" DEĞİL (K8).
    expect(c.querySelector(':scope > span > span:first-child')?.textContent).toBe('0 kısmi');
    expect(c.textContent).not.toContain('istek yok');
    expect(parcalar(c)).toEqual([
      ['rozet', 'ortam dışı PROD: 900'],
      ['metin', 'sunucu taranmadı']
    ]);
  });

  it('tanımlı hücre: her sorun kodu AYRI kırmızı rozet, sonra ortam dışı, sonra eşleşme; Ağ: kırmızı çelişki önce, envanter farkı sayısıyla; çelişki ayrıntı panelinde de yazar', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(IKINCI_FIXTURE().length));
    const s = satirOf(container, 'cok-sorun-ui');
    expect(parcalar(hucre(s, 'rp'))).toEqual([
      ['rozet', 'BROKEN_INCLUDE'],
      ['rozet', 'NOT_DEPLOYED'],
      ['rozet', 'ortam dışı: TEST'],
      ['rozet', "'-prod' eki"]
    ]);
    for (const r of hucre(s, 'rp').querySelectorAll('[data-testid="rp-sorun"]')) {
      expect(r.classList.contains('pf-label--red'), r.textContent || '').toBe(true);
    }
    expect(parcalar(hucre(s, 'ag'))).toEqual([
      ['rozet', "RP'de tanımlı"],
      ['rozet', 'envanter farklı (3)']
    ]);
    expect(ipucu(hucre(s, 'ag'))).toContain('Çelişki');
    fireEvent.click(s);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ayrinti-ag-celisme"]')).not.toBeNull()
    );
    expect(container.querySelector('[data-testid="ayrinti-ag-celisme"]')?.textContent).toContain(
      "internet RP'de tanımlı"
    );
    expect(container.querySelector('tr.ng-ayrinti')?.textContent).toContain('(3 route)');
  });

  it('kolon içerikleri: Ağ etiketi, zayıf kanıt, kalıba uymuyor, kapsam dışı nedeni, önceki koşu rozeti', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(IKINCI_FIXTURE().length));
    const ilkSatir = (app: string, k: Kolon) =>
      hucre(satirOf(container, app), k).querySelector(':scope > span > span:first-child')
        ?.textContent;
    // Ağ kolonu GERÇEKTEN Ağ hücresini çizer (K15: yerine envanter hücresi bağlanırsa). 2026-12-02: değer
    // Özet ile AYNI sınıf (agSinifi), route TLS (`ag`) DEĞİL: karışık route'lu kar-ui "Internet" (route yedeği),
    // sınıfı olmayan / ölçülemeyen "ölçülemedi" (internet sayılmaz).
    for (const [app, t] of [
      ['zayif-ui', 'Internet'],
      ['cok-sorun-ui', 'Intranet'],
      ['kar-ui', 'Internet'],
      ['dig-ui', 'ölçülemedi'],
      ['bil-ui', 'ölçülemedi']
    ] as const) {
      expect(ilkSatir(app, 'ag'), app).toBe(t);
    }
    expect(parcalar(hucre(satirOf(container, 'kar-ui'), 'ag'))).toEqual([['rozet', "route'tan"]]);
    expect(ipucu(hucre(satirOf(container, 'kar-ui'), 'ag'))).toContain('Route TLS: karışık');
    expect(ipucu(hucre(satirOf(container, 'zayif-ui'), 'ag'))).toContain(
      'networkDomain etiketi yok → internet'
    );
    expect(ipucu(hucre(satirOf(container, 'bil-ui'), 'ag'))).toContain(
      'Ağ sınıfı ölçülemedi: networkDomain bayat'
    );
    // Zayıf kanıt satırda YOK (kullanıcı, 2026-11-12); ayrıntı panelinde 'SPA kanıtı'nda yazar.
    expect(
      hucre(satirOf(container, 'zayif-ui'), 'uygulama').querySelector('[data-testid="spa-durum"]')
    ).toBeNull();
    expect(satirOf(container, 'zayif-ui').textContent).not.toContain('zayıf kanıt');
    expect(
      hucre(satirOf(container, 'miss-ui'), 'uygulama').querySelector('[data-testid="spa-durum"]')
    ).toBeNull();
    expect(container.textContent).not.toContain('kalıba uymuyor');
    expect(hucre(satirOf(container, 'kap-ui'), 'rp').textContent).toBe(
      'kapsam dışı RP listesi yok'
    );
    expect(parcalar(hucre(satirOf(container, 'eski-ui'), 'clusterlar'))).toEqual([
      ['rozet', '1/2 önceki koşudan']
    ]);
  });
});

// ── 2026-12-01: Ağ sayılarının etiketleri (AG_SAY_ADI) ───────────────────────────────────────
// Keşif agSay'a hostOkunmadi'yı ekledi (DNS geçiş kapsamı 'geçmez' diyemez); ipucunda ham anahtar
// değil "host okunmadı" yazmalı. Her anahtarın etiketi kilitli: biri silinirse ham kod görünür.
describe('NginxSpaDiscovery — Ağ sayıları etiketleri (2026-12-01)', () => {
  it('Ağ ipucu her route sayısını etiketiyle yazar; "host okunmadı" ham anahtar olarak görünmez', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'okunmaz-ui',
          ag: 'internet',
          agSay: {
            passthrough: 2,
            reencrypt: 3,
            edge: 4,
            tlsYok: 5,
            bos: 6,
            kisaDns: 7,
            ozel: 8,
            hostOkunmadi: 9
          }
        })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const ipucu =
      hucre(satirOf(container, 'okunmaz-ui'), 'ag')
        .querySelector('[title]')
        ?.getAttribute('title') || '';
    expect(ipucu).toContain(
      "Route'lar: passthrough 2 · reencrypt 3 · edge/diğer 4 · TLS'siz 5 · bilinmiyor 6 · kısa DNS (sınıfa girmez) 7 · özel alan adı 8 · host okunmadı 9"
    );
    for (const ham of ['hostOkunmadi', 'kisaDns', 'tlsYok', 'ozel ', 'bos ']) {
      expect(ipucu, ham).not.toContain(ham);
    }
  });
});

// ── 2026-10-14: RP servisi, katlanır keşif özeti, JSON olmayan yanıt ──────────────────────
describe('NginxSpaDiscovery — RP servisi, özet kutusu, HTML yanıt (2026-10-14)', () => {
  it('Tanım hücresi "tanımlı" yanında RP servisini yazar (GLOMO / WEBFORMS); servis adı yoksa yazılmaz', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'glo-ui',
          rp: 'tanimli',
          rpYol: ['include'],
          rpHost: '2/2',
          rpServis: ['GLOMO']
        }),
        elle({
          application: 'web-ui',
          rp: 'tanimli',
          rpYol: ['dizin'],
          rpHost: '1/2'
        }),
        elle({ application: 'yok-ui', rp: 'tanimsiz' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(3));
    const glo = hucre(satirOf(container, 'glo-ui'), 'rp');
    expect(glo.querySelector('[data-testid="rp-servis"]')?.textContent).toBe('GLOMO');
    expect(ipucu(glo)).toContain('Reverse proxy: GLOMO');
    const web = hucre(satirOf(container, 'web-ui'), 'rp');
    expect(web.querySelector('[data-testid="rp-servis"]')).toBeNull();
    expect(ipucu(web)).not.toContain('Reverse proxy:');
    expect(
      hucre(satirOf(container, 'yok-ui'), 'rp').querySelector('[data-testid="rp-servis"]')
    ).toBeNull();
  });

  // OZET MATRISI KALKTI (kullanici, 2026-12-02): sayilar Ozet bolumunde. AG SUZGECI Ozet ile ayni sinifi okur
  // (agSinifi; networkDomain kazanir) ve yalniz dort secenek tasir; sinifi olculemeyen (ya da alani olmayan)
  // uygulama Diger'dedir, internet / intranet sayilmaz.
  it('özet matrisi yok; ağ süzgeci yalnız Tümü / Intranet / Internet / Diğer, Özet ile aynı sınıftan (route TLS değil)', async () => {
    sahte.govde = () =>
      govdeElle([
        // route TLS intranet ama networkDomain internet: sınıf INTERNET (networkDomain kazanır).
        elle({
          application: 'nd-int-ui',
          ag: 'intranet',
          agSinifi: { deger: 'internet', kaynak: 'nd', sebep: null }
        }),
        elle({
          application: 'nd-intra-ui',
          ag: 'internet',
          agSinifi: { deger: 'intranet', kaynak: 'nd', sebep: null }
        }),
        elle({
          application: 'olc-ui',
          ag: 'karisik',
          agSinifi: { deger: 'olculemedi', kaynak: null, sebep: 'x' }
        }),
        elle({ application: 'eski-ui', ag: 'yok' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(4));
    expect(container.querySelector('[data-testid="spa-ozet-matrisi"]')).toBeNull();
    expect(container.querySelector('[data-testid="glomo-kapsam"]')).toBeNull();
    const sel = container.querySelector('select[title^="Ağ"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => [o.value, o.textContent])).toEqual([
      ['tumu', 'ağ: tümü'],
      ['intranet', 'Intranet (1)'],
      ['internet', 'Internet (1)'],
      ['diger', 'Diğer (2)']
    ]);
    for (const [deger, beklenen] of [
      ['internet', ['nd-int-ui']],
      ['intranet', ['nd-intra-ui']],
      ['diger', ['olc-ui', 'eski-ui']]
    ] as const) {
      fireEvent.change(sel, { target: { value: deger } });
      expect(
        satirlar(container).map((tr) => tr.querySelector('button')?.textContent),
        deger
      ).toEqual([...beklenen]);
    }
  });

  it('yanıt JSON değilse (ara geçidin HTML sayfası) HTTP durumuyla anlaşılır hata; "Unexpected token" yok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 403,
        headers: { get: () => 'text/html' },
        json: async () => JSON.parse('<!doctype html>'),
        text: async () => '<!doctype html><html><body>Forbidden</body></html>'
      }))
    );
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(container.textContent).toContain('SPA keşfi okunamadı'));
    expect(container.textContent).toContain('HTTP 403');
    expect(container.textContent).not.toContain('Unexpected token');
  });
});

// ORTAM SUZGECI (kullanici, 2026-11-11: "Prod QA Test gibi sadece o ortamda olan uygulamalari
// goruntulemek istiyorum"). Ortam namespace ekinden; eki olmayan "Belirsiz" kovasinda gizlenmez.
describe('NginxSpaDiscovery — ortam süzgeci (2026-11-11)', () => {
  const cokOrtam = () => {
    const disc = [
      A('kart-ui', 'kart-test'),
      A('kart-ui', 'kart-prod', { cluster: 'orocpprod1' }),
      A('pos-ui', 'pos-prod', { cluster: 'orocpprod2' }),
      A('kart-ui', 'kart-qa', { cluster: 'orocpqa1' }),
      A('ekim-ui', 'ekim', { cluster: 'orocptest2' })
    ];
    const kaynak = {
      prxKolon: 4,
      cfg: [],
      dir: [],
      ups: [],
      trf: [],
      tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' }
    };
    const r = buildSpaDiscovery(disc, [], [], [], kaynak);
    return spaYanitGovdesi({
      ok: true,
      tableMissing: false,
      scanDate: GUN,
      ...r,
      hesaplandi: 'H1'
    });
  };
  const dugme = (c: HTMLElement, ad: RegExp) => {
    const b = [...c.querySelectorAll('[data-testid="ortam-secimi"] button')].find((x) =>
      ad.test(x.textContent || '')
    );
    if (!b) {
      throw new Error('ortam düğmesi yok: ' + ad);
    }
    return b as HTMLButtonElement;
  };

  it('yalnız verideki ortamlar düğme olur, sayılarıyla; seçilen ortamın satırları kalır, namespace/cluster listesi ve sayılar o ortama göre', async () => {
    sahte.govde = cokOrtam;
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(5));
    const grup = container.querySelector('[data-testid="ortam-secimi"]') as HTMLElement;
    const etiketler = [...grup.querySelectorAll('button')].map((b) => b.textContent);
    expect(etiketler).toEqual(['Tüm ortamlar5', 'Prod2', 'QA1', 'Test1', 'Belirsiz1']);

    fireEvent.click(dugme(container, /^Prod/));
    expect(dugme(container, /^Prod/).getAttribute('aria-checked')).toBe('true');
    expect(satirlar(container).length).toBe(2);
    expect(satirlar(container).every((tr) => /-prod/.test(tr.textContent || ''))).toBe(true);
    const ns = container.querySelector('select[title="Namespace"]') as HTMLSelectElement;
    expect([...ns.options].map((o) => o.value)).toEqual(['tumu', 'kart-prod', 'pos-prod']);
    const cl = container.querySelector('select[title="Cluster"]') as HTMLSelectElement;
    expect([...cl.options].map((o) => o.value)).toEqual(['tumu', 'orocpprod1', 'orocpprod2']);
    expect(container.querySelector('select[title="SPA"]')).toBeNull();
    expect(container.textContent).toContain('2 SPA');

    fireEvent.click(dugme(container, /^Belirsiz/));
    expect(satirlar(container).length).toBe(1);
    expect(satirlar(container)[0].textContent).toContain('ekim-ui');
  });

  it('başka ortamın namespace seçimi ortam değişince düşer (liste sessizce boşalmaz); seçim hatırlanır; "süzgeçleri temizle" ortamı da sıfırlar', async () => {
    sahte.govde = cokOrtam;
    const { container, unmount } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(5));
    const ns = container.querySelector('select[title="Namespace"]') as HTMLSelectElement;
    fireEvent.change(ns, { target: { value: 'kart-test' } });
    expect(satirlar(container).length).toBe(1);
    fireEvent.click(dugme(container, /^QA/));
    expect((container.querySelector('select[title="Namespace"]') as HTMLSelectElement).value).toBe(
      'tumu'
    );
    expect(satirlar(container).length).toBe(1);
    expect(satirlar(container)[0].textContent).toContain('kart-qa');
    expect(localStorage.getItem('nginx-hub:spa-kesfi:ortam')).toBe('qa');
    unmount();

    const ikinci = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(ikinci.container).length).toBe(1));
    expect(dugme(ikinci.container, /^QA/).getAttribute('aria-checked')).toBe('true');
    const temizle = [...ikinci.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'süzgeçleri temizle'
    ) as HTMLButtonElement;
    fireEvent.click(temizle);
    expect(satirlar(ikinci.container).length).toBe(5);
    expect(localStorage.getItem('nginx-hub:spa-kesfi:ortam')).toBe('tumu');
  });

  it('CSV yalnız seçili ortamın satırlarını yazar ve dosya adı ortamı taşır', async () => {
    sahte.govde = cokOrtam;
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(5));
    fireEvent.click(dugme(container, /^Test/));
    const csvDugme = [...container.querySelectorAll('button')].find((b) =>
      /CSV \(/.test(b.textContent || '')
    ) as HTMLButtonElement;
    vi.mocked(downloadCsv).mockClear();
    fireEvent.click(csvDugme);
    const [ad, , satir] = vi.mocked(downloadCsv).mock.calls[0] as [string, string[], unknown[][]];
    expect(ad).toBe('spa_uygulamalari_test');
    expect(satir.map((r) => r[1])).toEqual(['kart-test']);
  });
});

// SERVIS SUZGECI (kullanici, 2026-11-12: "Uygulamalar listesine servis filtresini de ekle").
describe('NginxSpaDiscovery — servis süzgeci (2026-11-12)', () => {
  it('RP servisine göre süzer; "servisi yok ya da bilinmiyor" kovası; temizle sıfırlar', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBeGreaterThan(2));
    const toplam = satirlar(container).length;
    const sel = container.querySelector('select[title^="Servis"]') as HTMLSelectElement;
    const secenekler = [...sel.options].map((o) => o.textContent);
    expect(secenekler[0]).toBe('tüm servisler');
    expect(secenekler).toContain('KART (1)');
    expect(secenekler[secenekler.length - 1]).toBe(`servisi yok ya da bilinmiyor (${toplam - 1})`);
    fireEvent.change(sel, { target: { value: 'KART' } });
    expect(
      satirlar(container).map((tr) => hucre(tr, 'uygulama').textContent?.includes('kart-ui'))
    ).toEqual([true]);
    fireEvent.change(sel, { target: { value: 'yok' } });
    expect(satirlar(container).length).toBe(toplam - 1);
    expect(
      satirlar(container).some((tr) => hucre(tr, 'uygulama').textContent?.includes('kart-ui'))
    ).toBe(false);
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'süzgeçleri temizle'
      ) as HTMLButtonElement
    );
    expect(satirlar(container).length).toBe(toplam);
  });
});

// GLOMO KAPSAMI KALKTI (kullanici karari 2026-12-02): servis suzgeci veriden; "Glomo disi" ve NON-GLOMO servis
// degildir. Eski tarayici tercihi (glomo-kapsam) listeyi artik daraltmaz.
describe('NginxSpaDiscovery — servis süzgeci veriden, Glomo kapsamı yok (2026-12-02)', () => {
  it('servis seçenekleri yalnız verideki (normalize) servisler; Glomo kapsam seçicisi yok, eski tercihi listeyi daraltmaz', async () => {
    localStorage.setItem('nginx-hub:spa-kesfi:glomo-kapsam', 'glomo');
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'glo-ui', rp: 'tanimli', rpServis: ['GLOMO'] }),
        elle({ application: 'dig-ui', rp: 'tanimli', rpServis: ['ORNEKDIGITAL'] }),
        elle({ application: 'iki-ui', rp: 'tanimli', rpServis: ['GLOMO', 'ORNEKDIGITAL'] }),
        elle({ application: 'adsiz-ui', rp: 'tanimli' }),
        elle({ application: 'intra-ui', rp: 'uygulanamaz' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(5));
    expect(container.querySelector('[data-testid="glomo-kapsam"]')).toBeNull();
    expect(container.textContent).not.toContain('Glomo dışı');
    const sel = container.querySelector('select[title^="Servis"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual([
      'tüm servisler',
      'GLOMO (2)',
      'ORNEKDIGITAL (2)',
      'servisi yok ya da bilinmiyor (2)'
    ]);
    fireEvent.change(sel, { target: { value: 'ORNEKDIGITAL' } });
    expect(satirlar(container).map((tr) => tr.querySelector('button')?.textContent)).toEqual([
      'dig-ui',
      'iki-ui'
    ]);
  });
});

// ── PAKET VE OPENSHIFT (2026-12-02, ADIM C) ─────────────────────────────────────────────────
// Kullanıcı: uygulama başına tek gösterge — paket tüm Nginx sunucularında eşit mi ("Tüm sunucularda eşit (sürüm)" /
// "N sunucuda farklı") ve yanında OpenShift sürümü; Nginx sürümü OpenShift'ten farklıysa işaret. Ölçülemedi ve
// kapsam dışı ASLA "eşit" yazmaz; ikisi birbirinden de ayrılır.
type SurumFilo = NonNullable<NonNullable<SpaOzetSatir['surum']>['filolar']['glomo']>;
const FILO = (o: Partial<SurumFilo> = {}): SurumFilo => ({
  durum: 'ayni',
  fark: [],
  olculen: 3,
  toplam: 3,
  cogunluk: '1.2.3',
  eksikTaze: 0,
  eksikBayat: 0,
  varyantlar: [{ version: '1.2.3', sayi: 3 }],
  ...o
});
const OCP = (o: Partial<NonNullable<SpaOzetSatir['ocpSurum']>> = {}) => ({
  durum: 'esit' as const,
  sebep: null,
  ocpEtiket: '1.2.3',
  ocpEtiketleri: ['1.2.3'],
  eksikCluster: 0,
  kismi: false,
  bayat: false,
  nginx: [{ version: '1.2.3', sayi: 3, karsilastirma: 'esit' as const }],
  clusterlar: [],
  ...o
});
const OZ_SATIR = (
  uygulama: string,
  o: Partial<Pick<SpaOzetSatir, 'namespace' | 'ortam' | 'surum' | 'ocpSurum'>> = {}
) => ({
  namespace: 'odeme-prod',
  uygulama,
  ortam: 'prod',
  surum: { durum: 'ayni', fark: [], filolar: { glomo: FILO() } },
  ocpSurum: OCP(),
  ...o
});
const PAKET_FIXTURE = () => ({
  apps: [
    elle({ application: 'esit-ui' }),
    elle({ application: 'farkli-ui' }),
    elle({ application: 'eksik-ui' }),
    elle({ application: 'olc-ui' }),
    elle({ application: 'yok-ui' }),
    elle({ application: 'ozetsiz-ui' }),
    elle({ application: 'test-ui', namespace: 'odeme-test', env: 'test' })
  ],
  satirlar: [
    OZ_SATIR('esit-ui'),
    OZ_SATIR('farkli-ui', {
      surum: {
        durum: 'surum-farkli',
        fark: ['version'],
        filolar: {
          glomo: FILO({
            durum: 'surum-farkli',
            fark: ['version'],
            olculen: 4,
            toplam: 4,
            cogunluk: '1.2.4',
            varyantlar: [
              { version: '1.2.4', sayi: 3 },
              { version: '1.2.3', sayi: 1 }
            ]
          }),
          intranet: FILO({
            durum: 'surum-farkli',
            fark: ['version'],
            cogunluk: '1.2.4',
            varyantlar: [
              { version: '1.2.4', sayi: 1 },
              { version: '1.2.2', sayi: 1 }
            ]
          })
        }
      },
      ocpSurum: OCP({ durum: 'nginx-geride', ocpEtiket: '1.2.5', ocpEtiketleri: ['1.2.5'] })
    }),
    OZ_SATIR('eksik-ui', {
      surum: { durum: 'ayni', fark: [], filolar: { glomo: FILO({ eksikTaze: 1 }) } }
    }),
    OZ_SATIR('olc-ui', {
      surum: {
        durum: 'olculemedi',
        fark: [],
        filolar: { glomo: FILO({ durum: 'olculemedi', olculen: 2 }) }
      },
      ocpSurum: OCP({
        durum: 'olculemedi',
        ocpEtiket: null,
        ocpEtiketleri: [],
        sebep: 'ocp-bayat'
      })
    }),
    OZ_SATIR('yok-ui', {
      surum: { durum: 'uygulanamaz', fark: [], filolar: {} },
      ocpSurum: OCP({ durum: 'uygulanamaz', nginx: [] })
    }),
    OZ_SATIR('test-ui', { namespace: 'odeme-test', ortam: 'test', surum: null, ocpSurum: null })
  ]
});

describe('NginxSpaDiscovery — Paket ve OpenShift sütunları (2026-12-02)', () => {
  const durum = (c: HTMLElement, app: string, k: 'paket' | 'ocp') =>
    hucre(satirOf(c, app), k).querySelector(`[data-testid="${k}"]`) as HTMLElement;

  it("eşit / farklı / eksik / ölçülemedi / yeni Nginx'te yok / özette yok / kapsam dışı ayrı yazılır; OpenShift farkı işaretli", async () => {
    const f = PAKET_FIXTURE();
    sahte.govde = () => govdeElle(f.apps);
    sahte.ozet = () => ({ ok: true, satirlar: f.satirlar, veriSagligi: {} });
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(f.apps.length));
    await waitFor(() => expect(durum(container, 'esit-ui', 'paket').textContent).not.toBe('…'));
    const tablo = [
      ['esit-ui', 'Tüm sunucularda eşit(1.2.3)', 'esit'],
      // Glomo 1 + Intranet 1 sunucu çoğunluktan farklı; sürüm farkı kırmızı.
      ['farkli-ui', '2 sunucuda farklı', 'farkli'],
      ['eksik-ui', '1 sunucuda eksik(1.2.3)', 'eksik'],
      ['olc-ui', 'ölçülemedi', 'olculemedi'],
      ['yok-ui', "yeni Nginx'te yok", 'yeni-nginxte-yok'],
      ['ozetsiz-ui', 'ölçülemedi', 'olculemedi'],
      ['test-ui', 'kapsam dışı', 'kapsam-disi']
    ] as const;
    for (const [app, metin, kod] of tablo) {
      const d = durum(container, app, 'paket');
      expect(d.textContent, app).toBe(metin);
      expect(d.dataset.durum, app).toBe(kod);
    }
    // Renk dışı işaret: ölçülemedi KESİK çerçeve; kapsam dışı rozet DEĞİL (düz soluk metin); eşit rozet değil.
    expect(durum(container, 'olc-ui', 'paket').querySelector('.pf-label.ng-olcum')).not.toBeNull();
    expect(durum(container, 'ozetsiz-ui', 'paket').querySelector('.ng-olcum')).not.toBeNull();
    expect(durum(container, 'test-ui', 'paket').querySelector('.pf-label')).toBeNull();
    expect(durum(container, 'esit-ui', 'paket').querySelector('.pf-label')).toBeNull();
    expect(
      durum(container, 'farkli-ui', 'paket').querySelector('.pf-label--red')?.textContent
    ).toBe('2 sunucuda farklı');
    // Hiçbir ölçülemeyen / kapsam dışı satır "eşit" yazmaz.
    for (const app of ['olc-ui', 'ozetsiz-ui', 'test-ui', 'yok-ui']) {
      expect(hucre(satirOf(container, app), 'paket').textContent, app).not.toContain('eşit');
    }
    // İpucu filo başına varyantları yazar.
    expect(ipucu(hucre(satirOf(container, 'farkli-ui'), 'paket'))).toContain(
      'Glomo: 4/4 sunucu ölçüldü · 1.2.4 (3), 1.2.3 (1)'
    );
    // OpenShift: sürüm + Nginx'ten farkı ikinci satırda işaret; ölçülemedi kesik; kapsam dışı düz.
    expect(durum(container, 'esit-ui', 'ocp').textContent).toBe('1.2.3');
    expect(
      hucre(satirOf(container, 'esit-ui'), 'ocp').querySelector('[data-testid="ocp-isaret"]')
    ).toBeNull();
    expect(durum(container, 'farkli-ui', 'ocp').textContent).toBe('1.2.5');
    expect(
      hucre(satirOf(container, 'farkli-ui'), 'ocp').querySelector('[data-testid="ocp-isaret"]')
        ?.textContent
    ).toBe('Nginx geride');
    expect(durum(container, 'olc-ui', 'ocp').querySelector('.ng-olcum')?.textContent).toBe(
      'ölçülemedi'
    );
    expect(ipucu(hucre(satirOf(container, 'olc-ui'), 'ocp'))).toContain('OCP okuması bayat');
    expect(durum(container, 'test-ui', 'ocp').textContent).toBe('kapsam dışı');
    expect(sahte.ozetCagri.length).toBe(1);
  });

  it('özet okunamazsa liste yine çizilir; iki sütun "ölçülemedi" + bant; hiçbir hücre "eşit" yazmaz; Yenile özeti de tazeler', async () => {
    const f = PAKET_FIXTURE();
    sahte.govde = () => govdeElle(f.apps);
    sahte.ozet = () => ({ ok: false, message: 'özet hesaplanamadı: zaman aşımı' });
    const { container, getAllByText } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(f.apps.length));
    await waitFor(() =>
      expect(container.querySelector('[data-testid="paket-okunamadi"]')?.textContent).toContain(
        'zaman aşımı'
      )
    );
    for (const app of ['esit-ui', 'farkli-ui', 'test-ui']) {
      expect(durum(container, app, 'paket').textContent, app).toBe('ölçülemedi');
      expect(durum(container, app, 'ocp').textContent, app).toBe('ölçülemedi');
    }
    expect(container.querySelector('tbody')?.textContent).not.toContain('eşit');
    sahte.ozet = () => ({ ok: true, satirlar: f.satirlar, veriSagligi: {} });
    fireEvent.click(getAllByText('Yenile')[0]);
    await waitFor(() => expect(sahte.ozetCagri.at(-1)).toContain('fresh=1'));
    await waitFor(() =>
      expect(durum(container, 'esit-ui', 'paket').textContent).toBe('Tüm sunucularda eşit(1.2.3)')
    );
    expect(container.querySelector('[data-testid="paket-okunamadi"]')).toBeNull();
  });

  it('CSV paket kodunu, paket sürümünü, OpenShift sürümünü ve karşılaştırmasını yazar; ölçülemeyen boş değil kod', async () => {
    const f = PAKET_FIXTURE();
    sahte.govde = () => govdeElle(f.apps);
    sahte.ozet = () => ({ ok: true, satirlar: f.satirlar, veriSagligi: {} });
    vi.mocked(downloadCsv).mockClear();
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(f.apps.length));
    await waitFor(() => expect(durum(container, 'esit-ui', 'paket').textContent).not.toBe('…'));
    fireEvent.click(
      [...container.querySelectorAll('button')].find((b) =>
        /CSV \(/.test(b.textContent || '')
      ) as HTMLButtonElement
    );
    const [, baslik, satir] = vi.mocked(downloadCsv).mock.calls[0] as unknown as [
      string,
      string[],
      unknown[][]
    ];
    const k = [
      'uygulama',
      'ag_sinifi',
      'paket',
      'paket_surumu',
      'openshift_surumu',
      'openshift_nginx'
    ].map((x) => {
      const n = baslik.indexOf(x);
      expect(n, x).toBeGreaterThanOrEqual(0);
      return n;
    });
    const csv = Object.fromEntries(satir.map((r) => [r[k[0]], k.slice(1).map((i) => r[i])]));
    expect(csv['esit-ui']).toEqual(['olculemedi', 'esit', '1.2.3', '1.2.3', 'esit']);
    expect(csv['farkli-ui']).toEqual(['olculemedi', 'farkli', '', '1.2.5', 'nginx-geride']);
    expect(csv['olc-ui']).toEqual(['olculemedi', 'olculemedi', '', 'olculemedi', 'olculemedi']);
    expect(csv['test-ui']).toEqual(['olculemedi', 'kapsam-disi', '', 'kapsam-disi', 'kapsam-disi']);
  });

  it('farklı sunucu sayısı filo başına çoğunluktan sapanlar; filolar arası fark ayrı (0 sunucu)', () => {
    const s = (filolar: Record<string, SurumFilo>) =>
      ({ durum: 'surum-farkli', fark: [], filolar }) as NonNullable<SpaOzetSatir['surum']>;
    expect(
      farkliSunucuSayisi(
        s({
          glomo: FILO({
            varyantlar: [
              { version: 'a', sayi: 5 },
              { version: 'b', sayi: 2 },
              { version: 'c', sayi: 1 }
            ]
          }),
          nonglomo: FILO({ varyantlar: [{ version: 'a', sayi: 4 }] })
        })
      )
    ).toBe(3);
    // Her filo kendi içinde aynı (yalnız filolar arası): sayı 0 — ekran "filolar arasında farklı" yazar.
    expect(
      farkliSunucuSayisi(
        s({
          glomo: FILO({ varyantlar: [{ version: 'a', sayi: 2 }] }),
          intranet: FILO({ varyantlar: [{ version: 'b', sayi: 2 }] })
        })
      )
    ).toBe(0);
  });
});

// ── DOĞRULAMA BULGULARI (2026-12-02, ADIM C incelemesi) ─────────────────────────────────────
describe('NginxSpaDiscovery — Uygulamalar doğrulama bulguları (2026-12-02)', () => {
  const ortamDugmesi = (c: HTMLElement, ad: RegExp) => {
    const b = [...c.querySelectorAll('[data-testid="ortam-secimi"] button')].find((x) =>
      ad.test(x.textContent || '')
    );
    if (!b) {
      throw new Error('ortam düğmesi yok: ' + ad);
    }
    return b as HTMLButtonElement;
  };

  it('"+N SPA olup olmadığı ölçülemedi" seçili ortamı sayar: başka ortamın satırını vaat etmez', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'prod-spa-ui' }),
        elle({
          application: 'test-bil-ui',
          namespace: 'odeme-test',
          env: 'test',
          spa: 'bilinmiyor',
          rp: 'uygulanamaz'
        })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    const dugme = () => container.querySelector('[data-testid="spa-olculemedi"]');
    // Tüm ortamlar: Test'teki ölçülemeyen satır sayılır.
    expect(dugme()?.textContent).toContain('+1 uygulamanın SPA olup olmadığı ölçülemedi');
    fireEvent.click(ortamDugmesi(container, /^Prod/));
    await waitFor(() => expect(satirlar(container).length).toBe(1));
    // Prod'da ölçülemeyen yok: düğme yok (tıklayınca boş liste vaat etmez).
    expect(dugme()).toBeNull();
  });

  it('tarama var ama SPA yok (SPA değil + ölçülemedi): boş sonuç "Keşif verisi yok" DEMEZ, iki sayıyı yazar', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'api-ui', spa: 'hayir', rp: 'uygulanamaz' }),
        elle({ application: 'bil-ui', spa: 'bilinmiyor', rp: 'uygulanamaz' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="bos-sonuc"]')?.textContent).toContain(
        'SPA bulunamadı'
      )
    );
    const bos = container.querySelector('[data-testid="bos-sonuc"]') as HTMLElement;
    expect(bos.textContent).not.toContain('Keşif verisi yok');
    expect(bos.textContent).toBe(
      'SPA bulunamadı: 1 uygulama SPA değil, 1 uygulamanın SPA olup olmadığı ölçülemedi.'
    );
  });

  it('tarama hiç satır getirmediyse "Keşif verisi yok." yazar', async () => {
    sahte.govde = () => govdeElle([]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="bos-sonuc"]')?.textContent).toBe(
        'Keşif verisi yok.'
      )
    );
  });

  it('eşlenik eksik: Tanım hücresinde "N sunucuda yok" rozeti, ipucunda sunucu; eşlenik tam satırda rozet yok', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'es-eksik-ui',
          rp: 'tanimli',
          rpHost: '1/2',
          rpEslenik: 'eksik',
          rpEslenikEksik: ['ORNGXAP34']
        }),
        elle({ application: 'es-tam-ui', rp: 'tanimli', rpHost: '2/2', rpEslenik: 'tam' }),
        elle({ application: 'es-yok-ui', rp: 'tanimli', rpHost: '2/2' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(3));
    const rozet = (app: string) =>
      hucre(satirOf(container, app), 'rp').querySelector('[data-testid="rp-eslenik"]');
    expect(rozet('es-eksik-ui')?.textContent).toBe('1 sunucuda yok');
    expect(ipucu(hucre(satirOf(container, 'es-eksik-ui'), 'rp'))).toContain(
      'Eşlenik: aynı servisin şu RP sunucularında tanım yok: ORNGXAP34'
    );
    expect(rozet('es-tam-ui')).toBeNull();
    expect(rozet('es-yok-ui')).toBeNull();
  });

  it('networkDomain okunamadıysa bant görünür (geçişte route yedeği / kalıcıda ölçülemedi); okunduysa bant yok', async () => {
    const govde = (okunamadi: string | null, kip: 'gecis' | 'kalici') => () =>
      ({
        ...govdeElle([elle({ application: 'nd-ui' })]),
        agSinifiKaynak: { okunamadi, kip }
      }) as unknown as NgSpaDiscovery;
    const bant = (c: HTMLElement) => c.querySelector('[data-testid="ag-sinifi-okunamadi"]');

    sahte.govde = govde('tablo yok', 'gecis');
    const r1 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r1.container).length).toBe(1));
    expect(bant(r1.container)?.textContent).toBe(
      "networkDomain okunamadı (tablo yok) — Ağ sınıfı route TLS tipinden (yedek); route'u olmayanlar ölçülemedi (Diğer)."
    );
    r1.unmount();

    sahte.govde = govde('zaman aşımı', 'kalici');
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container).length).toBe(1));
    expect(bant(r2.container)?.textContent).toBe(
      'networkDomain okunamadı (zaman aşımı) — Ağ sınıfı ölçülemedi (Diğer); internet ya da intranet sayılmadı.'
    );
    r2.unmount();

    sahte.govde = govde(null, 'kalici');
    const r3 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r3.container).length).toBe(1));
    expect(bant(r3.container)).toBeNull();
  });

  it('OpenShift: etiket var ama karşılaştırılamadı -> kesik "karşılaştırılamadı"; clusterlar farklı -> "clusterlar farklı", Nginx suçlanmaz', async () => {
    const apps = [
      elle({ application: 'karsi-ui' }),
      elle({ application: 'cl-farkli-ui' }),
      elle({ application: 'cl-yok-ui' })
    ];
    const cl = (cluster: string, etiket: string) => ({
      cluster,
      etiket,
      imaj: null,
      durum: 'ok',
      alinma: null,
      bayat: false
    });
    const iki = {
      ocpEtiket: null,
      ocpEtiketleri: ['1.2.3', '1.2.4'],
      clusterlar: [cl('orocpprod1', '1.2.3'), cl('orocpprod2', '1.2.4')]
    } as unknown as Partial<NonNullable<SpaOzetSatir['ocpSurum']>>;
    sahte.govde = () => govdeElle(apps);
    sahte.ozet = () => ({
      ok: true,
      satirlar: [
        OZ_SATIR('karsi-ui', {
          ocpSurum: OCP({
            durum: 'olculemedi',
            ocpEtiket: '1.2.3-1',
            ocpEtiketleri: ['1.2.3-1'],
            sebep: 'ocp-bayat'
          })
        }),
        OZ_SATIR('cl-farkli-ui', {
          ocpSurum: OCP({ durum: 'farkli', sebep: 'ocp-cluster-farkli', ...iki })
        }),
        OZ_SATIR('cl-yok-ui', {
          surum: { durum: 'uygulanamaz', fark: [], filolar: {} },
          ocpSurum: OCP({ durum: 'uygulanamaz', nginx: [], ...iki })
        })
      ],
      veriSagligi: {}
    });
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBe(3));
    const ocp = (app: string) =>
      hucre(satirOf(container, app), 'ocp').querySelector('[data-testid="ocp"]') as HTMLElement;
    const isaret = (app: string) =>
      hucre(satirOf(container, app), 'ocp').querySelector('[data-testid="ocp-isaret"]');
    await waitFor(() => expect(ocp('karsi-ui').textContent).toBe('1.2.3-1'));
    expect(isaret('karsi-ui')?.textContent).toBe('karşılaştırılamadı');
    expect(isaret('karsi-ui')?.classList.contains('ng-olcum')).toBe(true);
    for (const app of ['cl-farkli-ui', 'cl-yok-ui']) {
      expect(ocp(app).textContent, app).toBe('clusterlar farklı');
      expect(ocp(app).querySelector('.pf-label'), app).not.toBeNull();
      expect(isaret(app), app).toBeNull();
      expect(hucre(satirOf(container, app), 'ocp').textContent, app).not.toContain("Nginx'ten");
      expect(ipucu(hucre(satirOf(container, app), 'ocp')), app).toContain(
        'OpenShift: orocpprod1 1.2.3, orocpprod2 1.2.4'
      );
    }
  });
});
