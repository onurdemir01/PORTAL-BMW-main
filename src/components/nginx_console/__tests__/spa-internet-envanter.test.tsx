// spa-internet-envanter.test.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Internet (SpaInternetEnvanter,
// 2026-12-02 ADIM D).
//
//   IE1 servis sayfaları veriden: filo sekmeleri Glomo / Non-Glomo; servis sekmeleri yanıttaki servis anahtarları
//       (özel kova okunur adla); satır = her location (iki location'lı uygulama iki satır)
//   IE2 Sürüm: eşitse tek sürüm (onay); farklıysa sunucu:sürüm listesi, çoğunluktan farklı olan vurgulu
//   IE3 Eşitlik: "Tüm sunucularda eşit" / "N sunucuda farklı"; ölçülemeyen sunucu varken "eşit" yazmaz
//   IE4 CORS: Tüm originler (*) / N origin / yok / sunucularda farklı / ölçülemedi; NO_CACHE var / yok / ölçülemedi
//   IE5 OpenShift ve İstek özetten: istek sayısı, kısmi ("0" değil), ölçülemedi; özet okunamazsa bu iki sütun
//       ölçülemedi, tablo yine görünür
//   IE6 kapsam notu (non-PROD sayı yazılmaz); sunucusu olmayan filo "tanımlı değil"; ölçülemeyen sunucu notu
//   IE7 saf yardımcılar: istekKarari / esitlikKarari / ozetSatiriBul
//   IE8 doğrulama bulguları (2026-12-02): ölçülemeyen sunucu varken Sürüm tek sürüm / "hepsinde aynı" yazmaz;
//       eski .gz/.br ölçülmüş farktır (ölçülemedi değil); alt sınır istek "≥ N"; aynı uygulamanın ikinci satırı
//       isteği tekrar etmez; CORS map var ama vhost başlık göndermiyor / servise bağlanamayan tanım
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import SpaInternetEnvanter from '@/components/nginx_console/SpaInternetEnvanter';
import * as I from '@/components/nginx_console/spaInternetEnvanterSaf';
import type { NcServisHucre, NcServisSatiri, SpaOzetSatir } from '@/api/nginxConsoleApi';

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const HOSTLAR = ['ORNGXP40', 'ORNGXP41'];
const hucre = (o: Partial<NcServisHucre> = {}): NcServisHucre => ({
  tanim: 'var',
  location: '/app-a/',
  imza: 'ORNEK|/app-a/|x.conf',
  paket: 'var',
  version: '1.0.0-1-prod',
  versionZamani: null,
  ...o,
});
const satir = (o: Partial<NcServisSatiri> & { key: string }): NcServisSatiri => {
  const [ns, app] = o.key.split('/');
  return {
    ns,
    app,
    hucreler: { ORNGXP40: hucre(), ORNGXP41: hucre() },
    tanimDurumu: 'esit',
    tanimEksik: [],
    surumDurumu: 'ayni',
    surumKismi: false,
    fark: [],
    cogunlukSurum: '1.0.0-1-prod',
    varyantlar: [{ version: '1.0.0-1-prod', hosts: HOSTLAR }],
    networkDomain: {
      deger: 'internet',
      durum: 'var',
      varsayilan: false,
      eksikCluster: 0,
      eslesme: 'dogrudan',
      namespace: ns,
      bayat: false,
      okumaZamani: null,
    },
    uygunluk: 'uygun',
    uygunlukSebep: null,
    kismi: false,
    cors: {
      durum: 'liste',
      origins: ['a\\.ornek\\.invalid', 'b\\.ornek\\.invalid'],
      olculemeyen: [],
    },
    noCache: { durum: 'var', dosyalar: ['main'], olculemeyen: [] },
    ...o,
  };
};

const ESIT = satir({ key: 'ns-prod/app-a' });
const FARKLI = satir({
  key: 'ns-prod/app-b',
  hucreler: {
    ORNGXP40: hucre({ location: '/app-b/, /app-b2/', imza: 'b' }),
    ORNGXP41: hucre({ location: '/app-b/, /app-b2/', imza: 'b', version: '0.9.0-1-prod' }),
  },
  surumDurumu: 'farkli',
  fark: ['version'],
  varyantlar: [
    { version: '1.0.0-1-prod', hosts: ['ORNGXP40'] },
    { version: '0.9.0-1-prod', hosts: ['ORNGXP41'] },
  ],
  cors: { durum: 'tum', origins: [], olculemeyen: [] },
  noCache: { durum: 'yok', olculemeyen: [] },
});
const OLCULEMEDI = satir({
  key: 'ns-prod/app-c',
  hucreler: {
    ORNGXP40: hucre({ location: '/app-c/', imza: 'c' }),
    ORNGXP41: hucre({
      tanim: 'olculemedi',
      paket: 'olculemedi',
      version: null,
      location: undefined,
    }),
  },
  tanimDurumu: 'olculemedi',
  surumDurumu: 'olculemedi',
  varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }],
  cors: { durum: 'olculemedi', olculemeyen: ['ORNGXP41'] },
  noCache: { durum: 'olculemedi', olculemeyen: ['ORNGXP41'] },
});

const sunucu = (host: string, durum = 'olculdu', neden: string | null = null) => ({
  host,
  durum,
  neden,
  seenAt: null,
  servisler: [],
  kirikInclude: [],
});
const servis = (ad: string, uygulamalar: NcServisSatiri[]) => ({
  servis: ad,
  hukum: 'farkli',
  servisYok: [],
  sayac: {
    uygulama: uygulamalar.length,
    tanimEksik: 0,
    tanimFarkli: 0,
    surumFarkli: 0,
    ndIhlal: 0,
    ndBilinmiyor: 0,
  },
  uygulamalar,
});
const SERVIS_YANITI = {
  ok: true,
  generatedAt: '2026-12-02T10:00:00Z',
  nd: { sonKosu: null, kesildi: false, okunamadi: null },
  filolar: [
    {
      id: 'glomo',
      label: 'Glomo',
      hosts: HOSTLAR,
      sunucular: [sunucu('ORNGXP40'), sunucu('ORNGXP41')],
      uyarilar: [],
      servisler: [
        servis('ORNEK', [ESIT, FARKLI, OLCULEMEDI]),
        servis('@host', [satir({ key: 'h-prod/app-h' })]),
      ],
    },
    {
      id: 'nonglomo',
      label: 'Non-Glomo',
      hosts: [],
      sunucular: [],
      uyarilar: [],
      servisler: [],
    },
    {
      id: 'intranet',
      label: 'Intranet',
      hosts: ['ORNGXP50'],
      sunucular: [],
      uyarilar: [],
      servisler: [servis('ICERI', [])],
    },
  ],
};

const ozetSatiri = (
  ns: string,
  app: string,
  trafik: Partial<SpaOzetSatir['trafik']>,
  etiket = '1.0.0-1-prod',
) =>
  ({
    anahtar: `${ns}|${app}`,
    ortam: 'prod',
    namespace: ns,
    uygulama: app,
    surum: null,
    ocpSurum: {
      durum: 'esit',
      sebep: null,
      ocpEtiket: etiket,
      ocpEtiketleri: [etiket],
      eksikCluster: 0,
      kismi: false,
      bayat: false,
      nginx: [],
      clusterlar: [],
    },
    trafik: { rp: 'tanimli', rpIstek: 'var', rpReq7: 1234, ...trafik },
  }) as unknown as SpaOzetSatir;

const OZET_YANITI = {
  ok: true,
  veriSagligi: {},
  satirlar: [
    ozetSatiri('ns-prod', 'app-a', { rpIstek: 'var', rpReq7: 1234 }),
    ozetSatiri('ns-prod', 'app-b', { rpIstek: 'kismi', rpReq7: 0 }),
    ozetSatiri('ns-prod', 'app-c', { rpIstek: 'olculemedi', rpReq7: null }),
  ],
};

let ozetHata = false;
beforeEach(() => {
  ozetHata = false;
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string) => {
      if (String(u).includes('/spa-discovery/envanter/servis')) return yanit(SERVIS_YANITI);
      if (String(u).includes('/spa-discovery/envanter/ozet'))
        return ozetHata ? yanit({ ok: false, message: 'taklit' }, 500) : yanit(OZET_YANITI);
      return yanit({ ok: true });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const satirlar = () => screen.getAllByTestId('internet-satir');
const satirOf = (app: string, location: string) =>
  satirlar().find(
    (r) =>
      r.textContent?.includes(app) && within(r).getAllByRole('cell')[0].textContent === location,
  ) as HTMLElement;

describe('Nginx filoları › Internet', () => {
  it('IE1 servis sayfaları veriden; satır her location; intranet filosu yok', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findByTestId('internet-envanter');
    const filo = screen.getByRole('tablist', { name: 'Internet filosu' });
    expect(
      within(filo)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Glomo', 'Non-Glomo']);
    const sv = screen.getByRole('tablist', { name: 'Servis' });
    expect(
      within(sv)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['ORNEK 3', "Kendi vhost'u 1"]);
    expect(screen.queryByText(/ICERI/)).toBeNull();
    await screen.findAllByTestId('internet-satir');
    // app-b iki location: iki satir; toplam 4 satir
    expect(satirlar()).toHaveLength(4);
    expect(satirOf('app-b', '/app-b2/')).toBeTruthy();
    fireEvent.click(within(sv).getByRole('tab', { name: /Kendi vhost/ }));
    expect(await screen.findByTestId('internet-sayfa-glomo:@host')).toBeTruthy();
  });

  it('IE2 + IE3 sürüm ve eşitlik', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    expect(within(a).getByTestId('surum').textContent).toBe('1.0.0-1-prod');
    expect(within(a).getByTestId('esitlik').textContent).toBe('Tüm sunucularda eşit');
    const b = satirOf('app-b', '/app-b/');
    const sb = within(b).getByTestId('surum');
    expect(sb.textContent).toContain('ORNGXP40: 1.0.0-1-prod');
    expect(sb.textContent).toContain('ORNGXP41: 0.9.0-1-prod');
    expect(sb.querySelectorAll('[data-farkli]')).toHaveLength(1);
    expect(within(b).getByTestId('esitlik').textContent).toBe('1 sunucuda farklı');
    const c = satirOf('app-c', '/app-c/');
    expect(within(c).getByTestId('esitlik').textContent).toBe('ölçülemedi');
    expect(within(c).getByTestId('surum').textContent).toContain('ORNGXP41: ölçülemedi');
  });

  it('IE4 CORS ve NO_CACHE', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    expect(within(a).getByTestId('cors').textContent).toBe('2 origin');
    expect(within(a).getByTestId('nocache').textContent).toBe('var');
    const b = satirOf('app-b', '/app-b/');
    expect(within(b).getByTestId('cors').textContent).toBe('Tüm originler (*)');
    expect(within(b).getByTestId('nocache').textContent).toBe('yok');
    const c = satirOf('app-c', '/app-c/');
    expect(within(c).getByTestId('cors').textContent).toBe('ölçülemedi');
    expect(within(c).getByTestId('nocache').textContent).toBe('ölçülemedi');
    expect(
      I.corsKarari({
        durum: 'farkli',
        olculemeyen: [],
        sunucular: { H1: { durum: 'tum' }, H2: { durum: 'yok' } },
      }).metin,
    ).toBe('sunucularda farklı');
    expect(I.corsKarari({ durum: 'bos', olculemeyen: [] }).metin).toBe('yok');
    expect(I.corsKarari(undefined).metin).toBe('ölçülemedi');
    expect(I.noCacheKarari(undefined).metin).toBe('ölçülemedi');
  });

  it('IE5 OpenShift ve istek özetten; özet okunamazsa ölçülemedi', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    await within(a).findByText('1.234');
    expect(within(a).getByTestId('ocp').textContent).toContain('1.0.0-1-prod');
    expect(within(satirOf('app-b', '/app-b/')).getByTestId('istek').textContent).toBe('kısmi');
    expect(within(satirOf('app-c', '/app-c/')).getByTestId('istek').textContent).toBe('ölçülemedi');
  });

  it('IE5b özet okunamadı: OpenShift ve istek ölçülemedi, tablo görünür', async () => {
    ozetHata = true;
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    await within(a).findAllByText('ölçülemedi');
    expect(within(a).getByTestId('istek').textContent).toBe('ölçülemedi');
    expect(within(a).getByTestId('ocp').textContent).toBe('ölçülemedi');
    expect(within(a).getByTestId('istek').textContent).not.toBe('0');
  });

  it('IE6 kapsam notu; sunucusuz filo tanımlı değil; ölçülemeyen sunucu notu', async () => {
    const yedek = SERVIS_YANITI.filolar[0].sunucular;
    SERVIS_YANITI.filolar[0].sunucular = [
      sunucu('ORNGXP40'),
      sunucu('ORNGXP41', 'bayat', 'döküm eski'),
    ];
    try {
      render(<SpaInternetEnvanter />);
      expect((await screen.findByTestId('internet-kapsam')).textContent).toContain('kapsam dışı');
      expect(screen.getByTestId('internet-olculemeyen').textContent).toContain('ORNGXP41');
      fireEvent.click(screen.getByRole('tab', { name: 'Non-Glomo' }));
      expect(await screen.findByText('Filo tanımlı değil')).toBeTruthy();
      expect(screen.queryAllByTestId('internet-satir')).toHaveLength(0);
    } finally {
      SERVIS_YANITI.filolar[0].sunucular = yedek;
    }
  });

  it('IE7 saf yardımcılar', () => {
    const harita = new Map<string, SpaOzetSatir>([
      ['ns-prod|app-x', ozetSatiri('ns-prod', 'app-x', { rpIstek: 'yok', rpReq7: 0 })],
    ]);
    // Nginx dizini ns'siz '-prod': ns + '-prod' adayı
    const r = satir({ key: 'ns/app-x' });
    r.networkDomain.namespace = null;
    expect(I.ozetSatiriBul(r, harita)?.uygulama).toBe('app-x');
    expect(I.istekKarari({ durum: 'satir', satir: harita.get('ns-prod|app-x')! }).metin).toBe('0');
    expect(I.istekKarari({ durum: 'satir-yok' }).metin).toBe('ölçülemedi');
    expect(I.istekKarari({ durum: 'hata', sebep: 'x' }).metin).toBe('ölçülemedi');
    const uyg = ozetSatiri('a', 'b', { rpIstek: 'uygulanamaz', rpReq7: null });
    expect(I.istekKarari({ durum: 'satir', satir: uyg }).metin).toBe('kapsam dışı');
    // tanımı bir sunucuda yok: farklı (eşit ya da ölçülemedi değil)
    const yok = satir({
      key: 'ns-prod/app-y',
      hucreler: { ORNGXP40: hucre(), ORNGXP41: hucre({ tanim: 'yok', location: undefined }) },
      tanimDurumu: 'eksik',
    });
    expect(I.esitlikKarari(yok, HOSTLAR).metin).toBe('1 sunucuda farklı');
    expect(I.servisAdi('?')).toBe('Servise bağlanamayan');
  });

  it('IE8a kısmi ölçüm: Sürüm tek sürüm ve "hepsinde aynı" yazmaz', () => {
    const r = satir({
      key: 'ns-prod/app-k',
      hucreler: {
        ORNGXP40: hucre(),
        ORNGXP41: hucre({ tanim: 'olculemedi', paket: 'olculemedi', version: null }),
      },
      surumDurumu: 'ayni',
      surumKismi: true,
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }],
    });
    const k = I.surumKarari(r, HOSTLAR);
    expect(k.tek).toBeNull();
    expect(k.ipucu).not.toContain('hepsinde aynı');
    expect(k.liste.map((x) => [x.host, x.metin, x.olcum, x.farkli])).toEqual([
      ['ORNGXP40', '1.0.0-1-prod', false, false],
      ['ORNGXP41', 'ölçülemedi', true, false],
    ]);
    expect(I.esitlikKarari(r, HOSTLAR).metin).toBe('ölçülemedi');
    // surumKismi bayrağı tek başına da yeter (hücreler tam görünse bile).
    expect(I.surumKarari({ ...ESIT, surumKismi: true }, HOSTLAR).tek).toBeNull();
    expect(I.surumKarari(ESIT, HOSTLAR).tek).toBe('1.0.0-1-prod');
    // Bayrak düşük olsa da bir sunucunun paketi okunamadıysa ya da çoğunluk varyantında değilse tek sürüm yok.
    const okunamadi = satir({
      key: 'ns-prod/app-o',
      hucreler: { ORNGXP40: hucre(), ORNGXP41: hucre({ paket: 'okunamadi' }) },
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }],
    });
    expect(I.surumKarari(okunamadi, HOSTLAR).tek).toBeNull();
  });

  it('IE8b eski .gz/.br ölçülmüş farktır: ölçülemedi denmez, sunucu adı yazılır', () => {
    const r = satir({
      key: 'ns-prod/app-s',
      surumDurumu: 'farkli',
      fark: ['sikistirma'],
      sikistirmaBayat: ['ORNGXP41'],
    });
    const e = I.esitlikKarari(r, HOSTLAR);
    expect([e.metin, e.ton, e.olcum]).toEqual(['1 sunucuda sıkıştırma eski', 'kotu', false]);
    expect(e.ipucu).toContain('ORNGXP41');
    const k = I.surumKarari(r, HOSTLAR);
    expect(k.tek).toBeNull();
    expect(k.liste.find((x) => x.host === 'ORNGXP41')).toMatchObject({
      farkli: true,
      metin: '1.0.0-1-prod (sıkıştırma eski)',
    });
    expect(k.ipucu).toContain('.gz/.br');
    // Ölçülmüş başka fark (sunucu adı çıkmayan): yine ölçülemedi değil.
    expect(I.esitlikKarari({ ...r, sikistirmaBayat: [], fark: [] }, HOSTLAR).metin).toBe('farklı');
  });

  it('IE8c istek alt sınırsa "≥ N"; tam ölçümde düz sayı', () => {
    const k = (t: Partial<SpaOzetSatir['trafik']>) =>
      I.istekKarari({ durum: 'satir', satir: ozetSatiri('a', 'b', { rpReq7: 5, ...t }) });
    expect(k({ rpPencereSa: 168, rpOlcum: '2/2', rpIstekNeden: [] }).metin).toBe('5');
    expect(k({}).metin).toBe('5');
    for (const t of [
      { rpPencereSa: 48 },
      { rpOlcum: '1/2' },
      { rpIstekNeden: ['host-taranmadi' as const] },
    ]) {
      const x = k(t);
      expect([x.metin, x.ton]).toEqual(['≥ 5', 'uyari']);
      expect(x.ipucu).toContain('alt sınır');
    }
  });

  it('IE8d aynı uygulamanın ikinci location satırı isteği tekrar etmez', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    await within(satirOf('app-a', '/app-a/')).findByText('1.234');
    expect(within(satirOf('app-b', '/app-b/')).getByTestId('istek').textContent).toBe('kısmi');
    expect(within(satirOf('app-b', '/app-b2/')).getByTestId('istek').textContent).toBe(
      'aynı uygulama',
    );
  });

  it('IE8e CORS: map var ama vhost başlık göndermiyor; servise bağlanamayan tanım ölçülemedi', () => {
    const y = I.corsKarari({ durum: 'yok', neden: 'baslik-yok', olculemeyen: [] });
    expect(y.metin).toBe('yok');
    expect(y.ipucu).toContain('başlığı göndermiyor');
    const kapsam = I.corsKarari({ durum: 'olculemedi', neden: 'kapsam-yok', olculemeyen: [] });
    expect(kapsam.metin).toBe('ölçülemedi');
    expect(kapsam.ipucu).toContain("servis vhost'una bağlanamadı");
    expect(
      I.noCacheKarari({ durum: 'olculemedi', neden: 'kapsam-yok', olculemeyen: [] }).ipucu,
    ).toContain("servis vhost'una bağlanamadı");
  });
});
