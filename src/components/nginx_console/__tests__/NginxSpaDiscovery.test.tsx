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
//   7. (2026-12-04, yeniden yapım 3. aşama; kullanıcı kararları P4, I34, I53, Q3, Q4, I13, I24) Sütunlar Namespace |
//      Uygulama | Ortam | Ağ | İstek (7g) | Route | Nginx | Sürüm | Ekip | Sorun; reverse proxy (tanım + istek), Dynatrace
//      isteği, route envanteri, adresler ve cluster'lar SATIR AÇILIMINDA (hücreleri eskisiyle aynı; testler satırı
//      açıp `data-alan` ile okur). Süzgeçler arama / ortam / ağ / servis / sorun / atıl; Bulgular kalktı.
//   8. (2026-12-08, kullanıcı: "karmaşıklığa artık bir son verelim") Sütunlar Namespace | Uygulama | Ortam | Ağ (yalnız
//      Intranet / Internet) | İstek (7g) (yalnız OpenShift route metriği) | Sürüm (bayat Nginx sürümü "(bayat)") | Ekip |
//      RVP Durumu (servis başına ad + istek) | Eşitle (Admin düğmesi; ölçülemeyen "fark yok" demez). Route / Nginx /
//      Sorun sütunları kalktı: değerleri CSV'de ve satır açılımında.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, waitFor, act } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { useLocation } from 'react-router-dom';
import { createRequire } from 'node:module';
import type { ContextType } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import NginxSpaDiscovery from '@/components/nginx_console/NginxSpaDiscovery';
import {
  spaUygulamaDoldur,
  type NgSpaApp,
  type NcServisSatiri,
  type NgSpaDiscovery,
  type SpaOzetSatir
} from '@/api/nginxConsoleApi';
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
  /** SPA özeti ucu (İstek, Nginx, Sürüm, Ekip, Sorun sütunları); çağrılar ayrı sayılır. */
  ozet: () => unknown;
  ozetCagri: string[];
  /** Nginx servis envanteri ucu (Nginx sütunu: servis başına eşitlik); çağrılar ayrı sayılır. */
  servis: () => unknown;
  servisCagri: string[];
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
    ozetCagri: [],
    servis: () => ({ ok: true, filolar: [] }),
    servisCagri: []
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/spa-discovery/envanter/ozet')) {
        sahte.ozetCagri.push(u);
        return yanit(sahte.ozet());
      }
      if (u.includes('/spa-discovery/envanter/servis')) {
        sahte.servisCagri.push(u);
        return yanit(sahte.servis());
      }
      if (u.includes('/spa-discovery/paket')) {
        // Eşitle penceresinin paket ucu (bu dosyanın konusu değil: spa-paket-kurulum testleri).
        return yanit({ ok: false, message: 'paket ucu bu testte yok' });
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
  const s = satirlar(c).find((tr) =>
    tr.querySelector('td[data-kolon="uygulama"] button')?.textContent?.includes(app)
  );
  if (!s) {
    throw new Error('satır yok: ' + app);
  }
  return s;
};
/** Kolon kimlikleri (başlık ve satır aynı listeden çizilir; sıra "kolon düzeni" testinde). */
type Kolon =
  | 'namespace'
  | 'uygulama'
  | 'ortam'
  | 'ag'
  | 'istek'
  | 'trafikDurum'
  | 'trafikIstek'
  | 'trafikBaglanti'
  | 'surum'
  | 'ekip'
  | 'rvp'
  | 'cors'
  | 'noCache'
  | 'esitle';
const hucre = (tr: HTMLElement, kolon: Kolon) => {
  const td = tr.querySelector(`:scope > td[data-kolon="${kolon}"]`);
  if (!td) {
    throw new Error(`hücre yok: ${kolon}`);
  }
  return td as HTMLElement;
};
/** Satırı açar (açık değilse; tıklama açık satırı kapatırdı) ve satırı döner. */
const ac = (c: HTMLElement, app: string) => {
  const tr = satirOf(c, app);
  if (!tr.classList.contains('ng-secili')) {
    fireEvent.click(tr);
  }
  return satirOf(c, app);
};
/** Satır açılımındaki alan (2026-12-04: RP tanım / RP isteği / Dynatrace / route envanteri / non-PROD karşılığı). */
type Alan = 'rp' | 'rpIstek' | 'istek' | 'envanter' | 'np';
const alan = (c: HTMLElement, app: string, k: Alan) => {
  const tr = ac(c, app);
  const ayr = tr.nextElementSibling;
  if (!ayr?.classList.contains('ng-ayrinti')) {
    throw new Error('açılım yok: ' + app);
  }
  const el = ayr.querySelector(`[data-alan="${k}"]`);
  if (!el) {
    throw new Error(`açılımda alan yok: ${app}/${k}`);
  }
  return el as HTMLElement;
};
/** Hücrenin ipucu: td'nin ilk öğesi bütün hücrenin title'ını taşır. */
const ipucu = (td: HTMLElement) => td.firstElementChild?.getAttribute('title') || '';

/**
 * SPA özet satırı (sunucu spa-envanter-birlestir listeSatiri biçimi): varsayılan temiz PROD internet SPA, Nginx'te
 * kurulu, ekip bilinmiyor, sorunsuz. Kurgu kısmi: yalnız ekranın okuduğu alanlar.
 */
type OzSatir = Record<string, unknown>;
const OZ = (uygulama: string, o: OzSatir = {}, namespace = 'odeme-prod'): OzSatir => {
  const prod = namespace.endsWith('-prod');
  return {
    anahtar: `${namespace}|${uygulama}`.toLowerCase(),
    ortam: prod ? 'prod' : namespace.split('-').pop(),
    namespace,
    uygulama,
    nginxKaniti: 'guclu',
    zayifSebep: null,
    adKalibi: false,
    route: {
      sinif: 'internet',
      uzun: 1,
      passthrough: 1,
      reencrypt: 0,
      edge: 0,
      tlsYok: 0,
      bos: 0,
      kisaDns: 0,
      ozel: 0,
      hostOkunmadi: 0
    },
    routeDurumu: 'var',
    routesuz: null,
    nd: {
      deger: 'internet',
      ham: 'internet',
      durum: 'var',
      olculdu: true,
      bayat: false,
      sebep: null,
      okumaZamani: null,
      eksikCluster: 0
    },
    sinif: {
      sinif: 'internet',
      isSinifi: 'internet',
      sinifKaynak: 'nd+route',
      uyumsuzluk: null,
      uyarilar: [],
      kip: 'gecis'
    },
    agSinifi: { deger: 'internet', kaynak: 'nd', sebep: null },
    deploy: null,
    surum: null,
    yerlesim: null,
    npKurulum: null,
    config: null,
    esleniklik: null,
    s8: null,
    ocpSurum: null,
    trafik: {
      istek: 'olcum-yok',
      reqShown: null,
      pencereGun: null,
      scanDate: null,
      servis: null,
      olcum: null,
      rp: 'uygulanamaz',
      rpIstek: 'uygulanamaz',
      rpReq7: null,
      eskiRpTanimli: null,
      eskiRpProxy: null
    },
    ekip: { durum: 'bilinmiyor', gruplar: [], kaynaklar: [], namespaceSahibi: false, sebep: null },
    nginxKurulum: { durum: prod ? 'var' : 'yok', duzPaket: false },
    onem: { puan: 0, sorunlar: [] },
    ...o
  };
};
/** OpenShift route trafiği (trafik.ocp): tüm uzun route'lar, son 7 gün. */
const OCP_ISTEK = (o: OzSatir = {}) => ({
  durum: 'var',
  route: 1,
  var: 1,
  yok: 0,
  olculemedi: 0,
  sebepler: {},
  req7: 12,
  olculenGun: 7,
  baglanti: 0,
  altSinir: false,
  ...o
});
const ozetYaniti = (satirlar: OzSatir[]) => ({ ok: true, satirlar, veriSagligi: {} });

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
    await waitFor(() => expect(satirlar(container)).toHaveLength(spaSayisi));
    expect(hatalar.filter((h) => !h.includes('act('))).toEqual([]);
    // SPA OLMAYAN satır listelenmez ama sessizce de düşmez: sayısı sayfa üstündeki veri tazeliği uyarılarında
    // (2026-12-04, P1; aynı sunucu hesabıyla spa-veri-tazeligi.test.tsx VT2). Bölüm içi veri notları katlanırı yok.
    expect(() => satirOf(container, 'api-svc')).toThrow();
    expect(container.querySelector('[data-testid="veri-notlari"]')).toBeNull();
    expect(container.textContent).not.toContain('Kolonlar ne anlatıyor?');
    // Tanımsız SPA'nın reverse proxy hücresi (satır açılımında) kendi etiketiyle.
    expect(alan(container, 'bos-ui', 'rp').textContent).toBe('tanımsız');
    // SPA olup olmadığı ÖLÇÜLEMEYEN ayrı sayı + bağlantı; tıklayınca listelenir, RP hücresi "uygulanamaz"
    // (—), "ölçülemedi" DEĞİL.
    const olc = container.querySelector('[data-testid="spa-olculemedi"]') as HTMLButtonElement;
    expect(olc.textContent).toContain('+1 uygulamanın SPA olup olmadığı ölçülemedi');
    fireEvent.click(olc);
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    expect(alan(container, 'esles-yok', 'rp').textContent).toBe('—');
    expect(alan(container, 'esles-yok', 'rpIstek').textContent).toBe('—');
    expect(olc.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(olc);
    await waitFor(() => expect(satirlar(container)).toHaveLength(spaSayisi));
  });

  it('gidiş-dönüş: doldurulan satır sunucunun TAM satırına eşit (ekranın kullandığı her alan)', () => {
    const tam = sunucuSonucu('H1') as unknown as { apps: NgSpaApp[] };
    const govde = spaYanitGovdesi(tam) as { apps: Partial<NgSpaApp>[] };
    expect(govde.apps).toHaveLength(tam.apps.length);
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
    await waitFor(() => expect(sahte.rp).toHaveLength(1));
    fireEvent.click(getAllByText('Yenile')[0]);
    await waitFor(() => expect(sahte.ana.at(-1)).toContain('fresh=1'));
    await waitFor(() => expect(sahte.rp).toHaveLength(2));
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
    await waitFor(() => expect(sahte.rp).toHaveLength(2));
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(5));
    expect(alan(container, 'pay-ui', 'rpIstek').textContent).toBe('ayrılamaz');
    expect(ipucu(alan(container, 'pay-ui', 'rp'))).toContain('ayrılamaz');
    expect(alan(container, 'kis-ui', 'rpIstek').textContent).toContain('sunucu taranmadı');
    const kisIpucu = ipucu(alan(container, 'kis-ui', 'rpIstek'));
    expect(kisIpucu).toContain('taranmayan: ORRVPAP03, ORRVPAP04');
    expect(kisIpucu).not.toContain('pencere 7 günden kısa');
    for (const [app, parca] of [
      ['hed-ui', 'arka ucu bulunamayan'],
      ['bel-ui', 'birden çok namespace'],
      ['tar-ui', 'farklı günden']
    ] as const) {
      expect(ipucu(alan(container, app, 'rp')), app).toContain(parca);
    }
    // Ayrıntı satırı: eşleşme adı 'undefined' basmaz.
    ac(container, 'pay-ui');
    await waitFor(() => expect(sahte.rp.at(-1)).toContain('app=pay-ui'));
    await waitFor(() => expect(container.textContent).toContain('internet RP tanımı yok'));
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
    // Özet satırları: Sürüm hücresi satır başına sayı biçimler (Nginx sunucu sayısı ipucunda).
    sahte.ozet = () =>
      ozetYaniti(
        Array.from({ length: N }, (_, i) =>
          OZ(`app-${i}`, {
            ocpSurum: OCP(),
            trafik: { ...(OZ('x').trafik as OzSatir), ocp: OCP_ISTEK({ req7: 1000 + i }) }
          })
        )
      );
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(N));
    // Özet de gelmiş olsun: geç gelen özet ölçümü bozmasın.
    await waitFor(() =>
      expect(container.querySelectorAll('[data-testid="surum-hukum"]')).toHaveLength(N)
    );
    // Sayı biçimleme satır başına en az bir kez çağrılır (Sürüm hücresinin ipucu); memo'suz bir tıklama bunu N
    // satırın HEPSİ için yeniden yapar.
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

  it('yalnız başka ortamın RP\'sinde tanımlı: açılımda "tanımsız" + ortam dışı uyarısı; panel başka ortamın tanımını listeler', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    const disi = alan(container, 'disi-ui', 'rp');
    expect(disi.textContent).toContain('tanımsız');
    expect(disi.textContent).toContain("PROD RP'sinde tanımlı");
    expect(ipucu(disi)).toContain('TEST için sayılmaz');
    // CSV kendi ortamının kararını HAM kodla yazar (RP süzgeci 2026-12-04'te kalktı; kod elektronik tabloda süzülür).
    vi.mocked(downloadCsv).mockClear();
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
    const csvRp = satir.find((r) => r[baslik.indexOf('uygulama')] === 'disi-ui');
    expect(csvRp?.[baslik.indexOf('reverse_proxy')]).toBe('tanimsiz');
    expect(String(csvRp?.[baslik.indexOf('rp_sorun')])).toContain('ORTAM_DISI(PROD)');
    // Panel: başka ortamın tanımı listelenir ve kendi ortamına sayılmadığı yazar.
    await waitFor(() =>
      expect(container.querySelector('[data-testid="rp-ayrinti-yalniz-disi"]')).not.toBeNull()
    );
    expect(container.textContent).toContain('ortam dışı');
  });

  it('yeni PROD dizin tanımı: istek sayısı açılımda, kova "atanamayan istek", HLOADERR sebebi panelde', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    expect(alan(container, 'yp-var', 'rpIstek').textContent).toContain('50');
    const kova = alan(container, 'yp-kova', 'rpIstek');
    expect(kova.textContent).toContain('atanamayan istek');
    expect(ipucu(kova)).toContain('varsayılan sunucuya');
    const err = alan(container, 'yp-err', 'rpIstek');
    expect(err.textContent).toContain('ölçülemedi');
    expect(err.textContent).not.toContain('istek yok');
    await waitFor(() => expect(container.textContent).toContain('access_log off'));
    expect(container.textContent).toContain('log / betik hatası');
    ac(container, 'yp-var');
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    // (a) kendi 0 (tam pencere) + PROD RP 900 → "istek yok"; 900 yalnız bilgi.
    const yok = alan(container, 'k3-yok', 'rpIstek');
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
    const v = alan(container, 'k3-var', 'rpIstek');
    expect(v.textContent?.startsWith('50')).toBe(true);
    expect(v.textContent).not.toContain('950');
    expect(v.textContent).toContain('ortam dışı PROD: 900');
    expect(ipucuOf(v)).toContain("son 7 gün (TEST RP'leri): 50");
    // (b) kendi tanımı ölçülemedi: 900 kararı kurtarmaz.
    const olc = alan(container, 'k3-olc', 'rpIstek');
    expect(olc.textContent).toContain('ölçülemedi (0/1)');
    expect(olc.textContent).not.toContain('istek var');
    expect(olc.textContent).toContain('ortam dışı PROD: 900');
    // (c) kendi ortamında tanım yok: RP "tanımsız", RP isteği "—"; gerekçe ve 900 ipucunda.
    expect(alan(container, 'k3-disi', 'rp').textContent).toContain('tanımsız');
    const disi = alan(container, 'k3-disi', 'rpIstek');
    expect(disi.textContent).toBe('—');
    expect(ipucuOf(disi)).toContain(
      "Kendi ortamının (TEST) RP'sinde tanım yok — RP isteği sorulmaz"
    );
    expect(ipucuOf(disi)).toContain('PROD RP tanımında son 7 günde 900 istek görüldü');
    expect(container.textContent).not.toContain('undefined');
  });

  it('CSV aynı K3 kodlarını taşır; kendi sayısını ve başka ortamın isteğini AYRI kolonda yazar (RP isteği süzgeci 2026-12-04 kalktı)', async () => {
    vi.mocked(downloadCsv).mockClear();
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    // RP / RP isteği süzgeçleri kalktı (kullanıcı kararı P4: arama, ortam, ağ, servis, sorun, atıl).
    expect(container.querySelector('select[title="RP isteği (access log)"]')).toBeNull();
    expect(container.querySelector('select[title="Reverse proxy\'de tanımlı mı"]')).toBeNull();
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    const h = alan(container, 'olc-ui', 'rpIstek');
    expect(h.textContent).toBe('—');
    expect(ipucuOf(h)).toContain("Kendi ortamının (TEST) RP'sinde tanım bulunamadı");
    expect(ipucuOf(h)).not.toContain('tanım yok —');
    expect(ipucuOf(h)).toContain('900 istek');
  });
});

// ── KOLON DÜZENİ VE GÖRÜNÜM (2026-10-03; 2026-12-04 I34) ─────────────────────────────────
// Kullanıcı: "kolonlar çok geniş görünüyor, okumakta çok zorlanıyorum". Tarayıcıda ölçüldü:
// tablo 1679 px (alan 1540), ortalama satır 204 px; Adresler 71 px'e sıkışıp adresi harf harf
// kırıyordu. Yeni düzenin DAVRANIŞ güvenceleri (görsel ölçüler jsdom'da yok; önizleme
// düzeneğinde ölçülür).
// 2026-12-04 (P4 / I34): Namespace | Uygulama | Ortam | Ağ | İstek (7g) | Route | Nginx | Sürüm | Ekip | Sorun; tek
// satırlı başlık (Reverse proxy grubu RP kolonlarıyla açılıma taşındı).
// 2026-12-08 (kullanıcı: "karmaşıklığa artık bir son verelim"): Namespace | Uygulama | Ortam | Ağ | İstek (7g) |
// Sürüm | Ekip | RVP Durumu | Eşitle. Route, Nginx ve Sorun kolonları kalktı.
const DUZEN: [Kolon, string][] = [
  ['namespace', 'Namespace'],
  ['uygulama', 'Uygulama'],
  ['ortam', 'Ortam'],
  ['ag', 'Ağ'],
  ['istek', 'İstek (7g)'],
  // 2026-12-08: route envanteri trafiği (route_inventory traffic_status / req / conn).
  ['trafikDurum', 'Trafik Durumu'],
  ['trafikIstek', 'Trafik İstek'],
  ['trafikBaglanti', 'Trafik Bağlantı'],
  ['surum', 'Sürüm'],
  ['ekip', 'Ekip'],
  ['rvp', 'RVP Durumu'],
  // 2026-12-08: CORS map'i ve NO_CACHE_JS_FILES (Nginx filoları sekmeleriyle aynı ölçüm).
  ['cors', 'CORS'],
  ['noCache', 'NO_CACHE'],
  ['esitle', 'Eşitle']
];
const GORUNUM_ANAHTARI = 'nginx-hub:spa-kesfi:gorunum';
const tablo = (c: HTMLElement) => {
  const t = c.querySelector('table.ng-spa-tablo');
  if (!t) {
    throw new Error('tablo yok');
  }
  return t as HTMLTableElement;
};
/** Başlık hücreleri soldan sağa (tek satırlı başlık; ikinci satır ya da grup başlığı YOK). */
function yaprakBasliklar(c: HTMLElement) {
  const trler = [...tablo(c).querySelectorAll(':scope > thead > tr')] as HTMLElement[];
  expect(trler.length, 'başlık tek satır değil').toBe(1);
  const thler = [...trler[0].children] as HTMLTableCellElement[];
  for (const th of thler) {
    expect([th.colSpan, th.rowSpan], `${th.dataset.kolon} birleşik başlık`).toEqual([1, 1]);
    expect(th.getAttribute('scope'), th.dataset.kolon).toBe('col');
  }
  return thler;
}
const basligi = (th: HTMLElement) => th.firstChild?.textContent || '';
/** Başlık sırası = her satırın hücre sırası = <col> sayısı (data-kolon ile aranan hücre YANLIŞ kolonda durmaz). */
function basligiYerlesimleDogrula(c: HTMLElement) {
  const bas = yaprakBasliklar(c).map((th) => th.dataset.kolon);
  for (const tr of satirlar(c)) {
    expect([...tr.children].map((td) => (td as HTMLElement).dataset.kolon)).toEqual(bas);
  }
  expect(tablo(c).querySelectorAll(':scope > colgroup > col')).toHaveLength(bas.length);
}

describe('NginxSpaDiscovery — kolon düzeni ve görünüm (2026-10-03; 2026-12-04)', () => {
  it('tek satırlı başlık: I34 sırası; başlık sırası = her satırın hücre sırası; ilk kolon (Namespace) yapışkan', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container).length).toBeGreaterThan(0));
    expect(tablo(container).querySelector('thead th[scope="colgroup"]')).toBeNull();
    const yap = yaprakBasliklar(container);
    expect(yap.map((th) => [th.dataset.kolon, basligi(th)])).toEqual(DUZEN);
    // İstek (7g) yalnız OpenShift route metriği (2026-12-08: Dynatrace yedeği yok); Ağ Özet ile aynı sınıfı.
    const ist = yap.find((th) => th.dataset.kolon === 'istek')?.getAttribute('title') || '';
    expect(ist).toContain('OpenShift router route metriği');
    expect(ist).not.toContain('Dynatrace');
    // Kaldırılan kolonlar hiçbir satırda ve başlıkta yok.
    expect(
      tablo(container).querySelector(
        '[data-kolon="route"], [data-kolon="nginx"], [data-kolon="sorun"]'
      )
    ).toBeNull();
    expect(yap.find((th) => th.dataset.kolon === 'ag')?.getAttribute('title')).toContain(
      'networkDomain'
    );
    // Pod adı değil uygulama adı (I34).
    expect(yap.find((th) => th.dataset.kolon === 'uygulama')?.getAttribute('title')).toContain(
      'pod adı değil'
    );
    for (const tr of satirlar(container)) {
      expect([...tr.children].map((td) => (td as HTMLElement).dataset.kolon)).toEqual(
        DUZEN.map(([k]) => k)
      );
    }
    basligiYerlesimleDogrula(container);
    // YAPIŞKAN ilk kolon ve başlık bağlantısı (görsel ölçü jsdom'da yok; CSS kuralları ve kabın yükseklik
    // sınırı nginx-console.test.js GS28'de).
    const kap = tablo(container).parentElement as HTMLElement;
    expect(kap.classList.contains('ng-spa-kap'), 'kaydırma kabı .ng-spa-kap değil').toBe(true);
    expect(kap.classList.contains('overflow-auto')).toBe(true);
    const ilkler = [
      tablo(container).querySelector(':scope > thead th[data-kolon="namespace"]'),
      ...satirlar(container).map((tr) => hucre(tr, 'namespace'))
    ];
    for (const el of ilkler) {
      expect(el?.classList.contains('ng-yapiskan')).toBe(true);
    }
    expect(tablo(container).querySelectorAll('.ng-yapiskan')).toHaveLength(ilkler.length);
    // ESNEYEN KOLON: artan genişliği YALNIZ son kolon (Eşitle) alır (öteki <col>'lar 1px = içerik kadar).
    const genislik = [...tablo(container).querySelectorAll(':scope > colgroup > col')].map(
      (col) => (col as HTMLElement).style.width
    );
    expect(genislik).toEqual(DUZEN.map(([k]) => (k === 'esitle' ? '' : '1px')));
  });

  it('Namespace, Uygulama ve Ortam ayrı hücre; ad ortadan kısalır; ad düğmesi satırı klavyeyle açar', async () => {
    const UZUN = 'kurumsal-nakit-yonetimi-raporlama-paneli';
    sahte.govde = () =>
      govdeElle([
        // namespace ortamı İÇERMEZ: ortam etiketi ancak kendi hücresinden gelebilir (eski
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    expect(() => satirOf(container, 'yalanci-app-v')).toThrow();
    const s = satirOf(container, 'miss-ui');
    const u = hucre(s, 'uygulama');
    const dugme = u.querySelector('button');
    if (!dugme) {
      throw new Error('ad düğmesi yok');
    }
    // Kısaltılan (truncate) her metin ipucunda TAM okunur.
    expect(dugme.textContent).toBe('miss-ui');
    expect(dugme.getAttribute('title')).toBe('miss-ui');
    const ns = hucre(s, 'namespace').querySelector('[title="odeme-merkez"]') as HTMLElement | null;
    expect(ns?.textContent).toBe('odeme-merkez');
    expect(hucre(s, 'ortam').textContent).toBe('prod');
    // KONTRAST: namespace --text-secondary (MUTED küçük metinde AA altında kalıyordu).
    expect(ns?.getAttribute('style') || '').toContain('var(--text-secondary)');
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
    expect(container.querySelectorAll('tr.ng-ayrinti')).toHaveLength(1);
  });

  // 2026-12-08: Route kolonu kalktı (kapsam CSV'nin route_kapsami kolonunda); adresler ve cluster'lar açılımda.
  it("Route kolonu yok; adreslerin ve cluster'ların TAMAMI açılımda, önceki koşu işaretli", async () => {
    const hosts = [
      'cok-ui-odeme-prod.apps.fw.sirket.invalid',
      'a2.apps.fw.sirket.invalid',
      'a3.ornekbanka.invalid'
    ];
    const clusters = ['orocpprod1', 'orocpprod2', 'orocpankprod1'];
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'cok-ui',
          hosts,
          clusters,
          staleClusters: ['orocpprod2'],
          kapsamDurum: 'kismi',
          kapsamVar: 3,
          kapsamToplam: 4,
          kapsamBakilamayan: 1
        }),
        elle({ application: 'tam-ui', kapsamDurum: 'tam', kapsamVar: 4, kapsamToplam: 4 }),
        elle({ application: 'olc-ui', kapsamDurum: 'olculemedi', kapsamVar: 0, kapsamToplam: 0 }),
        elle({ application: 'adressiz-ui', hosts: [], routes: ['adressiz-route'] })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    expect(
      container.querySelector('[data-kolon="route"], [data-testid="route-kapsam"]')
    ).toBeNull();
    // Açılım: adreslerin ve cluster'ların hepsi; eski cluster işaretli; adres yoksa route adı.
    ac(container, 'cok-ui');
    const ayr = container.querySelector('[data-testid="ayrinti-uygulama"]')?.textContent || '';
    for (const x of [...hosts, ...clusters]) {
      expect(ayr).toContain(x);
    }
    expect(ayr).toContain('orocpprod2 önceki koşudan');
    ac(container, 'adressiz-ui');
    expect(container.querySelector('[data-testid="ayrinti-uygulama"]')?.textContent).toContain(
      'adressiz-route'
    );
    // Eski "+N" hücreleri yok.
    expect(
      container.querySelector('[data-kolon="adresler"], [data-kolon="clusterlar"]')
    ).toBeNull();
  });

  // TABLO GÜDÜMLÜ (doğrulama bulgusu, 2026-10-03): eski test yalnız istek / rp / envanter
  // kolonlarının 'olculemedi' satırına bakıyordu; RP isteği (ölçülemedi / kaynak yok kesik,
  // istek yok düz — K3'ün en kritik yeri), Ağ "bilinmiyor", SPA "Bilinmiyor" ve "ölçüm yok"
  // yer bazında hiç sınanmıyordu (K2..K6 mutantları yaşıyordu). Her (yer, durum) çifti için
  // rozet METNİ ve kesik çerçevenin (ng-olcum) OLUP OLMADIĞI. 2026-12-04: Dynatrace, RP ve route envanteri
  // satır açılımında (hücreleri aynı).
  const KESIK: [string, Kolon | Alan, Partial<NgSpaApp>, string, boolean][] = [
    ['i-olcumyok', 'istek', { istek: 'olcum-yok' }, 'ölçüm yok', true],
    ['i-olculemedi', 'istek', { istek: 'olculemedi' }, 'ölçülemedi', true],
    ['i-yok', 'istek', { istek: 'yok', reqShown: 0 }, 'istek yok', false],
    ['i-servisyok', 'istek', { istek: 'servis-yok' }, 'servis yok', false],
    // Ağ sınıfı belirlenemeyen satır 2026-12-08'den beri rozet değil "—" (Ağ kolonu yalnız Internet / Intranet
    // yazar): ayrı testte ("Ağ kolonu yalnız Internet / Intranet").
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

  it('"ölçülemedi" türü rozet "yok"tan renk DIŞINDA da ayrılır (kesik çerçeve) — her yerde, her durumda', async () => {
    sahte.govde = () => govdeElle(KESIK.map(([app, , o]) => elle({ application: app, ...o })));
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(KESIK.length));
    for (const [app, yer, , metin, kesik] of KESIK) {
      const el = alan(container, app, yer as Alan);
      // Kararın rozeti hücrenin 1. satırında (2. satırdaki ikincil rozetler ayrı).
      const r = el.querySelector(':scope > span > span:first-child .pf-label');
      expect(r?.textContent, `${app}/${yer}`).toBe(metin);
      expect(r?.classList.contains('ng-olcum'), `${app}/${yer} kesik çerçeve`).toBe(kesik);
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    const bil = rozet('spa-bilinmiyor');
    expect(bil?.textContent).toBe('SPA ölçülemedi');
    expect(bil?.classList.contains('ng-olcum')).toBe(true);
    expect(bil?.getAttribute('title')).toContain('x-not');
    expect(alan(container, 'spa-bilinmiyor', 'rp').textContent).toBe('—');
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

  it('"İstek (7g)" Kolonlar menüsünden gizlenir, tercih hatırlanır; varsayılan görünür', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const r1 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r1.container)).toHaveLength(1));
    expect(r1.container.querySelector('td[data-kolon="istek"]')).not.toBeNull();
    fireEvent.click(r1.getByRole('button', { name: /^Kolonlar/ }));
    fireEvent.click(r1.getByRole('checkbox', { name: 'İstek (7g)' }));
    expect(r1.container.querySelector('[data-kolon="istek"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) || 'null')).toEqual({
      yogunluk: 'siki',
      gizli: ['istek'],
      surum: 2
    });
    r1.unmount();
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container)).toHaveLength(1));
    expect(r2.container.querySelector('[data-kolon="istek"]')).toBeNull();
    expect(yaprakBasliklar(r2.container).map((th) => th.dataset.kolon)).toEqual(
      DUZEN.map(([k]) => k).filter((k) => k !== 'istek')
    );
    basligiYerlesimleDogrula(r2.container);
  });

  it('ölçülemedi nedeni ikinci satırda kısa adla; tam metin ipucunda (reverse proxy, satır açılımında)', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'olc-ui', rp: 'olculemedi', rpNeden: 'host-taranmadi' }),
        elle({ application: 'yok-ui', istek: 'yok', reqShown: 0, rp: 'tanimsiz' })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(2));
    expect(alan(container, 'yok-ui', 'istek').textContent).toBe('istek yok');
    expect(alan(container, 'yok-ui', 'rp').textContent).toBe('tanımsız');
    const olc = alan(container, 'olc-ui', 'rp');
    expect(olc.textContent).toBe('ölçülemedi sunucu taranmadı');
    expect(ipucu(olc)).toContain('son taramada yok');
  });

  it('yoğunluk ve gizli kolonlar tarayıcıda hatırlanır; yeniden açılışta aynı görünüm', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const r1 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r1.container)).toHaveLength(1));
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
      gizli: [],
      surum: 2
    });
    fireEvent.click(r1.getByRole('button', { name: /^Kolonlar/ }));
    fireEvent.click(r1.getByRole('checkbox', { name: 'Ekip' }));
    expect(r1.container.querySelector('[data-kolon="ekip"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) || 'null')).toEqual({
      yogunluk: 'rahat',
      gizli: ['ekip'],
      surum: 2
    });
    r1.unmount();
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container)).toHaveLength(1));
    expect(tablo(r2.container).dataset.yogunluk).toBe('rahat');
    expect(r2.container.querySelector('[data-kolon="ekip"]')).toBeNull();
    expect(r2.container.querySelector('td[data-kolon="istek"]')).not.toBeNull();
    expect(r2.getByRole('button', { name: /^Kolonlar/ }).textContent).toContain('1 gizli');
    // Artan genişliği SON kolon alır; ötekiler içerik kadar.
    const g = [...tablo(r2.container).querySelectorAll(':scope > colgroup > col')].map(
      (col) => (col as HTMLElement).style.width
    );
    expect(g.at(-1)).toBe('');
    expect(g.slice(0, -1).every((w) => w === '1px')).toBe(true);
    basligiYerlesimleDogrula(r2.container);
  });

  it('tercih okunamazsa (bozuk kayıt, zorunlu kolonu gizleyen kayıt, erişim hatası) varsayılan görünüm; eski kayıttaki kaldırılan kolon atlanır; yazılamazsa ekran çökmez', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const kurulumlar: [string, () => void, number][] = [
      ['bozuk JSON', () => localStorage.setItem(GORUNUM_ANAHTARI, '{bozuk'), DUZEN.length],
      [
        'zorunlu kolon',
        () =>
          localStorage.setItem(
            GORUNUM_ANAHTARI,
            JSON.stringify({ yogunluk: 'dev', gizli: ['rvp', 'esitle', 'uygulama', 'olmayan'] })
          ),
        DUZEN.length
      ],
      [
        // 2026-12-04 öncesi (sürümsüz) kayıt: kaldırılan kolonlar (Adresler, Cluster'lar, Route envanteri) atlanır;
        // `istek` o zaman Dynatrace "Uygulama isteği" kolonuydu, anlamı değişti: yeni "İstek (7g)" gizlenmez.
        'eski kayıt',
        () =>
          localStorage.setItem(
            GORUNUM_ANAHTARI,
            JSON.stringify({
              yogunluk: 'siki',
              gizli: ['adresler', 'clusterlar', 'envanter', 'istek']
            })
          ),
        DUZEN.length
      ],
      [
        // Sürümsüz kayıtta yalnız anlamı değişen kolon düşer; bilinen öteki gizlenebilir kolon (Ekip) gizli kalır.
        'eski kayıt, bilinen kolon',
        () =>
          localStorage.setItem(
            GORUNUM_ANAHTARI,
            JSON.stringify({ yogunluk: 'siki', gizli: ['istek', 'ekip'] })
          ),
        DUZEN.length - 1
      ],
      [
        // 2026-12-08: kaldırılan Route kolonu sürümlü kayıtta da atlanır; Ekip gizli kalır.
        'kaldırılan Route',
        () =>
          localStorage.setItem(
            GORUNUM_ANAHTARI,
            JSON.stringify({ yogunluk: 'siki', gizli: ['route', 'ekip'], surum: 2 })
          ),
        DUZEN.length - 1
      ],
      [
        // Yeni (sürümlü) kayıtta gizlenen "İstek (7g)" gizli kalır.
        'yeni kayıt',
        () =>
          localStorage.setItem(
            GORUNUM_ANAHTARI,
            JSON.stringify({ yogunluk: 'siki', gizli: ['istek'], surum: 2 })
          ),
        DUZEN.length - 1
      ],
      [
        'erişim hatası',
        () =>
          vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('SecurityError');
          }),
        DUZEN.length
      ]
    ];
    for (const [ad, kur, n] of kurulumlar) {
      localStorage.clear();
      kur();
      const r = render(<NginxSpaDiscovery />);
      await waitFor(() => expect(satirlar(r.container).length, ad).toBe(1));
      expect(tablo(r.container).dataset.yogunluk, ad).toBe('siki');
      expect(yaprakBasliklar(r.container).length, ad).toBe(n);
      r.unmount();
      vi.restoreAllMocks();
    }
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const r = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r.container)).toHaveLength(1));
    fireEvent.click(r.getByRole('button', { name: 'Rahat' }));
    expect(tablo(r.container).dataset.yogunluk).toBe('rahat');
  });

  it('gizli kolonla ayrıntı satırı ve boş sonuç satırı colSpan = görünür kolon sayısı = satırdaki hücre sayısı', async () => {
    localStorage.setItem(
      GORUNUM_ANAHTARI,
      JSON.stringify({ yogunluk: 'siki', gizli: ['istek', 'ekip'], surum: 2 })
    );
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' }), elle({ application: 'b-ui' })]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(2));
    const n = yaprakBasliklar(container).length;
    expect(n).toBe(DUZEN.length - 2);
    for (const tr of satirlar(container)) {
      expect(tr.children).toHaveLength(n);
    }
    expect(tablo(container).querySelectorAll(':scope > colgroup > col')).toHaveLength(n);
    fireEvent.click(satirOf(container, 'a-ui'));
    const ayr = container.querySelector('tr.ng-ayrinti > td') as HTMLTableCellElement | null;
    expect(ayr?.colSpan).toBe(n);
    const ara = container.querySelector('input[placeholder="uygulama, namespace, adres, ekip"]');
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

  it('"Kolonlar" menüsü klavyeyle: aria-expanded, yalnız gizlenebilir yedi kolon, Esc kapatır ve odak düğmeye döner; dışarı tık kapatır', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'a-ui' })]);
    const { container, getByRole } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    const dugme = getByRole('button', { name: /^Kolonlar/ });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    const panel = document.getElementById(dugme.getAttribute('aria-controls') || '-');
    if (!panel) {
      throw new Error('aria-controls paneli göstermiyor');
    }
    expect([...panel.querySelectorAll('label')].map((l) => l.textContent?.trim())).toEqual([
      'İstek (7g)',
      'Trafik Durumu',
      'Trafik İstek',
      'Trafik Bağlantı',
      'Ekip',
      'CORS',
      'NO_CACHE'
    ]);
    const kutu = getByRole('checkbox', { name: 'Ekip' }) as HTMLInputElement;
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
    // networkDomain anahtarı yok (kullanıcı kararı 2026-12-07): sınıf route TLS tipinden (passthrough → internet).
    agSinifi: { deger: 'internet', kaynak: 'route', sebep: 'nd-yok' }
  }),
  elle({ application: 'miss-ui', pattern: 'uymuyor', patternMiss: true }),
  // networkDomain kullanılamadı: sınıf route'tan (yedek) — 2. satırda "route'tan" rozeti.
  elle({
    application: 'kar-ui',
    ag: 'karisik',
    agSay: { passthrough: 1, reencrypt: 1 },
    agSinifi: { deger: 'internet', kaynak: 'route', sebep: null }
  }),
  // Anahtar yok + yalnız edge route: sınıf yok (Diğer), internet SAYILMAZ (kullanıcı kararı 2026-12-07).
  elle({
    application: 'dig-ui',
    ag: 'diger',
    agSay: { edge: 1 },
    rp: 'uygulanamaz',
    agSinifi: { deger: 'olculemedi', kaynak: null, sebep: 'nd-yok-route-diger' }
  }),
  // Anahtar yok + karışık route: sınıf yok; ipucu "edge" DEMEZ, karışık route der.
  elle({
    application: 'karyok-ui',
    ag: 'karisik',
    agSay: { passthrough: 1, reencrypt: 1 },
    agSinifi: { deger: 'olculemedi', kaynak: null, sebep: 'nd-yok-route-karisik' }
  }),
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
  /** Tablodaki (satırlar + açık satırın açılımı) her 2. satırın yapısı. */
  const yapiDogrula = (c: HTMLElement) => {
    const hepsi = [...tablo(c).querySelectorAll('.ng-ikinci')] as HTMLElement[];
    for (const s of hepsi) {
      const yer = `${s.closest('tr')?.querySelector('button')?.textContent}/${(s.closest('td') as HTMLElement)?.dataset.kolon}/${(s.closest('[data-alan]') as HTMLElement | null)?.dataset.alan || ''}`;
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
    return hepsi;
  };

  it('her hücrenin 2. satırı (satırda ve açılımda): önce rozetler (kırmızı en önde), en sonda tek düz metin; çıplak metin ve rozet saran kısaltma YOK', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(IKINCI_FIXTURE().length));
    let karisik = false;
    // Her satırı sırayla aç: açılımdaki reverse proxy / Dynatrace / envanter hücreleri de aynı kurala uyar.
    for (const a of IKINCI_FIXTURE()) {
      ac(container, String(a.application));
      for (const s of yapiDogrula(container)) {
        if (s.querySelector('.pf-label') && s.querySelector('.ng-kisa')) {
          karisik = true;
        }
      }
    }
    // Ön koşul: fixture rozet + metin karışımını gerçekten üretiyor.
    expect(karisik).toBe(true);
  });

  it('(b) ölçülemedi + ortam dışı: ortam dışı rozeti nedenden ÖNCE; (c) kısmi + başka ortamın isteği: rozet nedenden ÖNCE', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(IKINCI_FIXTURE().length));
    expect(parcalar(alan(container, 'b-ui', 'rp'))).toEqual([
      ['rozet', "PROD RP'sinde tanımlı"],
      ['metin', 'sunucu taranmadı']
    ]);
    const c = alan(container, 'c-ui', 'rpIstek');
    // "kısmi" bir ALT SINIRDIR: "istek yok" DEĞİL (K8).
    expect(c.querySelector(':scope > span > span:first-child')?.textContent).toBe('0 kısmi');
    expect(c.textContent).not.toContain('istek yok');
    expect(parcalar(c)).toEqual([
      ['rozet', 'ortam dışı PROD: 900'],
      ['metin', 'sunucu taranmadı']
    ]);
  });

  // 2026-12-08: Ağ hücresi yalnız Internet / Intranet yazar; çelişki ve envanter farkı satır açılımında.
  it('tanımlı hücre: her sorun kodu AYRI kırmızı rozet, sonra ortam dışı, sonra eşleşme; Ağ hücresi yalnız sınıf, çelişki ve envanter farkı açılımda', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(IKINCI_FIXTURE().length));
    const s = satirOf(container, 'cok-sorun-ui');
    expect(hucre(s, 'ag').textContent).toBe('Intranet');
    expect(hucre(s, 'ag').querySelector('.ng-ikinci, .pf-label')).toBeNull();
    const rp = alan(container, 'cok-sorun-ui', 'rp');
    expect(parcalar(rp)).toEqual([
      ['rozet', 'BROKEN_INCLUDE'],
      ['rozet', 'NOT_DEPLOYED'],
      ['rozet', 'ortam dışı: TEST'],
      ['rozet', "'-prod' eki"]
    ]);
    for (const r of rp.querySelectorAll('[data-testid="rp-sorun"]')) {
      expect(r.classList.contains('pf-label--red'), r.textContent || '').toBe(true);
    }
    // Açılım açık (alan açtı): çelişki panelde de yazar.
    expect(container.querySelector('[data-testid="ayrinti-ag-celisme"]')?.textContent).toContain(
      "internet RP'de tanımlı"
    );
    expect(container.querySelector('[data-testid="ayrinti-ag"]')?.textContent).toContain(
      'keşiften FARKLI (Ağ keşiften alınır, bu yalnız uyarı) (3 route)'
    );
  });

  it('kolon içerikleri: Ağ etiketi, zayıf kanıt, kalıba uymuyor, kapsam dışı nedeni, önceki koşu rozeti', async () => {
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(IKINCI_FIXTURE().length));
    // Ağ kolonu GERÇEKTEN Ağ hücresini çizer (K15: yerine envanter hücresi bağlanırsa). 2026-12-02: değer
    // Özet ile AYNI sınıf (agSinifi), route TLS (`ag`) DEĞİL: karışık route'lu kar-ui "Internet" (route yedeği).
    // 2026-12-08 (kullanıcı: "Ağ kolonunda sadece Intranet/Internet yazsın başka hiçbir şey yazmasın"): sınıfı
    // belirlenemeyen "—" (internet / intranet sayılmaz, "ölçülemedi" rozeti yok); hücrede rozet ve 2. satır yok.
    const agHucre = (app: string) => hucre(satirOf(container, app), 'ag');
    for (const [app, t] of [
      ['zayif-ui', 'Internet'],
      ['cok-sorun-ui', 'Intranet'],
      ['kar-ui', 'Internet'],
      ['dig-ui', '—'],
      ['bil-ui', '—'],
      ['karyok-ui', '—']
    ] as const) {
      expect(agHucre(app).textContent, app).toBe(t);
      expect(agHucre(app).querySelector('.pf-label, .ng-ikinci'), app).toBeNull();
    }
    // Kaynak ve neden yalnız fare ipucunda (görünür metin değil).
    expect(ipucu(agHucre('zayif-ui'))).toBe('networkDomain anahtarı yok; route TLS tipinden.');
    expect(ipucu(agHucre('kar-ui'))).toBe(
      'networkDomain kullanılamadı; route TLS tipinden (yedek).'
    );
    expect(ipucu(agHucre('dig-ui'))).toContain(
      'Ağ sınıfı belirlenemedi: networkDomain anahtarı yok ve uzun route yalnız edge / TLS’siz'
    );
    expect(ipucu(agHucre('karyok-ui'))).toContain(
      'Ağ sınıfı belirlenemedi: networkDomain anahtarı yok ve uzun route karışık (passthrough + reencrypt birlikte)'
    );
    expect(ipucu(agHucre('karyok-ui'))).not.toContain('edge');
    expect(ipucu(agHucre('bil-ui'))).toContain('Ağ sınıfı belirlenemedi: networkDomain bayat');
    // Route TLS tipi ve route sayıları satır açılımında.
    ac(container, 'kar-ui');
    expect(container.querySelector('[data-testid="ayrinti-ag"]')?.textContent).toContain(
      'Route TLS: karışık'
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
    expect(alan(container, 'kap-ui', 'rp').textContent).toBe('kapsam dışı RP listesi yok');
    // Route kolonu kalktı (2026-12-08); önceki koşu işareti açılımın cluster listesinde.
    ac(container, 'eski-ui');
    expect(container.querySelector('[data-testid="ayrinti-uygulama"]')?.textContent).toContain(
      'orocpprod2 önceki koşudan'
    );
  });
});

// ── 2026-12-01: Ağ sayılarının etiketleri (AG_SAY_ADI) ───────────────────────────────────────
// Keşif agSay'a hostOkunmadi'yı ekledi (DNS geçiş kapsamı 'geçmez' diyemez); ipucunda ham anahtar
// değil "host okunmadı" yazmalı. Her anahtarın etiketi kilitli: biri silinirse ham kod görünür.
describe('NginxSpaDiscovery — Ağ sayıları etiketleri (2026-12-01)', () => {
  it('Ağ ayrıntısı (açılım) her route sayısını etiketiyle yazar; "host okunmadı" ham anahtar olarak görünmez', async () => {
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    // 2026-12-08: route sayıları Ağ hücresinin ipucunda değil satır açılımında (Ağ yalnız sınıf yazar).
    ac(container, 'okunmaz-ui');
    const ipucu = container.querySelector('[data-testid="ayrinti-ag"]')?.textContent || '';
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
  it('Reverse proxy hücresi (açılımda) "tanımlı" yanında RP servisini yazar (GLOMO / WEBFORMS); servis adı yoksa yazılmaz', async () => {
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    const glo = alan(container, 'glo-ui', 'rp');
    expect(glo.querySelector('[data-testid="rp-servis"]')?.textContent).toBe('GLOMO');
    expect(ipucu(glo)).toContain('Reverse proxy: GLOMO');
    const web = alan(container, 'web-ui', 'rp');
    expect(web.querySelector('[data-testid="rp-servis"]')).toBeNull();
    expect(ipucu(web)).not.toContain('Reverse proxy:');
    expect(alan(container, 'yok-ui', 'rp').querySelector('[data-testid="rp-servis"]')).toBeNull();
  });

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
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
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

  it('yalnız verideki ortamlar düğme olur, sayılarıyla; seçilen ortamın satırları kalır, sayılar o ortama göre; namespace / cluster süzgeci yok', async () => {
    sahte.govde = cokOrtam;
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(5));
    const grup = container.querySelector('[data-testid="ortam-secimi"]') as HTMLElement;
    const etiketler = [...grup.querySelectorAll('button')].map((b) => b.textContent);
    expect(etiketler).toEqual(['Tüm ortamlar5', 'Prod2', 'QA1', 'Test1', 'Belirsiz1']);

    fireEvent.click(dugme(container, /^Prod/));
    expect(dugme(container, /^Prod/).getAttribute('aria-checked')).toBe('true');
    expect(satirlar(container)).toHaveLength(2);
    expect(satirlar(container).every((tr) => /-prod/.test(tr.textContent || ''))).toBe(true);
    // Ortam sütunu satırın ortamını yazar; Belirsiz (namespace eki yok) "—".
    expect(satirlar(container).map((tr) => hucre(tr, 'ortam').textContent)).toEqual([
      'prod',
      'prod'
    ]);
    // Namespace ve cluster süzgeçleri kalktı (2026-12-04, I33 / I55: sade).
    expect(container.querySelector('select[title="Namespace"]')).toBeNull();
    expect(container.querySelector('select[title="Cluster"]')).toBeNull();
    expect(container.querySelector('select[title="SPA"]')).toBeNull();
    expect(container.textContent).toContain('2 SPA');

    fireEvent.click(dugme(container, /^Belirsiz/));
    expect(satirlar(container)).toHaveLength(1);
    expect(satirlar(container)[0].textContent).toContain('ekim-ui');
    expect(hucre(satirlar(container)[0], 'ortam').textContent).toBe('—');
  });

  it('başka ortamın servis seçimi ortam değişince düşer (liste sessizce boşalmaz); seçim hatırlanır; "süzgeçleri temizle" ortamı da sıfırlar', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'kart-ui', namespace: 'kart-test', env: 'test', rpServis: ['KART'] }),
        elle({ application: 'kart-ui', namespace: 'kart-qa', env: 'qa' }),
        elle({ application: 'pos-ui', namespace: 'pos-prod', env: 'prod', rpServis: ['GLOMO'] })
      ]);
    const { container, unmount } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    const servis = () => container.querySelector('select[title^="Servis"]') as HTMLSelectElement;
    fireEvent.change(servis(), { target: { value: 'KART' } });
    expect(satirlar(container)).toHaveLength(1);
    fireEvent.click(dugme(container, /^QA/));
    expect(servis().value).toBe('tumu');
    expect(satirlar(container)).toHaveLength(1);
    expect(satirlar(container)[0].textContent).toContain('kart-qa');
    expect(localStorage.getItem('nginx-hub:spa-kesfi:ortam')).toBe('qa');
    unmount();

    const ikinci = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(ikinci.container)).toHaveLength(1));
    expect(dugme(ikinci.container, /^QA/).getAttribute('aria-checked')).toBe('true');
    const temizle = [...ikinci.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'süzgeçleri temizle'
    ) as HTMLButtonElement;
    fireEvent.click(temizle);
    expect(satirlar(ikinci.container)).toHaveLength(3);
    expect(localStorage.getItem('nginx-hub:spa-kesfi:ortam')).toBe('tumu');
  });

  it('CSV yalnız seçili ortamın satırlarını yazar ve dosya adı ortamı taşır', async () => {
    sahte.govde = cokOrtam;
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(5));
    fireEvent.click(dugme(container, /^Test/));
    const csvDugme = [...container.querySelectorAll('button')].find((b) =>
      /CSV \(/.test(b.textContent || '')
    ) as HTMLButtonElement;
    vi.mocked(downloadCsv).mockClear();
    fireEvent.click(csvDugme);
    const [ad, baslik, satir] = vi.mocked(downloadCsv).mock.calls[0] as [
      string,
      string[],
      unknown[][]
    ];
    expect(ad).toBe('spa_uygulamalari_test');
    // Tablonun sırası: önce Namespace, Uygulama, Ortam (I34).
    expect(baslik.slice(0, 3)).toEqual(['namespace', 'uygulama', 'ortam']);
    expect(satir.map((r) => r[0])).toEqual(['kart-test']);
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
    expect(satirlar(container)).toHaveLength(toplam - 1);
    expect(
      satirlar(container).some((tr) => hucre(tr, 'uygulama').textContent?.includes('kart-ui'))
    ).toBe(false);
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'süzgeçleri temizle'
      ) as HTMLButtonElement
    );
    expect(satirlar(container)).toHaveLength(toplam);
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(5));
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

// ── 2026-12-04 YENİDEN YAPIM 3. AŞAMA: NGINX, SÜRÜM, EKİP, SORUN, İSTEK, AÇILIM ───────────────────────────
// Kullanıcı kararları: P4 (a) Nginx sürümü / OpenShift sürümü yan yana, açık "aynı / farklı"; (b) birden çok servise /
// filoya tanımlı uygulamanın Nginx hücresi TÜM servisleri, her biri kendi eşitliğiyle; Q3 non-PROD da ölçülür; Q4 Ekip;
// I53 Sorun süzgeci (altı soru + sayı, adreste); I24 atıl (route isteği 0 / ölçülemedi ayrı); I13 PROD tanımı
// non-PROD'da var mı. Ölçülemedi / kapsam dışı hiçbir yerde "eşit", "aynı", "0" ya da "yok" yazmaz.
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
const HOSTLAR = ['ORNGXP40', 'ORNGXP41', 'ORNGXP42'];
const HC = (paket: 'var' | 'yok', version = '1.2.3') => ({
  tanim: paket,
  paket,
  version: paket === 'var' ? version : null,
  versionZamani: null,
  imza: paket === 'var' ? 'i1' : null
});
/** Servis envanteri satırı (sunucu servis-envanter.cjs biçimi; ekranın okuduğu alanlar). */
const SRV = (app: string, surumler: (string | null)[]) => {
  const hucreler = Object.fromEntries(
    HOSTLAR.map((h, i) => [h, surumler[i] == null ? HC('yok') : HC('var', String(surumler[i]))])
  );
  const vars = HOSTLAR.filter((_, i) => surumler[i] != null);
  const farklar = [...new Set(surumler.filter((x): x is string => x != null))];
  return {
    key: `odeme|${app}`,
    ns: 'odeme',
    app,
    hucreler,
    tanimDurumu: vars.length < HOSTLAR.length ? 'eksik' : 'esit',
    tanimEksik: HOSTLAR.filter((_, i) => surumler[i] == null),
    surumDurumu: farklar.length > 1 ? 'farkli' : vars.length < HOSTLAR.length ? 'eksik' : 'ayni',
    surumKismi: false,
    fark: farklar.length > 1 ? ['version'] : [],
    cogunlukSurum: farklar[0] || null,
    varyantlar: farklar
      .map((v) => ({ version: v, hosts: HOSTLAR.filter((_, i) => surumler[i] === v) }))
      .sort((a, b) => b.hosts.length - a.hosts.length),
    networkDomain: {
      deger: 'internet',
      durum: 'var',
      eksikCluster: 0,
      eslesme: 'prod-eki',
      namespace: 'odeme-prod',
      bayat: false,
      okumaZamani: null
    },
    uygunluk: 'uygun',
    uygunlukSebep: null,
    kismi: false
  };
};
const FILO_ENV = (
  id: string,
  servisler: [
    string,
    (ReturnType<typeof SRV> & Partial<Pick<NcServisSatiri, 'cors' | 'noCache'>>)[]
  ][]
) => ({
  id,
  label: id,
  hosts: HOSTLAR,
  sunucular: [],
  uyarilar: [],
  servisler: servisler.map(([servis, uygulamalar]) => ({
    servis,
    hukum: 'esit',
    servisYok: [],
    sayac: {},
    uygulamalar
  }))
});
/** Glomo + Openbanking'e tanımlı iki-ui (Openbanking'de bir sunucu farklı), yalnız Openbanking'de eksik-ui. */
const SERVIS_ENV = () => ({
  ok: true,
  nd: { sonKosu: null, kesildi: false, okunamadi: null },
  filolar: [
    FILO_ENV('glomo', [
      [
        'GLOMO',
        [
          {
            ...SRV('iki-ui', ['1.2.3', '1.2.3', '1.2.3']),
            cors: { durum: 'liste', origins: ['https://a.ornek.invalid'], olculemeyen: [] },
            noCache: { durum: 'var', dosyalar: ['main'], olculemeyen: [] }
          }
        ]
      ]
    ]),
    FILO_ENV('nonglomo', [
      [
        'OPENBANKING',
        [
          {
            ...SRV('iki-ui', ['1.2.3', '1.2.3', '1.2.2']),
            cors: { durum: 'yok', olculemeyen: [] },
            noCache: { durum: 'var', dosyalar: ['main'], olculemeyen: [] }
          },
          SRV('eksik-ui', ['1.2.3', '1.2.3', null])
        ]
      ]
    ])
  ]
});
const NP_KURULUM = (internetVar: number) => ({
  kapsam: 'olculdu',
  sebep: null,
  internet: {
    n: 2,
    taranan: 2,
    var: internetVar,
    iz: 0,
    olculemeyen: 0,
    durum: internetVar ? 'var' : 'yok'
  },
  intranet: { n: 1, taranan: 1, var: 0, iz: 0, olculemeyen: 0, durum: 'yok' },
  ortamDisi: 0,
  rpTanim: false
});
function Konum() {
  const l = useLocation();
  return <div data-testid="konum">{l.search}</div>;
}

describe('NginxSpaDiscovery — Nginx, Sürüm, Ekip, Sorun ve İstek sütunları (2026-12-04)', () => {
  // 2026-12-08 (kullanıcı: "karmaşıklığa artık bir son verelim"): Nginx ve Sorun sütunları tablodan kalktı. Servis
  // başına Nginx eşitliği ve sorun kodları CSV'de (nginx / sorunlar kolonları), sorun süzgeci ve servis süzgeci yerinde;
  // neden cümleleri satır açılımında. Hücre yerine CSV okunur: aynı değerler, aynı sıkılıkta.
  const csvOku = (c: HTMLElement) => {
    vi.mocked(downloadCsv).mockClear();
    const d = [...c.querySelectorAll('button')].find((b) => /CSV \(/.test(b.textContent || ''));
    if (!d) {
      throw new Error('CSV düğmesi yok');
    }
    fireEvent.click(d);
    const [, baslik, satir] = vi.mocked(downloadCsv).mock.calls[0] as unknown as [
      string,
      string[],
      unknown[][]
    ];
    return Object.fromEntries(
      satir.map((r) => [
        `${String(r[baslik.indexOf('namespace')])}|${String(r[baslik.indexOf('uygulama')])}`,
        Object.fromEntries(baslik.map((b, i) => [b, r[i]]))
      ])
    ) as Record<string, Record<string, unknown>>;
  };

  it('Nginx (P4b): birden çok servise tanımlı uygulamada her servis kendi eşitliğiyle (CSV); servis süzgecinde her servisin altında; non-PROD npKurulum; özet hükmü', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'iki-ui' }),
        elle({ application: 'eksik-ui' }),
        elle({ application: 'tek-ui' }),
        elle({ application: 'olc-ui' }),
        elle({ application: 'test-ui', namespace: 'odeme-test', env: 'test' }),
        elle({ application: 'tdis-ui', namespace: 'odeme-test', env: 'test' })
      ]);
    sahte.servis = SERVIS_ENV;
    sahte.ozet = () =>
      ozetYaniti([
        OZ('iki-ui'),
        OZ('eksik-ui'),
        OZ('tek-ui', { nginxKurulum: { durum: 'yok', duzPaket: false } }),
        OZ('olc-ui', { nginxKurulum: { durum: 'olculemedi', duzPaket: false } }),
        OZ(
          'test-ui',
          {
            npKurulum: NP_KURULUM(1),
            nginxKurulum: { durum: 'var', duzPaket: false, sebep: null }
          },
          'odeme-test'
        ),
        OZ(
          'tdis-ui',
          {
            npKurulum: NP_KURULUM(0),
            nginxKurulum: {
              durum: 'kapsam-disi',
              duzPaket: false,
              sebep: 'ortamda-internet-nginx-yok'
            }
          },
          'odeme-test'
        )
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(6));
    // Servis süzgeci servis envanteri gelince dolar.
    const sel = () => container.querySelector('select[title^="Servis"]') as HTMLSelectElement;
    await waitFor(() => expect(sel().options).toHaveLength(4));
    await waitFor(() =>
      expect(hucre(satirlar(container)[0], 'ekip').textContent).toBe('bilinmiyor')
    );
    // Nginx sütunu yok: tabloda Nginx hücresi aranmaz.
    expect(satirOf(container, 'iki-ui').querySelector('td[data-kolon="nginx"]')).toBeNull();
    const csv = csvOku(container);
    const nginx = (app: string, ns = 'odeme-prod') => csv[`${ns}|${app}`].nginx;
    expect(nginx('iki-ui')).toBe('GLOMO: Tüm sunucularda eşit; OPENBANKING: 1 sunucuda farklı');
    // Eksik "farklı" değil "eksik".
    expect(nginx('eksik-ui')).toBe('OPENBANKING: 1 sunucuda eksik');
    // Servis tanımı yok: özetin hükmü; ölçülemedi "yok" yazmaz.
    expect(nginx('tek-ui')).toBe('Nginx’te yok');
    expect(nginx('olc-ui')).toBe('ölçülemedi');
    // Non-PROD: dizin taraması + RP; kapsam dışı.
    expect(nginx('test-ui', 'odeme-test')).toBe('Nginx’te · Int 1/2 · Intra 0/1');
    expect(nginx('tdis-ui', 'odeme-test')).toBe('kapsam dışı');
    // Servis süzgeci: her servis kendi altında (iki-ui ikisinde de).
    expect([...sel().options].map((o) => o.textContent)).toEqual([
      'tüm servisler',
      'GLOMO (1)',
      'OPENBANKING (2)',
      'servisi yok ya da bilinmiyor (4)'
    ]);
    const adlar = () => satirlar(container).map((tr) => tr.querySelector('button')?.textContent);
    fireEvent.change(sel(), { target: { value: 'GLOMO' } });
    expect(adlar()).toEqual(['iki-ui']);
    fireEvent.change(sel(), { target: { value: 'OPENBANKING' } });
    expect(adlar()).toEqual(['iki-ui', 'eksik-ui']);
    expect(sahte.servisCagri).toHaveLength(1);
  });

  it('Nginx: servis envanteri okunamazsa bant; CSV nginx kolonu özetin kurulum hükmüne düşer ("eşit" yazmaz)', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'iki-ui' })]);
    sahte.servis = () => ({ ok: false, message: 'servis envanteri hesaplanamadı' });
    sahte.ozet = () => ozetYaniti([OZ('iki-ui')]);
    const { container } = render(<NginxSpaDiscovery />);
    const bant = () => container.querySelector('[data-testid="servis-okunamadi"]')?.textContent;
    await waitFor(() => expect(bant()).toContain('servis envanteri hesaplanamadı'));
    // Bant, ölçülemeyenin nereye düştüğünü söyler: servis süzgeci ve CSV nginx kolonu.
    expect(bant()).toMatch(/Servis süzgeci/i);
    expect(bant()).toContain('nginx');
    await waitFor(() =>
      expect(hucre(satirlar(container)[0], 'ekip').textContent).toBe('bilinmiyor')
    );
    expect(csvOku(container)['odeme-prod|iki-ui'].nginx).toBe('Nginx’te');
    expect(container.querySelector('tbody')?.textContent).not.toContain('eşit');
  });

  it('Trafik Durumu / İstek / Bağlantı (route envanteri, 2026-12-08): ACTIVE ve sayılar; kısmi alt sınır; ölçülemedi 0 değil; CSV', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'akt-ui' }),
        elle({ application: 'kis-ui' }),
        elle({ application: 'yok-ui' })
      ]);
    const tr = (env: OzSatir) => ({ trafik: { ...(OZ('x').trafik as OzSatir), env } });
    sahte.ozet = () =>
      ozetYaniti([
        OZ('akt-ui', tr({ durum: 'ACTIVE', req: 60, conn: 1234, gun: 1 })),
        OZ('kis-ui', tr({ durum: 'kismi', req: 0, conn: 3, olculen: 1, toplam: 2, gun: 1 })),
        OZ('yok-ui', tr({ durum: 'olculemedi', sebep: 'kolon-yok' }))
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    const ucu = (app: string) =>
      (['trafikDurum', 'trafikIstek', 'trafikBaglanti'] as const).map(
        (k) => hucre(satirOf(container, app), k).textContent
      );
    await waitFor(() => expect(ucu('akt-ui')).toEqual(['ACTIVE', '60', '1.234']));
    expect(ucu('kis-ui')).toEqual(['IDLE (kısmi)', '≥ 0', '≥ 3']);
    expect(ucu('yok-ui')).toEqual(['ölçülemedi', 'ölçülemedi', 'ölçülemedi']);
    // Ölçülemeyen ve kısmi hücre kesik çerçeve (ölçüm rozeti).
    expect(
      hucre(satirOf(container, 'yok-ui'), 'trafikIstek').querySelector('.ng-olcum')
    ).not.toBeNull();
    const c = csvOku(container);
    expect([
      c['odeme-prod|akt-ui'].trafik_durumu,
      c['odeme-prod|akt-ui'].trafik_istek,
      c['odeme-prod|akt-ui'].trafik_baglanti
    ]).toEqual(['ACTIVE', '60', '1234']);
    expect(c['odeme-prod|kis-ui'].trafik_istek).toBe('>=0');
    expect(c['odeme-prod|yok-ui'].trafik_baglanti).toBe('olculemedi');
  });

  it('Sürüm (P4a): Nginx / OpenShift yan yana, açık "aynı / farklı"; karşılaştırılamadı; non-PROD kapsam dışı; özette yok ölçülemedi', async () => {
    const cl = (cluster: string, etiket: string) => ({
      cluster,
      etiket,
      imaj: null,
      durum: 'ok',
      alinma: null,
      bayat: false
    });
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'esit-ui' }),
        elle({ application: 'geride-ui' }),
        elle({ application: 'bayat-ui' }),
        elle({ application: 'cl-ui' }),
        elle({ application: 'paketsiz-ui' }),
        elle({ application: 'ozetsiz-ui' }),
        elle({ application: 'test-ui', namespace: 'odeme-test', env: 'test' })
      ]);
    sahte.ozet = () =>
      ozetYaniti([
        OZ('esit-ui', { ocpSurum: OCP() }),
        OZ('geride-ui', {
          ocpSurum: OCP({ durum: 'nginx-geride', ocpEtiket: '1.2.5', ocpEtiketleri: ['1.2.5'] })
        }),
        OZ('bayat-ui', {
          ocpSurum: OCP({ durum: 'olculemedi', ocpEtiket: '1.2.3-1', sebep: 'ocp-bayat' })
        }),
        OZ('cl-ui', {
          ocpSurum: OCP({
            durum: 'farkli',
            sebep: 'ocp-cluster-farkli',
            ocpEtiket: null,
            ocpEtiketleri: ['1.2.3', '1.2.4'],
            clusterlar: [cl('orocpprod1', '1.2.3'), cl('orocpprod2', '1.2.4')]
          } as unknown as Partial<NonNullable<SpaOzetSatir['ocpSurum']>>)
        }),
        OZ('paketsiz-ui', { ocpSurum: OCP({ durum: 'uygulanamaz', nginx: [] }) }),
        OZ('test-ui', {}, 'odeme-test')
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(7));
    const sur = (app: string) => hucre(satirOf(container, app), 'surum');
    const taraf = (app: string, t: 'nginx' | 'ocp' | 'hukum' | 'ikisi') =>
      sur(app).querySelector(`[data-testid="surum-${t}"]`) as HTMLElement | null;
    await waitFor(() => expect(taraf('esit-ui', 'hukum')?.textContent).toBe('aynı'));
    expect([taraf('esit-ui', 'nginx')?.textContent, taraf('esit-ui', 'ocp')?.textContent]).toEqual([
      '1.2.3',
      '1.2.3'
    ]);
    // Hüküm AÇIK rozet (ikinci satıra saklanmaz): aynı yeşil, farklı kırmızı.
    expect(taraf('esit-ui', 'hukum')?.classList.contains('pf-label--green')).toBe(true);
    expect(taraf('geride-ui', 'ocp')?.textContent).toBe('1.2.5');
    expect(taraf('geride-ui', 'hukum')?.textContent).toBe('farklı');
    expect(taraf('geride-ui', 'hukum')?.classList.contains('pf-label--red')).toBe(true);
    expect(taraf('geride-ui', 'hukum')?.getAttribute('title')).toContain('Nginx geride');
    // Bayat OCP okuması: iki taraf da var, hüküm "karşılaştırılamadı" (kesik), aynı / farklı DEĞİL.
    expect(taraf('bayat-ui', 'hukum')?.textContent).toBe('karşılaştırılamadı');
    expect(taraf('bayat-ui', 'hukum')?.classList.contains('ng-olcum')).toBe(true);
    // Cluster'lar farklı: fark Nginx'in değil; "clusterlar farklı" + karşılaştırılamadı; Nginx suçlanmaz.
    expect(taraf('cl-ui', 'ocp')?.textContent).toBe('clusterlar farklı');
    expect(taraf('cl-ui', 'hukum')?.textContent).toBe('karşılaştırılamadı');
    expect(sur('cl-ui').textContent).not.toContain('farklı/');
    expect(taraf('cl-ui', 'ocp')?.getAttribute('title')).toContain(
      'OpenShift: orocpprod1 1.2.3, orocpprod2 1.2.4'
    );
    // Paket yok: hüküm yok, "paket yok" soluk.
    expect(taraf('paketsiz-ui', 'nginx')?.textContent).toBe('paket yok');
    expect(taraf('paketsiz-ui', 'hukum')).toBeNull();
    // Özette yok (PROD): iki taraf ölçülemedi (tek kez yazılır), hüküm yok; non-PROD kapsam dışı.
    expect(taraf('ozetsiz-ui', 'ikisi')?.textContent).toBe('ölçülemedi');
    expect(taraf('ozetsiz-ui', 'ikisi')?.querySelector('.ng-olcum')).not.toBeNull();
    expect(taraf('test-ui', 'ikisi')?.textContent).toBe('kapsam dışı');
    expect(taraf('test-ui', 'ikisi')?.querySelector('.pf-label')).toBeNull();
    for (const app of ['ozetsiz-ui', 'test-ui', 'bayat-ui', 'cl-ui', 'paketsiz-ui']) {
      expect(sur(app).textContent, app).not.toContain('aynı');
    }
  });

  it('özet okunamazsa liste yine çizilir; özetten gelen sütunlar "ölçülemedi" + bant; Yenile özeti ve servisi de tazeler', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'esit-ui' }),
        elle({ application: 'test-ui', namespace: 'odeme-test', env: 'test' })
      ]);
    sahte.ozet = () => ({ ok: false, message: 'özet hesaplanamadı: zaman aşımı' });
    const { container, getAllByText } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(2));
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ozet-okunamadi"]')?.textContent).toContain(
        'zaman aşımı'
      )
    );
    // 2026-12-08: özetten gelen sütunlar İstek, Sürüm, Ekip ve Eşitle (Nginx / Sorun sütunları kalktı).
    expect(container.querySelector('[data-testid="ozet-okunamadi"]')?.textContent).toContain(
      'İstek, Sürüm, Ekip ve Eşitle sütunları'
    );
    for (const app of ['esit-ui', 'test-ui']) {
      const s = satirOf(container, app);
      for (const k of ['istek', 'surum', 'ekip', 'esitle'] as const) {
        expect(hucre(s, k).textContent, `${app}/${k}`).toBe('ölçülemedi');
      }
      // Eşitle "fark yok" (—) DEMEZ: kesik çerçeveli ölçülemedi, ipucunda neden.
      expect(hucre(s, 'esitle').querySelector('.ng-olcum')).not.toBeNull();
      expect(ipucu(hucre(s, 'esitle'))).toContain('zaman aşımı');
    }
    expect(container.querySelector('tbody')?.textContent).not.toMatch(/eşit|aynı/);
    // Özet okunamadı: sorun süzgecinde "sorunsuz" sayılmaz, "ölçülemedi" seçeneği iki satırı sayar.
    const sorun = container.querySelector('select[title^="Sorun"]') as HTMLSelectElement;
    expect(sorun.querySelector('option[value="olculemedi"]')?.textContent).toContain('(2)');
    // Altı soru seçeneği "(0)" yazmaz: sayı ölçülemedi (ölçülemedi != 0). Atıl'ın "ölçüldü, 0" seçeneği de öyle.
    const soruSecenekleri = [...sorun.options].filter((o) => /^s/.test(o.value));
    expect(soruSecenekleri).toHaveLength(6);
    for (const o of soruSecenekleri) {
      expect(o.textContent, o.value).toMatch(/\(ölçülemedi\)$/);
      expect(o.textContent, o.value).not.toMatch(/\(0\)/);
    }
    const atil = container.querySelector('select[title^="Atıl"]') as HTMLSelectElement;
    expect(atil.querySelector('option[value="sifir"]')?.textContent).toBe(
      'route isteği yok (7g, ölçüldü) (ölçülemedi)'
    );
    expect(atil.querySelector('option[value="olculemedi"]')?.textContent).toBe(
      'route isteği ölçülemedi (2)'
    );
    sahte.ozet = () => ozetYaniti([OZ('esit-ui', { ocpSurum: OCP() })]);
    fireEvent.click(getAllByText('Yenile')[0]);
    await waitFor(() => expect(sahte.ozetCagri.at(-1)).toContain('fresh=1'));
    expect(sahte.servisCagri.at(-1)).toContain('fresh=1');
    await waitFor(() =>
      expect(
        hucre(satirOf(container, 'esit-ui'), 'surum').querySelector('[data-testid="surum-hukum"]')
          ?.textContent
      ).toBe('aynı')
    );
    expect(container.querySelector('[data-testid="ozet-okunamadi"]')).toBeNull();
  });

  it('Ekip (Q4): gruplar kaynağıyla, namespace sahibi işaretli; okunamadı ile bilinmiyor ayrı; arama ekibi bulur', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'sahipli-ui' }),
        elle({ application: 'okunamaz-ui' }),
        elle({ application: 'bilinmez-ui' })
      ]);
    sahte.ozet = () =>
      ozetYaniti([
        OZ('sahipli-ui', {
          ekip: {
            durum: 'var',
            gruplar: ['ODEME TAKIMI', 'ALTYAPI'],
            kaynaklar: ['SI51_AGILE', 'NAMESPACE'],
            namespaceSahibi: true,
            sebep: null
          }
        }),
        OZ('okunamaz-ui', {
          ekip: {
            durum: 'okunamadi',
            gruplar: [],
            kaynaklar: [],
            namespaceSahibi: false,
            sebep: 'sorumlu ekip tabloları okunamadı'
          }
        }),
        OZ('bilinmez-ui')
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    const ekip = (app: string) => hucre(satirOf(container, app), 'ekip');
    await waitFor(() => expect(ekip('sahipli-ui').textContent).toContain('ODEME TAKIMI'));
    expect(ekip('sahipli-ui').textContent).toBe('ODEME TAKIMI, ALTYAPI (namespace sahibi)');
    expect(
      ekip('sahipli-ui').querySelector('[title^="ODEME TAKIMI"]')?.getAttribute('title')
    ).toContain('CMDB Code Repository kaydı');
    expect(ekip('okunamaz-ui').textContent).toBe('okunamadı');
    expect(ekip('okunamaz-ui').querySelector('[data-okunamadi]')?.getAttribute('title')).toContain(
      'sorumlu ekip tabloları okunamadı'
    );
    expect(ekip('bilinmez-ui').textContent).toBe('bilinmiyor');
    const ara = container.querySelector('input[placeholder="uygulama, namespace, adres, ekip"]');
    fireEvent.change(ara as HTMLInputElement, { target: { value: 'odeme takimi' } });
    expect(satirlar(container).map((tr) => tr.querySelector('button')?.textContent)).toEqual([
      'sahipli-ui'
    ]);
  });

  it('Sorun (I53): CSV sorunlar kolonu; altı seçenek sayılarıyla; seçim adreste; eski ?soru= derin linki süzgece düşer; özette yok "ölçülemedi"', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'kurulmamis-ui' }),
        elle({ application: 'filo-ui' }),
        elle({ application: 'np-filo-ui', namespace: 'odeme-test', env: 'test' }),
        elle({ application: 'istekli-ui' }),
        elle({ application: 'temiz-ui' }),
        elle({ application: 'ozetsiz-ui' })
      ]);
    sahte.ozet = () =>
      ozetYaniti([
        OZ('kurulmamis-ui', {
          deploy: { durum: 'yok', seviye: 'uyari', filolar: {}, bulunduguFilolar: [] },
          onem: { puan: 64, sorunlar: ['s2'] }
        }),
        OZ('filo-ui', {
          yerlesim: {
            durum: 'ihlal',
            seviye: 'ihlal',
            yon: 'S4',
            kodlar: ['intranet-internet-sunucuda'],
            filolar: ['glomo']
          },
          onem: { puan: 256, sorunlar: ['s45'] }
        }),
        OZ(
          'np-filo-ui',
          {
            yerlesim: {
              durum: 'ihlal',
              seviye: 'ihlal',
              yon: 'S5',
              kodlar: [],
              filolar: ['np-intranet'],
              sunucular: ['ORNGXT50'],
              kaynak: 'dizin-taramasi',
              sebep: null
            },
            onem: { puan: 256, sorunlar: ['np45'] }
          },
          'odeme-test'
        ),
        OZ('istekli-ui', { onem: { puan: 4, sorunlar: ['s9'] } }),
        OZ('temiz-ui')
      ]);
    const goster = (giris = '/nginx-console?tab=spadiscovery&bolum=kesif') =>
      render(
        <>
          <NginxSpaDiscovery />
          <Konum />
        </>,
        { initialEntries: [giris] }
      );
    const r1 = goster();
    const c = r1.container;
    await waitFor(() => expect(satirlar(c)).toHaveLength(6));
    await waitFor(() =>
      expect(hucre(satirOf(c, 'temiz-ui'), 'ekip').textContent).toBe('bilinmiyor')
    );
    // 2026-12-08: Sorun sütunu kalktı; çiplerin metni CSV'nin sorunlar kolonunda (sorunsuz boş).
    expect(satirOf(c, 'temiz-ui').querySelector('td[data-kolon="sorun"]')).toBeNull();
    const csv = csvOku(c);
    const sorun = (app: string, ns = 'odeme-prod') => csv[`${ns}|${app}`].sorunlar;
    expect(sorun('temiz-ui')).toBe('');
    expect(sorun('kurulmamis-ui')).toBe("Nginx'te yok");
    expect(sorun('filo-ui')).toBe('intranet uygulaması internet Nginx’te');
    expect(sorun('np-filo-ui', 'odeme-test')).toBe('internet uygulama intranet Nginx’te (TEST)');
    expect(sorun('istekli-ui')).toBe('Nginx’te kurulu, route’tan hâlâ istek alıyor');
    // Özette yok: "sorunsuz" (boş) denmez, "ölçülemedi".
    expect(sorun('ozetsiz-ui')).toBe('ölçülemedi');
    const sel = c.querySelector('select[title^="Sorun"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => [o.value, o.textContent])).toEqual([
      ['tumu', 'sorun: tümü'],
      ['s2', 'Nginx’e kurulmamış (1)'],
      ['s3', 'Sürüm / paket farkı (0)'],
      ['s45', 'Yanlış filo (2)'],
      ['s6', 'Konfigürasyon hatası (0)'],
      ['s1', 'networkDomain ≠ route (0)'],
      ['s9', 'Nginx’te kurulu, route’tan istek alıyor (1)'],
      ['olculemedi', 'ölçülemedi (SPA özetinde yok) (1)']
    ]);
    const adlar = () => satirlar(c).map((tr) => tr.querySelector('button')?.textContent);
    // Sayı = süzülen satır; seçim adrese yazılır (Uygulamalar bölümü).
    fireEvent.change(sel, { target: { value: 's45' } });
    expect(adlar()).toEqual(['filo-ui', 'np-filo-ui']);
    const p = new URLSearchParams(c.querySelector('[data-testid="konum"]')?.textContent || '');
    expect([p.get('sorun'), p.get('bolum'), p.get('tab')]).toEqual([
      's45',
      'kesif',
      'spadiscovery'
    ]);
    fireEvent.change(sel, { target: { value: 'olculemedi' } });
    expect(adlar()).toEqual(['ozetsiz-ui']);
    // "süzgeçleri temizle" sorunu da adresten siler.
    fireEvent.click(
      [...c.querySelectorAll('button')].find(
        (b) => b.textContent === 'süzgeçleri temizle'
      ) as HTMLButtonElement
    );
    expect(adlar()).toHaveLength(6);
    expect(
      new URLSearchParams(c.querySelector('[data-testid="konum"]')?.textContent || '').has('sorun')
    ).toBe(false);
    r1.unmount();
    // Eski Bulgular derin linki: ?soru=s4 (alt kart) "Yanlış filo"ya düşer; ?soru=s8 kendi adıyla seçili.
    const r2 = goster('/nginx-console?tab=spadiscovery&bolum=kesif&soru=s4');
    await waitFor(() => expect(satirlar(r2.container)).toHaveLength(2));
    expect((r2.container.querySelector('select[title^="Sorun"]') as HTMLSelectElement).value).toBe(
      's45'
    );
    r2.unmount();
    const r3 = goster('/nginx-console?tab=spadiscovery&bolum=kesif&soru=s8');
    await waitFor(() =>
      expect(
        (r3.container.querySelector('select[title^="Sorun"]') as HTMLSelectElement).value
      ).toBe('s8')
    );
    expect(
      r3.container.querySelector('select[title^="Sorun"] option[value="s8"]')?.textContent
    ).toBe('404 riski');
    await waitFor(() =>
      expect(r3.container.querySelector('[data-testid="bos-sonuc"]')?.textContent).toContain(
        'Bu süzgeçlerle uygulama yok'
      )
    );
  });

  it('İstek (7g) ve atıl (I24): YALNIZ OpenShift route trafiği (2026-12-08: Dynatrace yedeği yok, kaynak etiketi yok); route isteği ölçülüp 0 ile ölçülemedi ayrı süzülür', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'aktif-ui' }),
        elle({ application: 'atil-ui' }),
        elle({ application: 'kismi-ui' }),
        elle({ application: 'dyn-ui', namespace: 'odeme-test', env: 'test' }),
        elle({ application: 'dyn0-ui', namespace: 'odeme-test', env: 'test' }),
        elle({ application: 'olc-ui', namespace: 'odeme-test', env: 'test' })
      ]);
    const trafik = (o: OzSatir) => ({ ...(OZ('x').trafik as OzSatir), ...o });
    sahte.ozet = () =>
      ozetYaniti([
        OZ('aktif-ui', { trafik: trafik({ ocp: OCP_ISTEK({ req7: 1234 }) }) }),
        OZ('atil-ui', {
          trafik: trafik({ ocp: OCP_ISTEK({ durum: 'yok', var: 0, yok: 1, req7: 0 }) })
        }),
        OZ('kismi-ui', {
          trafik: trafik({
            ocp: OCP_ISTEK({ durum: 'yok', var: 0, yok: 1, req7: 0, olculenGun: 3 })
          })
        }),
        OZ(
          'dyn-ui',
          { trafik: trafik({ istek: 'var', reqShown: 40, pencereGun: 7 }) },
          'odeme-test'
        ),
        OZ('dyn0-ui', { trafik: trafik({ istek: 'yok', pencereGun: 7 }) }, 'odeme-test'),
        OZ('olc-ui', { trafik: trafik({ istek: 'olculemedi' }) }, 'odeme-test')
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(6));
    const ist = (app: string) => hucre(satirOf(container, app), 'istek');
    await waitFor(() => expect(ist('aktif-ui').textContent).toBe('1.234'));
    expect(ist('atil-ui').textContent).toBe('0');
    // 7 günden kısa pencere: düz "0" DEĞİL, kaç gün ölçüldüğüyle "0 (3 gün)" (kesik).
    expect(ist('kismi-ui').textContent).toBe('0 (3 gün)');
    expect(ist('kismi-ui').querySelector('.ng-olcum')).not.toBeNull();
    // Route metriği yoksa Dynatrace'e düşülmez (kullanıcı: "mutlaka OpenShift route metriğinden gelsin"):
    // Dynatrace 40 / 0 olsa da hücre ölçülemedi (kesik).
    for (const app of ['dyn-ui', 'dyn0-ui', 'olc-ui']) {
      expect(ist(app).textContent, app).toBe('ölçülemedi');
      expect(ist(app).querySelector('.ng-olcum'), app).not.toBeNull();
    }
    expect(container.querySelector('tbody')?.textContent).not.toMatch(/OpenShift|Dynatrace/);
    const sel = container.querySelector('select[title^="Atıl"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual([
      'istek: tümü',
      'route isteği yok (7g, ölçüldü) (1)',
      // Hücre ile aynı: Dynatrace'li dyn-ui da route isteği ölçülemedi sayılır (2026-12-08).
      'route isteği ölçülemedi (4)'
    ]);
    const adlar = () => satirlar(container).map((tr) => tr.querySelector('button')?.textContent);
    fireEvent.change(sel, { target: { value: 'sifir' } });
    expect(adlar()).toEqual(['atil-ui']);
    fireEvent.change(sel, { target: { value: 'olculemedi' } });
    expect(adlar()).toEqual(['kismi-ui', 'dyn-ui', 'dyn0-ui', 'olc-ui']);
  });

  it('Bağlantı deseni (2026-12-07): yalnız bağlantıyla "var" hücresi ve CSV istek kolonu deseni yazar', async () => {
    vi.mocked(downloadCsv).mockClear();
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'kul-ui' }),
        elle({ application: 'yok-ui' }),
        elle({ application: 'bel-ui' }),
        elle({ application: 'http-ui' })
      ]);
    const trafik = (o: OzSatir) => ({ ...(OZ('x').trafik as OzSatir), ...o });
    const desen = (d: string) => ({
      desen: d,
      route: 1,
      kullanim: d === 'kullanim' ? 1 : 0,
      yoklama: d === 'yoklama' ? 1 : 0,
      belirsiz: d === 'belirsiz' ? 1 : 0,
      olculemedi: 0,
      gun: 7,
      gunduzSaatlik: 9,
      geceSaatlik: 9,
      aktifMin: 24
    });
    const bagli = (d: string) =>
      trafik({ ocp: OCP_ISTEK({ req7: 0, baglanti: 1, altSinir: true, desen: desen(d) }) });
    sahte.ozet = () =>
      ozetYaniti([
        OZ('kul-ui', { trafik: bagli('kullanim') }),
        OZ('yok-ui', { trafik: bagli('yoklama') }),
        OZ('bel-ui', { trafik: bagli('belirsiz') }),
        OZ('http-ui', {
          trafik: trafik({ ocp: OCP_ISTEK({ req7: 77, desen: desen('yoklama') }) })
        })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    const ist = (app: string) => hucre(satirOf(container, app), 'istek');
    // 2026-12-08: kaynak etiketi ("OpenShift") yazılmaz; kaynak her zaman route metriği.
    await waitFor(() => expect(ist('kul-ui').textContent).toBe('var · kullanım deseni'));
    expect(ist('yok-ui').textContent).toBe('var · yoklama deseni?');
    expect(ist('bel-ui').textContent).toBe('var · desen belirsiz');
    expect(ist('http-ui').textContent).toBe('77');
    const csvDugme = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('CSV')
    );
    if (!csvDugme) {
      throw new Error('CSV düğmesi yok');
    }
    fireEvent.click(csvDugme);
    const [, baslik, satir] = vi.mocked(downloadCsv).mock.calls[0] as unknown as [
      string,
      string[],
      unknown[][]
    ];
    const [iApp, iIstek] = [baslik.indexOf('uygulama'), baslik.indexOf('istek_7g')];
    expect(iIstek).toBeGreaterThanOrEqual(0);
    expect(Object.fromEntries(satir.map((r) => [String(r[iApp]), r[iIstek]]))).toEqual({
      'kul-ui': 'var · kullanım deseni',
      'yok-ui': 'var · yoklama deseni?',
      'bel-ui': 'var · desen belirsiz',
      'http-ui': '77'
    });
  });

  it('Satır açılımı: PROD tanımının non-PROD karşılığı (I13; eşleşmezse "eşlenemedi"), hükümlerin nedenleri, sunucu Konfigürasyon’da açılır', async () => {
    const onOpen = vi.fn();
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'kart-ui', rp: 'tanimli', rpYol: ['dizin'], rpHost: '1/1' }),
        elle({ application: 'yalniz-ui' }),
        elle({ application: 'kart-ui', namespace: 'odeme-test', env: 'test' }),
        elle({ application: 'kart-ui', namespace: 'odeme-qa', env: 'qa' })
      ]);
    sahte.ozet = () =>
      ozetYaniti([
        OZ('kart-ui', {
          deploy: { durum: 'yok', seviye: 'uyari', filolar: {}, bulunduguFilolar: [] },
          onem: { puan: 64, sorunlar: ['s2'] }
        }),
        OZ('yalniz-ui'),
        OZ(
          'kart-ui',
          {
            npKurulum: NP_KURULUM(1),
            nginxKurulum: { durum: 'var', duzPaket: false, sebep: null }
          },
          'odeme-test'
        ),
        OZ(
          'kart-ui',
          {
            npKurulum: NP_KURULUM(0),
            nginxKurulum: { durum: 'yok', duzPaket: false, sebep: null }
          },
          'odeme-qa'
        )
      ]);
    sahte.rpTanim = () => [
      {
        host: 'ORNGXP40',
        env: 'PROD',
        rol: 'prod-yeni',
        servis: 'GLOMO',
        vhost: 'kart-ui-odeme-prod',
        location: 'odeme-prod/kart-ui',
        yol: 'dizin',
        status: 'OK',
        esles: 'kesin',
        trafik: null
      },
      {
        host: 'ORRVPP01',
        env: 'PROD',
        rol: 'prod-eski',
        servis: 'GLOMO',
        vhost: 'GLOMO-PROD',
        location: '/kart-ui/',
        yol: 'proxy',
        status: 'OK',
        esles: 'kesin',
        trafik: null
      }
    ];
    const { container } = render(<NginxSpaDiscovery onOpen={onOpen} />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(4));
    const prod = satirlar(container).find((tr) => hucre(tr, 'ortam').textContent === 'prod');
    if (!prod) {
      throw new Error('PROD satırı yok');
    }
    await waitFor(() => expect(hucre(prod, 'ekip').textContent).toBe('bilinmiyor'));
    fireEvent.click(prod);
    const np = container.querySelector('tr.ng-ayrinti [data-alan="np"]') as HTMLElement;
    expect(
      [...np.querySelectorAll('[data-np-ortam]')].map((x) => x.textContent?.replace(/\s+/g, ' '))
    ).toEqual(['TEST Nginx’te · Int 1/2 · Intra 0/1', 'QA Nginx’te yok']);
    // Neden cümleleri (eski Bulgular satır ayrıntısı): deploy hükmü.
    expect(container.querySelector('[data-neden="Deploy"]')?.textContent).toContain("Nginx'te yok");
    // RP tanımındaki sunucu adı Konfigürasyon'da açılır (satırı kapatmaz): dizin tanımında uygulamasıyla,
    // proxy_pass tanımında yalnız sunucu.
    const sunucu = (host: string) =>
      waitFor(() => {
        const b = [...container.querySelectorAll('tr.ng-ayrinti button')].find(
          (x) => x.textContent === host
        );
        if (!b) {
          throw new Error('sunucu düğmesi yok');
        }
        return b as HTMLButtonElement;
      });
    fireEvent.click(await sunucu('ORNGXP40'));
    expect(onOpen).toHaveBeenLastCalledWith('ORNGXP40', 'odeme-prod', 'kart-ui');
    fireEvent.click(await sunucu('ORRVPP01'));
    expect(onOpen).toHaveBeenLastCalledWith('ORRVPP01', undefined, undefined);
    expect(container.querySelector('tr.ng-ayrinti')).not.toBeNull();
    // Eşleşmeyen PROD uygulaması: "eşlenemedi" (non-PROD'da yok DENMEZ).
    ac(container, 'yalniz-ui');
    expect(container.querySelector('tr.ng-ayrinti [data-alan="np"]')?.textContent).toBe(
      'eşlenemedi'
    );
    // Non-PROD satırında karşılık sorulmaz.
    const test = satirlar(container).find((tr) => hucre(tr, 'ortam').textContent === 'test');
    fireEvent.click(test as HTMLElement);
    expect(container.querySelector('tr.ng-ayrinti [data-alan="np"]')).toBeNull();
  });

  it('CSV önce tablonun sütunlarını (2026-12-08 sırası), sonra Nginx servisleri, sorunlar, non-PROD karşılığı ve açılımın ayrıntılarını yazar; ölçülemeyen boş değil kod', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'iki-ui', kapsamDurum: 'tam', kapsamVar: 4, kapsamToplam: 4 }),
        elle({ application: 'ozetsiz-ui' }),
        elle({ application: 'iki-ui', namespace: 'odeme-test', env: 'test' })
      ]);
    sahte.servis = SERVIS_ENV;
    sahte.ozet = () =>
      ozetYaniti([
        OZ('iki-ui', {
          ocpSurum: OCP({ durum: 'nginx-geride', ocpEtiket: '1.2.5', ocpEtiketleri: ['1.2.5'] }),
          trafik: { ...(OZ('x').trafik as OzSatir), ocp: OCP_ISTEK({ req7: 7 }) },
          ekip: {
            durum: 'var',
            gruplar: ['ODEME'],
            kaynaklar: ['NAMESPACE'],
            namespaceSahibi: true,
            sebep: null
          },
          onem: { puan: 4, sorunlar: ['s9'] }
        }),
        OZ(
          'iki-ui',
          {
            npKurulum: NP_KURULUM(1),
            nginxKurulum: { durum: 'var', duzPaket: false, sebep: null }
          },
          'odeme-test'
        )
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    // Servis envanteri ve özet gelsin (CSV nginx kolonu servis başına).
    await waitFor(() =>
      expect(
        (container.querySelector('select[title^="Servis"]') as HTMLSelectElement).options
      ).toHaveLength(4)
    );
    await waitFor(() =>
      expect(hucre(satirOf(container, 'iki-ui'), 'ekip').textContent).toContain('ODEME')
    );
    vi.mocked(downloadCsv).mockClear();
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
    // Tablonun sütunları tablodaki sırayla; kaynak etiketi (istek_kaynagi) yok: istek yalnız route metriği.
    expect(baslik.slice(0, 20)).toEqual([
      'namespace',
      'uygulama',
      'ortam',
      'ag_sinifi',
      'istek_7g',
      'trafik_durumu',
      'trafik_istek',
      'trafik_baglanti',
      'nginx_surumu',
      'openshift_surumu',
      'surum_hukmu',
      'ekip',
      'rvp_durumu',
      'cors',
      'no_cache_js_files',
      'esitleme',
      'route_kapsami',
      'nginx',
      'sorunlar',
      'non_prod_karsiligi'
    ]);
    expect(baslik).not.toContain('istek_kaynagi');
    // Açılımın ayrıntıları da (eski CSV'nin kolonları) yerinde.
    for (const k of [
      'reverse_proxy',
      'rp_istegi',
      'dynatrace_istegi',
      'route_envanteri',
      'adresler'
    ]) {
      expect(baslik, k).toContain(k);
    }
    const csv = Object.fromEntries(satir.map((r) => [`${r[0]}|${r[1]}`, r.slice(2, 20)]));
    // Tablo hücreleri CSV ile aynı: CORS servis başına, NO_CACHE tek değer (dosya adı ipucunda).
    const ikiSatir = satirOf(container, 'iki-ui');
    const cors = hucre(ikiSatir, 'cors');
    expect(
      [...cors.querySelectorAll('[data-servis]')].map((x) => [
        x.getAttribute('data-servis'),
        x.textContent
      ])
    ).toEqual([
      ['GLOMO', 'GLOMO 1 origin'],
      ['OPENBANKING', 'OPENBANKING yok']
    ]);
    const nc = hucre(ikiSatir, 'noCache');
    expect(nc.textContent).toBe('var');
    expect(nc.querySelector('[title]')?.getAttribute('title')).toContain('main.js');
    expect(csv['odeme-prod|iki-ui']).toEqual([
      'prod',
      // Keşif satırında ağ sınıfı yok (kurgu): sınıflanmamış "olculemedi" (internet sayılmaz).
      'olculemedi',
      '7',
      // Route envanteri trafiği: kurgu özet satırında alan yok (eski sunucu) -> olculemedi, 0 DEĞİL.
      'olculemedi',
      'olculemedi',
      'olculemedi',
      '1.2.3',
      '1.2.5',
      'nginx-geride',
      'ODEME (namespace sahibi)',
      // RP: keşif satırında rp yok (kurgu) -> uygulanamaz, "—".
      '',
      // CORS servislerde farklı: servis başına; NO_CACHE iki serviste aynı: tek değer.
      'GLOMO: 1 origin; OPENBANKING: yok',
      'var',
      // Eşitle: kurguda Nginx kurulumu (deploy) ölçülmemiş: OpenShift farkı olsa da "fark yok" (boş) DENMEZ.
      'olculemedi',
      '4/4 Tam',
      'GLOMO: Tüm sunucularda eşit; OPENBANKING: 1 sunucuda farklı',
      'Nginx’te kurulu, route’tan hâlâ istek alıyor',
      'TEST: Nginx’te · Int 1/2 · Intra 0/1'
    ]);
    // Özette yok (PROD): ölçülemedi kodları, boş değil; non-PROD karşılığı eşlenemedi.
    expect(csv['odeme-prod|ozetsiz-ui']).toEqual([
      'prod',
      'olculemedi',
      'ölçülemedi',
      'olculemedi',
      'olculemedi',
      'olculemedi',
      'olculemedi',
      'olculemedi',
      'olculemedi',
      'ölçülemedi',
      '',
      // CORS / NO_CACHE: servis tanımı yok ve özette yok (Nginx kurulumu bilinmiyor) -> ölçülemedi ("—" DEĞİL).
      'ölçülemedi',
      'ölçülemedi',
      'olculemedi',
      'ölçülemedi',
      'ölçülemedi',
      'ölçülemedi',
      'eşlenemedi'
    ]);
    // Non-PROD: sürüm ve eşitleme kapsam dışı (0 / aynı DEĞİL), karşılık sorulmaz.
    expect(csv['odeme-test|iki-ui'].slice(6, 18)).toEqual([
      'kapsam-disi',
      'kapsam-disi',
      'kapsam-disi',
      'bilinmiyor',
      '',
      // CORS / NO_CACHE yalnız PROD Nginx filolarında okunur: "—".
      '—',
      '—',
      'kapsam-disi',
      'ölçülemedi',
      'Nginx’te · Int 1/2 · Intra 0/1',
      '',
      ''
    ]);
  });
});

// ── SADELEŞTİRİLMİŞ TABLO (2026-12-08) ───────────────────────────────────────────────────────
describe('NginxSpaDiscovery — RVP Durumu, Eşitle ve bayat sürüm (2026-12-08)', () => {
  const cizRol = (role: string | null) => {
    const deger = { user: role ? { username: 'u', role } : null } as unknown as ContextType<
      typeof AuthContext
    >;
    return render(
      <AuthContext.Provider value={deger}>
        <NginxSpaDiscovery />
      </AuthContext.Provider>
    );
  };
  /** PROD satırı, glomo filosunda iki sürüm (eşitleme gerekir). */
  const FARKLI = {
    deploy: {
      durum: 'tam',
      seviye: 'ok',
      bulunduguFilolar: ['glomo'],
      filolar: { glomo: { yok: 0 } }
    },
    surum: {
      durum: 'surum-farkli',
      filolar: {
        glomo: {
          varyantlar: [
            { version: '1.2.3', sayi: 2 },
            { version: '1.2.4', sayi: 1 }
          ]
        }
      }
    }
  };
  const ESIT = {
    deploy: { ...FARKLI.deploy },
    surum: { durum: 'ayni', filolar: { glomo: { varyantlar: [{ version: '1.2.3', sayi: 3 }] } } }
  };

  it('RVP Durumu: her servis okunur adıyla ve kendi isteğiyle; tanımlı değil / ölçülemedi / intranet "—" / çelişki ayrı', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({
          application: 'iki-ui',
          rp: 'tanimli',
          rpServis: ['GLOMO', 'GLOMO-OPENBANKING'],
          rpServisIstek: [
            { servis: 'GLOMO', durum: 'var', req7: 1234 },
            { servis: 'GLOMO-OPENBANKING', durum: 'kismi' }
          ]
        }),
        elle({
          application: 'eski-ui',
          rp: 'tanimli',
          rpServis: ['GLOMO', 'OPENBANKING'],
          rpIstek: 'var',
          rpReq7: 9
        }),
        elle({ application: 'yok-ui', rp: 'tanimsiz' }),
        elle({ application: 'olc-ui', rp: 'olculemedi' }),
        elle({ application: 'ic-ui', rp: 'uygulanamaz' }),
        elle({
          application: 'cel-ui',
          rp: 'uygulanamaz',
          agCelisme: true,
          rpCelismeServis: ['NONGLOMO'],
          rpYer: [{ servis: 'NONGLOMO', env: 'PROD', yer: '/cel-ui/', durum: 'var', req7: 233 }]
        })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(6));
    const rvp = (app: string) =>
      hucre(satirOf(container, app), 'rvp').querySelector('[data-testid="rvp"]') as HTMLElement;
    const servisler = (app: string) =>
      [...rvp(app).querySelectorAll('[data-servis]')].map((x) => x.textContent);
    expect(servisler('iki-ui')).toEqual([
      'Glomo istek var · 1.234',
      'Glomo Openbanking istek görülmedi (kısmi)'
    ]);
    // Kısmi "istek yok" DEMEZ: kesik çerçeve.
    expect(
      rvp('iki-ui').querySelector('[data-servis="GLOMO-OPENBANKING"] .ng-olcum')
    ).not.toBeNull();
    // Eski sunucu yanıtı (servis başına istek yok) iki servisli: istek servise bölünemez, ölçülemedi.
    expect(servisler('eski-ui')).toEqual(['Glomo ölçülemedi', 'Openbanking ölçülemedi']);
    expect(rvp('yok-ui').textContent).toBe('tanımlı değil');
    expect(rvp('yok-ui').querySelector('.pf-label--red')).not.toBeNull();
    expect(rvp('olc-ui').textContent).toBe('ölçülemedi');
    expect(rvp('olc-ui').textContent).not.toContain('tanımlı değil');
    expect(rvp('ic-ui').textContent).toBe('—');
    // Location (2026-12-08): çelişkili intranet uygulamanın RP location'ı ve isteği servis satırının altında.
    expect(servisler('cel-ui')).toEqual(['Nonglomo çelişki/cel-ui/ istek var · 233']);
    expect(
      [...rvp('cel-ui').querySelectorAll('[data-testid="rvp-yer"]')].map((x) => x.textContent)
    ).toEqual(['/cel-ui/ istek var · 233']);
    expect(rvp('iki-ui').querySelectorAll('[data-testid="rvp-yer"]')).toHaveLength(0);
  });

  it('Eşitle: Admin fark varken düğme (satırı açmaz, pencere açar); Admin değilse "fark var"; fark yoksa "—"; non-PROD kapsam dışı; özette yok ölçülemedi', async () => {
    sahte.govde = () =>
      govdeElle([
        elle({ application: 'fark-ui' }),
        elle({ application: 'esit-ui' }),
        elle({ application: 'ozetsiz-ui' }),
        elle({ application: 'test-ui', namespace: 'odeme-test', env: 'test' })
      ]);
    sahte.ozet = () =>
      ozetYaniti([OZ('fark-ui', FARKLI), OZ('esit-ui', ESIT), OZ('test-ui', {}, 'odeme-test')]);
    const r1 = cizRol('User');
    const c1 = r1.container;
    await waitFor(() => expect(satirlar(c1)).toHaveLength(4));
    const es = (c: HTMLElement, app: string) => hucre(satirOf(c, app), 'esitle');
    await waitFor(() => expect(es(c1, 'fark-ui').textContent).toBe('fark var'));
    expect(c1.querySelector('[data-testid="esitle-dugmesi"]')).toBeNull();
    expect(es(c1, 'esit-ui').textContent).toBe('—');
    expect(es(c1, 'test-ui').textContent).toBe('kapsam dışı');
    expect(es(c1, 'ozetsiz-ui').textContent).toBe('ölçülemedi');
    expect(es(c1, 'ozetsiz-ui').querySelector('.ng-olcum')).not.toBeNull();
    r1.unmount();
    const r2 = cizRol('Admin');
    const c2 = r2.container;
    await waitFor(() => expect(satirlar(c2)).toHaveLength(4));
    const dugme = await waitFor(() => {
      const b = es(c2, 'fark-ui').querySelector('[data-testid="esitle-dugmesi"]');
      if (!b) {
        throw new Error('Eşitle düğmesi yok');
      }
      return b as HTMLButtonElement;
    });
    // Yalnız fark olan satırda düğme.
    expect(c2.querySelectorAll('[data-testid="esitle-dugmesi"]')).toHaveLength(1);
    fireEvent.click(dugme);
    // Tıklama satırı açmaz (satır açılımı yok), eşitleme penceresi açılır.
    expect(c2.querySelector('tr.ng-ayrinti')).toBeNull();
    await waitFor(() =>
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
        'Eşitle · fark-ui'
      )
    );
  });

  it('Sürüm: Nginx dökümü bayatsa son bilinen sürüm "(bayat)" ekiyle, hüküm aynı / farklı DEĞİL', async () => {
    sahte.govde = () => govdeElle([elle({ application: 'bayat-ui' })]);
    sahte.ozet = () =>
      ozetYaniti([
        OZ('bayat-ui', {
          ocpSurum: OCP({
            durum: 'olculemedi',
            sebep: 'nginx-bayat',
            ocpEtiket: '1.2.5',
            ocpEtiketleri: ['1.2.5'],
            nginx: [{ version: '1.2.3', sayi: 3, karsilastirma: null }],
            nginxBayat: true
          } as unknown as Partial<NonNullable<SpaOzetSatir['ocpSurum']>>)
        })
      ]);
    const { container } = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    const sur = hucre(satirlar(container)[0], 'surum');
    await waitFor(() =>
      expect(sur.querySelector('[data-testid="surum-nginx"]')?.textContent).toBe('1.2.3 (bayat)')
    );
    expect(sur.querySelector('[data-testid="surum-ocp"]')?.textContent).toBe('1.2.5');
    expect(sur.textContent).not.toMatch(/aynı|farklı/);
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
    const dugme = () => container.querySelector('[data-testid="spa-olculemedi"]');
    // Tüm ortamlar: Test'teki ölçülemeyen satır sayılır.
    expect(dugme()?.textContent).toContain('+1 uygulamanın SPA olup olmadığı ölçülemedi');
    fireEvent.click(ortamDugmesi(container, /^Prod/));
    await waitFor(() => expect(satirlar(container)).toHaveLength(1));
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

  it('eşlenik eksik: reverse proxy hücresinde (açılım) "N sunucuda yok" rozeti, ipucunda sunucu; eşlenik tam satırda rozet yok', async () => {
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
    await waitFor(() => expect(satirlar(container)).toHaveLength(3));
    const rozet = (app: string) =>
      alan(container, app, 'rp').querySelector('[data-testid="rp-eslenik"]');
    expect(rozet('es-eksik-ui')?.textContent).toBe('1 sunucuda yok');
    expect(ipucu(alan(container, 'es-eksik-ui', 'rp'))).toContain(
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
    await waitFor(() => expect(satirlar(r1.container)).toHaveLength(1));
    expect(bant(r1.container)?.textContent).toBe(
      "networkDomain okunamadı (tablo yok) — Ağ sınıfı route TLS tipinden (yedek); route'u olmayanlar ölçülemedi (Diğer)."
    );
    r1.unmount();

    sahte.govde = govde('zaman aşımı', 'kalici');
    const r2 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r2.container)).toHaveLength(1));
    expect(bant(r2.container)?.textContent).toBe(
      'networkDomain okunamadı (zaman aşımı) — Ağ sınıfı ölçülemedi (Diğer); internet ya da intranet sayılmadı.'
    );
    r2.unmount();

    sahte.govde = govde(null, 'kalici');
    const r3 = render(<NginxSpaDiscovery />);
    await waitFor(() => expect(satirlar(r3.container)).toHaveLength(1));
    expect(bant(r3.container)).toBeNull();
  });
});
