// spa-ozet-matris.test.tsx — SPA Uygulamaları › Özet: oranlar, tıklanır liste, barlar, cluster route kartları ve
// ortam matrisi (2026-12-04, kullanıcı kararı P2 / Q5; I5, I6, I12, I20, I22, I25, I35, I36).
//
//   OM1 oran ve renk: Nginx'te oranı ölçülen SPA üzerinden; >= %90 iyi, >= %60 uyarı, altı kritik; ölçülemedi
//       taralı ("%0" yazılmaz); ortam adının altında SPA payı (I12)
//   OM2 tıklanır liste (I20): "N Nginx'te değil" / "ölçülemedi" o ortam + sınıfın uygulamalarını AYRI listeler
//       (non-PROD dahil), ekip EkipKaynak ile (namespace sahibi işaretli, okunamadı ≠ bilinmiyor); "Ekipleri kopyala"
//       grup adlarını panoya yazar; sayı ile liste aynı kural (yalnız SPA satırları); RP listesinde "Durum" RP kararı
//   OM3 barlar: OpenShift SPA payı, Internet Nginx'te + I22 "X/N internet SPA reverse proxy servisinde" ve servis
//       kırılımı (servise tıklayınca liste), Intranet tam / yarım / hiç; olmayan metrik (çalışıyor, IP) yok;
//       route'suz tıklanır; Route'lar ortam satırı namespace ekinden (DEV ve TEST aynı cluster'ı paylaşır), oran
//       ölçülen route üzerinden
//   OM4 cluster route kartları: N route, kaçı SPA, % (ölçülen üzerinden); paylaşılan cluster iki ortamı yazar;
//       taranmayan cluster SPA sayısı yazmaz; karta tıklayınca SPA olmayan ve ölçülemeyen route'lar ayrı; okunamazsa
//       "okunamadı"
//   OM5 ortam matrisi: H / A / C harfleri (büyük var, küçük yok, boş dizin küçük a, ölçülemedi gri), kutu tonu,
//       gösterge; PROD kutusu A'ya göre (H PROD'da ölçülmüyor); süzgeç isteğe gider; Intranet'te servis sekmesi yok;
//       sayfalama; hücre ayrıntısı Türkçe metinle (sunucu kodu ekrana çıkmaz); Yenile fresh=1'i yalnız kendi
//       isteğinde gönderir; CSV satır sınırında kesildiyse uyarı
//   OM6 saf yardımcılar: oranTonu eşikleri, nginxOrani paydası, harfGorunumu, kutuTonu, hucreCsv, listeSuz, kismiMi
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import SpaOzetGenel from '@/components/nginx_console/SpaOzetGenel';
import * as G from '@/components/nginx_console/spaOzetGenelSaf';
import type {
  SpaMatrisYanit,
  SpaOzetDagilim,
  SpaOzetDagilimOrtam,
  SpaOzetDagilimSayac,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';

const csvIndir = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadCsv: csvIndir }));

const json = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' }
    })
  );

const sayac = (o: Partial<SpaOzetDagilimSayac> = {}): SpaOzetDagilimSayac => {
  const s = {
    nginxte: 0,
    nginxteDegil: 0,
    olculemedi: 0,
    kapsamDisi: 0,
    kapsamDisiSebep: {},
    duzPaket: 0,
    kismi: 0,
    ...o
  };
  return { toplam: s.nginxte + s.nginxteDegil + s.olculemedi + s.kapsamDisi, ...s };
};

const ortam = (
  ad: SpaOzetDagilimOrtam['ortam'],
  o: Partial<SpaOzetDagilimOrtam> = {}
): SpaOzetDagilimOrtam => {
  const internet = o.internet === undefined ? sayac() : o.internet;
  const intranet = o.intranet === undefined ? sayac() : o.intranet;
  return {
    ortam: ad,
    kapsam: 'tam',
    kapsamSebep: null,
    beklenenCluster: 1,
    tarananCluster: 1,
    spa: (internet?.toplam ?? 0) + (intranet?.toplam ?? 0),
    sinifOlculemedi: 0,
    uygulama: 40,
    spaOlculemedi: 0,
    routesuz: 0,
    internetRp: null,
    ...o,
    internet,
    intranet
  };
};

const satir = (
  ortamAd: SpaOzetSatir['ortam'],
  uygulama: string,
  sinif: 'internet' | 'intranet',
  durum: 'var' | 'yok' | 'olculemedi' | 'kapsam-disi',
  o: Partial<SpaOzetSatir> = {}
): SpaOzetSatir =>
  ({
    anahtar: `${uygulama}-${ortamAd}|${uygulama}`,
    ortam: ortamAd,
    namespace: `${uygulama}-${ortamAd}`,
    uygulama,
    agSinifi: { deger: sinif, kaynak: 'nd', sebep: null },
    nginxKaniti: 'guclu',
    nginxKurulum: { durum, duzPaket: false, sebep: null },
    routeDurumu: 'var',
    deploy: null,
    npKurulum: null,
    ekip: {
      durum: 'var',
      gruplar: ['GT-ORNEK'],
      kaynaklar: ['SI51_AGILE'],
      namespaceSahibi: false,
      sebep: null
    },
    ...o
  }) as unknown as SpaOzetSatir;

const SATIRLAR: SpaOzetSatir[] = [
  satir('prod', 'odeme-ui', 'internet', 'yok', {
    ekip: {
      durum: 'var',
      gruplar: ['GT-ODEME'],
      kaynaklar: ['NAMESPACE'],
      namespaceSahibi: true,
      sebep: null
    },
    rpServis: { durum: 'tanimli', servisler: ['GLOMO'] }
  }),
  satir('prod', 'kart-ui', 'internet', 'yok', { rpServis: { durum: 'tanimsiz', servisler: [] } }),
  satir('prod', 'hesap-ui', 'internet', 'yok', {
    ekip: { durum: 'okunamadi', gruplar: [], kaynaklar: [], namespaceSahibi: false, sebep: null },
    rpServis: { durum: 'tanimli', servisler: ['WEBFORMS', 'GLOMO'] }
  }),
  satir('prod', 'bilgi-ui', 'internet', 'olculemedi'),
  satir('prod', 'kredi-ui', 'internet', 'var'),
  satir('prod', 'panel-ui', 'intranet', 'yok'),
  satir('test', 'odeme-ui', 'internet', 'yok'),
  // SPA olmayan satır (I12 paydası): dağılım saymaz, liste de getirmez.
  satir('prod', 'api-servis', 'internet', 'yok', { nginxKaniti: 'yok' }),
  satir('prod', 'rapor-ui', 'intranet', 'var', { routeDurumu: 'yok' })
];

const DAGILIM: SpaOzetDagilim = {
  ortamlar: [
    ortam('prod', {
      internet: sayac({ nginxte: 12, nginxteDegil: 3, olculemedi: 1 }),
      intranet: sayac({ nginxte: 40, kismi: 4, nginxteDegil: 1, kapsamDisi: 2 }),
      uygulama: 118,
      routesuz: 1,
      internetRp: {
        toplam: 16,
        tanimli: 10,
        tanimsiz: 4,
        kapsamDisi: 0,
        olculemedi: 2,
        servisler: { GLOMO: 8, WEBFORMS: 3 },
        servisAdiYok: 0,
        cokServis: 1
      }
    }),
    ortam('qa', { intranet: sayac({ olculemedi: 5 }) }),
    ortam('test', { internet: sayac({ nginxte: 9, nginxteDegil: 1 }) }),
    ortam('dev', { intranet: sayac({ nginxte: 1, nginxteDegil: 1 }) }),
    ortam('edu', {
      kapsam: 'kapsam-disi',
      kapsamSebep: 'kesif-kapsami-disi',
      spa: null,
      internet: null,
      intranet: null,
      sinifOlculemedi: null,
      uygulama: null
    })
  ],
  ust: {
    spa: 70,
    internet: 26,
    intranet: 44,
    sinifOlculemedi: 0,
    adKalibinaUyan: 60,
    adKalibinaUymayan: 10,
    spaOlculemedi: 0,
    ortamYok: 0
  }
};

const OZET = { ok: true, satirlar: SATIRLAR, veriSagligi: {}, dagilim: DAGILIM, okunamadi: {} };
const ROUTE = {
  ok: true,
  okunamadi: null,
  kesildi: false,
  kumeler: [
    {
      cluster: 'orocpprod1',
      ortamlar: ['prod'],
      routes: 200,
      spa: 150,
      spaDegil: 40,
      olculemedi: 10,
      ortamSayilari: { prod: { routes: 200, spa: 150, spaDegil: 40, olculemedi: 10 } },
      ortamEkiYok: 0,
      platform: 5,
      taranan: true,
      scanDate: '2026-12-03'
    },
    {
      cluster: 'orocpprod2',
      ortamlar: ['prod'],
      routes: 50,
      spa: null,
      spaDegil: null,
      olculemedi: 50,
      ortamSayilari: { prod: { routes: 50, spa: null, spaDegil: null, olculemedi: 50 } },
      ortamEkiYok: 0,
      platform: 0,
      taranan: false,
      scanDate: null
    },
    // DEV ve TEST aynı cluster'ı paylaşır (kurum ayarı): ortam sayısı namespace ekinden.
    {
      cluster: 'orocptest1',
      ortamlar: ['dev', 'test'],
      routes: 30,
      spa: 12,
      spaDegil: 14,
      olculemedi: 4,
      ortamSayilari: {
        dev: { routes: 10, spa: 5, spaDegil: 5, olculemedi: 0 },
        test: { routes: 16, spa: 7, spaDegil: 7, olculemedi: 2 }
      },
      ortamEkiYok: 4,
      platform: 0,
      taranan: true,
      scanDate: '2026-12-03'
    }
  ]
};
const MATRIS: SpaMatrisYanit = {
  ok: true,
  ortamlar: ['dev', 'test', 'qa', 'edu', 'prod'],
  okunamadi: { spa: null },
  dizin: { okunamadi: null, tabloYok: false, kesildi: false },
  tumToplam: 250,
  toplam: 250,
  sayfa: 1,
  boyut: 100,
  kesildi: false,
  servisler: [{ servis: 'GLOMO', toplam: 3, ortamlar: { prod: 2, test: 1 } }],
  satirlar: [
    {
      anahtar: 'kart|kart-ui',
      uygulama: 'kart-ui',
      nsTabani: 'kart',
      ekip: {
        durum: 'var',
        gruplar: ['GT-KART'],
        kaynaklar: ['SI51_AGILE'],
        namespaceSahibi: false,
        sebep: null
      },
      cakisan: [],
      ortamFarki: null,
      sorunlu: true,
      hucreler: {
        prod: {
          anahtar: 'kart-prod|kart-ui',
          namespace: 'kart-prod',
          sinif: 'intranet',
          durum: 'var',
          sebep: null,
          duzPaket: false,
          deploy: 'tam',
          servisler: [],
          rp: null,
          sorunlu: true,
          sunucular: [
            { host: 'ORNGXP50', filo: 'intranet', tarama: 'olculdu', h: null, a: true, c: true },
            { host: 'ORNGXP51', filo: 'intranet', tarama: 'olculdu', h: null, a: 'bos', c: true }
          ]
        },
        test: {
          anahtar: 'kart-test|kart-ui',
          namespace: 'kart-test',
          sinif: 'intranet',
          durum: 'yok',
          sebep: null,
          duzPaket: false,
          deploy: null,
          servisler: [],
          rp: null,
          sorunlu: true,
          sunucular: [
            { host: 'ORNGXT50', taraf: 'intranet', tarama: 'taze', h: true, a: false, c: false }
          ]
        }
      }
    }
  ]
};

let istekler: string[] = [];
function kur(
  o: { ozet?: unknown; route?: unknown; matris?: unknown; liste?: unknown; ayrinti?: unknown } = {}
) {
  istekler = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      istekler.push(String(url));
      const u = String(url);
      if (u.includes('/route-ozeti?cluster=')) {
        return json(o.liste ?? { ok: true, okunamadi: null, kesildi: false, routelar: [] });
      }
      if (u.includes('/route-ozeti')) {
        return json(o.route ?? ROUTE);
      }
      if (u.includes('/envanter/matris')) {
        return json(o.matris ?? MATRIS);
      }
      if (u.includes('/ozet/uygulama')) {
        return json(o.ayrinti ?? { ok: false, message: 'yok' }, 404);
      }
      return json(o.ozet ?? OZET);
    })
  );
}
const metin = (id: string) => screen.getByTestId(id).textContent || '';

describe('SPA Uygulamaları › Özet: oran, liste, barlar, route kartları, matris', () => {
  beforeEach(() => kur());
  afterEach(() => vi.unstubAllGlobals());

  it('OM1 oran ve renk; ölçülemedi taralı; SPA payı', async () => {
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    // PROD internet: 12 / (12 + 3) = %80 -> uyarı; ölçülemeyen paydaya girmez.
    const oran = screen.getByTestId('genel-prod-internet-nginx-oran');
    expect(oran.getAttribute('data-ton')).toBe('uyari');
    expect(oran.textContent).toBe('%80');
    expect(screen.getByTestId('genel-prod-intranet-nginx-oran').getAttribute('data-ton')).toBe(
      'iyi'
    );
    expect(screen.getByTestId('genel-dev-intranet-nginx-oran').getAttribute('data-ton')).toBe(
      'kritik'
    );
    // QA intranet: hepsi ölçülemedi -> taralı, "%0" yazmaz.
    const qa = screen.getByTestId('genel-qa-intranet-nginx-oran');
    expect(qa.getAttribute('data-ton')).toBe('olculemedi');
    expect(metin('genel-qa-intranet-nginx')).not.toMatch(/%/);
    // I12: PROD SPA payı 59 / 118.
    expect(metin('genel-prod-spa-payi')).toBe('SPA %50 (59/118 uygulama)');
    expect(screen.queryByTestId('genel-edu-spa-payi')).toBeNull();
  });

  it('OM2 “Nginx’te değil” ve “ölçülemedi” o ortam + sınıfı ayrı listeler; ekip; kopyala', async () => {
    const yaz = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText: yaz } });
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    fireEvent.click(
      within(screen.getByTestId('genel-prod-internet-nginx')).getByText('3 Nginx’te değil')
    );
    const liste = await screen.findByTestId('spa-liste');
    const satirlar = within(liste).getAllByTestId('spa-liste-satir');
    expect(satirlar.map((r) => r.querySelector('td')?.textContent)).toEqual([
      'odeme-ui',
      'kart-ui',
      'hesap-ui'
    ]);
    expect(screen.getByText('Production · Internet SPA · Nginx’te değil')).toBeTruthy();
    // Namespace sahibi işaretli; ekip okunamadı "bilinmiyor" yazılmaz.
    expect(within(satirlar[0]).getByText('(namespace sahibi)')).toBeTruthy();
    expect(within(satirlar[2]).getByText('okunamadı')).toBeTruthy();
    fireEvent.click(screen.getByTestId('liste-ekip-kopyala'));
    await waitFor(() => expect(yaz).toHaveBeenCalledWith('GT-ODEME; GT-ORNEK'));
    fireEvent.click(screen.getByRole('button', { name: /kapat/i }));
    // Ölçülemeyen ayrı liste.
    fireEvent.click(
      within(screen.getByTestId('genel-prod-internet-nginx')).getByText('1 ölçülemedi')
    );
    const l2 = await screen.findByTestId('spa-liste');
    expect(
      within(l2)
        .getAllByTestId('spa-liste-satir')
        .map((r) => r.querySelector('td')?.textContent)
    ).toEqual(['bilgi-ui']);
  });

  it('OM2b non-PROD da listelenir', async () => {
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    fireEvent.click(
      within(screen.getByTestId('genel-test-internet-nginx')).getByText('1 Nginx’te değil')
    );
    const liste = await screen.findByTestId('spa-liste');
    expect(within(liste).getAllByTestId('spa-liste-satir')).toHaveLength(1);
    expect(screen.getByText('Test · Internet SPA · Nginx’te değil')).toBeTruthy();
  });

  it('OM3 barlar: OpenShift SPA, Internet + RP servisi, Intranet tam / yarım, olmayan metrik yok', async () => {
    render(<SpaOzetGenel />);
    const barlar = await screen.findByTestId('genel-barlar');
    expect(
      within(barlar)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Ortam', 'OpenShift SPA', 'Internet', 'Intranet Nginx’e kurulu', 'Route’lar']);
    expect(metin('bar-prod-rp')).toContain('10/16 internet SPA reverse proxy servisinde');
    expect(metin('bar-prod-servis')).toContain('GLOMO 8');
    expect(metin('bar-prod-servis')).toContain('WEBFORMS 3');
    expect(metin('bar-prod')).toContain('tam 36');
    expect(metin('bar-prod')).toContain('4 yarım');
    expect(metin('bar-prod')).toContain('2 sunucu yok');
    expect(barlar.textContent).not.toMatch(/çalışıyor|IP/);
    // Route'lar: PROD cluster kartlarının toplamı; oran ölçülen route üzerinden (150 / (150 + 40)), ölçülemeyen ayrı.
    await waitFor(() => expect(metin('bar-prod-route')).toContain('150/190 ölçülen route SPA'));
    expect(metin('bar-prod-route')).toContain('250 route · 2 cluster · 60 ölçülemedi');
    expect(metin('bar-prod-route')).toContain('1 cluster SPA keşfinde yok');
    // Paylaşılan cluster: DEV ve TEST satırı ikisi de cluster'ı görür, sayılar namespace ekinden ayrı.
    expect(metin('bar-test-route')).toContain('7/14 ölçülen route SPA');
    expect(metin('bar-test-route')).toContain('16 route · 1 cluster');
    expect(metin('bar-dev-route')).toContain('5/10 ölçülen route SPA');
    // QA'nın test verisinde cluster'ı yok: yalnız o satır "kurum ayarında cluster yok" der.
    expect(metin('bar-qa')).toContain('kurum ayarında cluster yok');
    // Servise tıklayınca o servisin uygulamaları.
    fireEvent.click(within(screen.getByTestId('bar-prod-servis')).getByText('GLOMO'));
    const liste = await screen.findByTestId('spa-liste');
    expect(
      within(liste)
        .getAllByTestId('spa-liste-satir')
        .map((r) => r.querySelector('td')?.textContent)
    ).toEqual(['odeme-ui', 'hesap-ui']);
    // RP listesinde "Durum" RP kararıdır (Nginx kurulumu değil).
    expect(within(liste).getAllByTestId('spa-liste-satir')[1].textContent).toContain(
      'reverse proxy servisinde tanımlı (WEBFORMS, GLOMO)'
    );
    fireEvent.click(screen.getByRole('button', { name: /kapat/i }));
    // Route'suz sayısı tıklanır (yalnız SPA satırları).
    fireEvent.click(await screen.findByTestId('bar-prod-routesuz'));
    const l2 = await screen.findByTestId('spa-liste');
    const r2 = within(l2).getAllByTestId('spa-liste-satir');
    expect(r2.map((r) => r.querySelector('td')?.textContent)).toEqual(['rapor-ui']);
    expect(r2[0].textContent).toContain('route yok');
  });

  it('OM4 cluster route kartları ve SPA olmayan route listesi; okunamadı', async () => {
    kur({
      liste: {
        ok: true,
        cluster: 'orocpprod1',
        okunamadi: null,
        kesildi: false,
        routelar: [
          {
            namespace: 'api-prod',
            route: 'api',
            host: 'api.ornek.invalid',
            termination: 'edge',
            durum: 'spa-degil',
            platform: false
          },
          {
            namespace: 'x-prod',
            route: 'x',
            host: null,
            termination: null,
            durum: 'olculemedi',
            platform: false
          }
        ]
      }
    });
    render(<SpaOzetGenel />);
    const k1 = await screen.findByTestId('route-kart-orocpprod1');
    expect(k1.textContent).toContain('200 route');
    expect(k1.textContent).toContain('150 SPA');
    // Oran ölçülen üzerinden: 150 / (150 + 40); ölçülemeyen 10 route paydaya girmez.
    expect(metin('route-kart-orocpprod1-oran')).toBe('%78,9');
    expect(metin('route-kart-orocpprod1-ortam')).toBe('prod');
    expect(metin('route-kart-orocptest1-ortam')).toBe('dev · test');
    const k2 = screen.getByTestId('route-kart-orocpprod2');
    expect(k2.textContent).toContain('SPA keşfi bu cluster’ı taramadı');
    expect(metin('route-kart-orocpprod2-oran')).toBe('ölçülemedi');
    fireEvent.click(k1);
    const liste = await screen.findByTestId('route-listesi');
    await waitFor(() =>
      expect(within(liste).getAllByTestId('route-listesi-satir')).toHaveLength(1)
    );
    expect(istekler.some((u) => u.includes('/route-ozeti?cluster=orocpprod1'))).toBe(true);
    fireEvent.click(within(liste).getByText(/^ölçülemedi/));
    expect(within(liste).getAllByTestId('route-listesi-satir')[0].textContent).toContain('x-prod');
  });

  it('OM4b route envanteri okunamadı: kart yok, “okunamadı”', async () => {
    kur({ route: { ok: true, okunamadi: 'tablo yok', kesildi: false, kumeler: [] } });
    render(<SpaOzetGenel />);
    expect(await screen.findByTestId('route-kartlari-okunamadi')).toBeTruthy();
    expect(metin('route-kartlari-okunamadi')).toContain('tablo yok');
    await waitFor(() => expect(metin('bar-prod')).toContain('okunamadı'));
  });

  it('OM5 ortam matrisi: H / A / C, gösterge, süzgeç, servis sekmesi, sayfalama, ayrıntı', async () => {
    render(<SpaOzetGenel />);
    const m = await screen.findByTestId('ortam-matrisi');
    expect(within(m).getByTestId('hac-gosterge')).toBeTruthy();
    await within(m).findByTestId('matris-satir');
    expect(
      within(m)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Uygulama', 'Ekip', 'DEV', 'TEST', 'QA', 'EDU', 'PROD']);
    const prod = screen.getByTestId('matris-hucre-kart-prod|kart-ui');
    const kutular = prod.querySelectorAll('[data-ton]');
    // PROD'da H ölçülmüyor: kutu A'ya göre. ORNGXP50: A ve C var -> hazır (yeşil); ORNGXP51: boş dizin küçük a ->
    // eksik.
    expect([...kutular].map((k) => k.textContent)).toEqual(['HAC', 'HaC']);
    expect([...kutular].map((k) => k.getAttribute('data-ton'))).toEqual(['hazir', 'eksik']);
    expect(kutular[1].querySelector('[data-durum="yok"]')?.getAttribute('title')).toContain('BOŞ');
    const h = kutular[0].querySelector('[data-durum="olculemedi"]');
    expect(h?.textContent).toBe('H');
    expect(h?.getAttribute('title')).toContain('PROD’da ölçülmüyor');
    const t = screen.getByTestId('matris-hucre-kart-test|kart-ui');
    expect(t.textContent).toContain('Nginx’te değil');
    expect(t.querySelector('[data-ton]')?.textContent).toBe('Hac');
    // Servis sekmesi (internet) ve kırılım; Intranet seçilince sekme yok (I8).
    fireEvent.click(within(m).getByRole('tab', { name: /GLOMO/ }));
    expect(await within(m).findByTestId('matris-servis-kirilim')).toBeTruthy();
    expect(metin('matris-servis-kirilim')).toContain('TEST 1');
    await waitFor(() => expect(istekler.some((u) => u.includes('servis=GLOMO'))).toBe(true));
    fireEvent.change(within(m).getByLabelText('Ağ sınıfı'), { target: { value: 'intranet' } });
    await waitFor(() => expect(istekler.some((u) => u.includes('sinif=intranet'))).toBe(true));
    expect(within(m).queryByRole('tab', { name: /GLOMO/ })).toBeNull();
    // Ortam süzgeci isteğe gider; yalnız o sütun.
    fireEvent.click(within(m).getByRole('radio', { name: 'PROD' }));
    await waitFor(() => expect(istekler.some((u) => u.includes('ortam=prod'))).toBe(true));
    // Sayfalama (250 uygulama, 100'lük sayfa).
    expect(metin('matris-sayfa')).toContain('1–100 / 250');
    fireEvent.click(within(screen.getByTestId('matris-sayfa')).getByText('Sonraki'));
    await waitFor(() => expect(istekler.some((u) => u.includes('sayfa=2'))).toBe(true));
    // Hücre ayrıntısı /ozet/uygulama'dan.
    fireEvent.click(screen.getByTestId('matris-hucre-kart-prod|kart-ui'));
    await screen.findByTestId('matris-ayrinti');
    await waitFor(() =>
      expect(istekler.some((u) => u.includes('/ozet/uygulama?ns=kart-prod&app=kart-ui'))).toBe(true)
    );
  });

  it('OM5b SPA keşfi okunamadı: matris tablosu yok, uyarı', async () => {
    kur({
      matris: {
        ...MATRIS,
        okunamadi: { spa: 'tablo yok' },
        toplam: null,
        tumToplam: null,
        satirlar: []
      }
    });
    render(<SpaOzetGenel />);
    const m = await screen.findByTestId('ortam-matrisi');
    expect(await within(m).findByText(/Matris ölçülemedi: tablo yok/)).toBeTruthy();
    expect(within(m).queryByTestId('matris-satir')).toBeNull();
  });

  it('OM5c hücre ayrıntısı Türkçe: sunucu kodu ekrana çıkmaz', async () => {
    kur({
      ayrinti: {
        ok: true,
        anahtar: 'kart-prod|kart-ui',
        sunucular: [
          {
            filo: 'intranet',
            host: 'ORNGXP50',
            olcum: 'olculdu',
            paket: 'var',
            dosya: 4,
            version: '1.2.3',
            kurulum: 'servis-edilebilir',
            kurulumSebep: null,
            confDurum: 'olculdu',
            beklenen: true,
            ocpKarsilastirma: 'esit',
            cogunluktanFark: []
          },
          {
            filo: 'glomo',
            host: 'ORNGXP60',
            olcum: 'olculemedi',
            paket: null,
            dosya: null,
            version: null,
            kurulum: 'kismi-kurulum',
            kurulumSebep: 'dizin-yok',
            confDurum: 'olculemedi',
            beklenen: false,
            ocpKarsilastirma: 'geride',
            cogunluktanFark: []
          }
        ],
        npSunucular: [
          {
            host: 'ORNGXT50',
            taraf: 'internet',
            tarama: 'taranmadi',
            tarih: null,
            hys: null,
            app: null,
            conf: null,
            status: null,
            rpTanim: null
          }
        ]
      }
    });
    render(<SpaOzetGenel />);
    fireEvent.click(await screen.findByTestId('matris-hucre-kart-prod|kart-ui'));
    const a = await screen.findByTestId('matris-ayrinti');
    await waitFor(() => expect(a.textContent).toContain('kurulu ve tanımlı'));
    for (const t of ['Intranet', 'Glomo', 'yarım kurulu', 'OpenShift ile aynı', 'Nginx geride']) {
      expect(a.textContent).toContain(t);
    }
    expect(a.textContent).toContain('Internet');
    expect(a.textContent).toContain('taranmadı');
    for (const kod of [
      'servis-edilebilir',
      'kismi-kurulum',
      'olculdu',
      'olculemedi',
      'esit',
      'taranmadi'
    ]) {
      expect(a.textContent).not.toContain(kod);
    }
  });

  it('OM5d Yenile fresh=1 yalnız kendi isteğinde; sonraki sayfa belleği kullanır', async () => {
    render(<SpaOzetGenel />);
    const m = await screen.findByTestId('ortam-matrisi');
    await within(m).findByTestId('matris-satir');
    const matrisIstekleri = () => istekler.filter((u) => u.includes('/envanter/matris'));
    expect(matrisIstekleri().some((u) => u.includes('fresh=1'))).toBe(false);
    fireEvent.click(within(m).getByRole('button', { name: 'Yenile' }));
    await waitFor(() =>
      expect(matrisIstekleri().filter((u) => u.includes('fresh=1'))).toHaveLength(1)
    );
    fireEvent.click(within(screen.getByTestId('matris-sayfa')).getByText('Sonraki'));
    await waitFor(() => expect(matrisIstekleri().some((u) => u.includes('sayfa=2'))).toBe(true));
    const sayfa2 = matrisIstekleri().filter((u) => u.includes('sayfa=2'));
    expect(
      sayfa2.every((u) => !u.includes('fresh=1')),
      'süzgeç / sayfa fresh=1 gönderdi'
    ).toBe(true);
    expect(matrisIstekleri().filter((u) => u.includes('fresh=1'))).toHaveLength(1);
  });

  it('OM5e CSV satır sınırında kesildiyse uyarı (sessizce eksik inmez); istek hatası yakalanır', async () => {
    csvIndir.mockClear();
    kur({ matris: { ...MATRIS, kesildi: true } });
    render(<SpaOzetGenel />);
    const m = await screen.findByTestId('ortam-matrisi');
    await within(m).findByTestId('matris-satir');
    fireEvent.click(within(m).getByRole('button', { name: /CSV/ }));
    expect(await within(m).findByTestId('matris-csv-kesildi')).toBeTruthy();
    expect(metin('matris-csv-kesildi')).toContain('ilk 1 satırı');
    expect(csvIndir).toHaveBeenCalledTimes(1);
    expect(istekler.some((u) => u.includes('tum=1'))).toBe(true);
    // İstek hatası: yakalanır, ekranda yazılır (işlenmemiş ret yok).
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('ağ hatası')))
    );
    fireEvent.click(within(m).getByRole('button', { name: /CSV/ }));
    expect(await within(m).findByText(/CSV için matris alınamadı: ağ hatası/)).toBeTruthy();
  });

  it('OM6 saf yardımcılar', () => {
    expect([90, 89.9, 60, 59.9, null].map((p) => G.oranTonu(p))).toEqual([
      'iyi',
      'uyari',
      'uyari',
      'kritik',
      'olculemedi'
    ]);
    expect(G.oran(0, 0)).toBeNull();
    expect(G.oranMetni(null)).toBe('—');
    expect(G.nginxOrani(sayac({ nginxte: 3, nginxteDegil: 1, olculemedi: 6, kapsamDisi: 2 }))).toBe(
      75
    );
    expect(G.nginxOrani(sayac({ olculemedi: 4 }))).toBeNull();
    expect(G.spaPayi(ortam('prod', { spa: 5, uygulama: 20 }))).toBe(25);
    expect(G.spaPayi(ortam('prod', { spa: 5, uygulama: undefined }))).toBeNull();

    expect(G.harfGorunumu('A', true).harf).toBe('A');
    expect(G.harfGorunumu('A', false).harf).toBe('a');
    expect(G.harfGorunumu('A', 'bos')).toMatchObject({ harf: 'a', durum: 'yok' });
    expect(G.harfGorunumu('H', null)).toMatchObject({ harf: 'H', durum: 'olculemedi' });
    expect(G.kutuTonu({ h: true, a: true, c: false })).toBe('hazir');
    expect(G.kutuTonu({ h: true, a: 'bos', c: true })).toBe('eksik');
    expect(G.kutuTonu({ h: null, a: true, c: true })).toBe('olculemedi');
    expect(G.kutuTonu({ h: null, a: null, c: null })).toBe('olculemedi');
    // PROD: H tasarım gereği ölçülmüyor -> kutu A'ya göre.
    expect(G.kutuTonu({ h: null, a: true, c: true }, true)).toBe('hazir');
    expect(G.kutuTonu({ h: null, a: 'bos', c: true }, true)).toBe('eksik');
    expect(G.kutuTonu({ h: null, a: null, c: true }, true)).toBe('olculemedi');
    expect(G.prodSunucusuMu({ filo: 'intranet' })).toBe(true);
    expect(G.prodSunucusuMu({})).toBe(false);
    expect(G.hucreCsv(MATRIS.satirlar[0].hucreler.prod)).toBe(
      'Nginx’te · ORNGXP50:?AC ORNGXP51:?aC'
    );
    expect(G.hucreCsv(undefined)).toBe('-');

    // Liste kuralı sayımla aynı: PROD internet Nginx'te değil 3.
    expect(
      G.listeSuz(SATIRLAR, { ortam: 'prod', sinif: 'internet', tur: 'nginx-yok' })
    ).toHaveLength(3);
    expect(
      G.listeSuz(SATIRLAR, { ortam: 'prod', sinif: 'internet', tur: 'rp-tanimsiz' })
    ).toHaveLength(1);
    expect(
      G.listeSuz(SATIRLAR, { ortam: 'prod', sinif: null, tur: 'routesuz' }).map((r) => r.uygulama)
    ).toEqual(['rapor-ui']);
    expect(G.satirDurumMetni(SATIRLAR[1], 'rp-tanimsiz')).toBe(
      'reverse proxy servisinde tanımlı değil'
    );
    expect(G.satirDurumMetni(SATIRLAR[1])).toBe('Nginx’te değil');
    expect(G.kurulumMetni('servis-edilebilir')).toBe('kurulu ve tanımlı');
    expect(G.ocpKarsilastirmaMetni(null)).toBe('—');
    expect(G.confMetni('yok')).toBe('yok');
    // RP kararı olmayan "tanımsız" değil, ölçülemedi.
    expect(
      G.listeSuz(SATIRLAR, { ortam: 'prod', sinif: 'internet', tur: 'rp-olculemedi' })
    ).toHaveLength(2);
    expect(
      G.kismiMi(
        satir('test', 'a', 'intranet', 'var', {
          npKurulum: {
            kapsam: 'olculdu',
            sebep: null,
            internet: { n: 0, taranan: 0, var: 0, iz: 0, olculemeyen: 0, durum: 'sunucu-yok' },
            intranet: { n: 3, taranan: 2, var: 1, iz: 0, olculemeyen: 1, durum: 'var' },
            ortamDisi: 0,
            rpTanim: null
          }
        })
      )
    ).toBe(true);
    expect(
      G.kismiMi(
        satir('test', 'a', 'intranet', 'var', {
          npKurulum: {
            kapsam: 'olculemedi',
            sebep: null,
            internet: { n: 0, taranan: 0, var: 0, iz: 0, olculemeyen: 0, durum: 'sunucu-yok' },
            intranet: { n: 2, taranan: 1, var: 1, iz: 0, olculemeyen: 1, durum: 'var' },
            ortamDisi: 0,
            rpTanim: null
          }
        })
      ),
      'ölçülemeyen sunucu eksik sayıldı'
    ).toBe(false);
  });
});
