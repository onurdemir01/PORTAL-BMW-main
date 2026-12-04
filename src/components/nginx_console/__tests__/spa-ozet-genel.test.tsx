// spa-ozet-genel.test.tsx — Nginx Hub › SPA Uygulamaları › Özet (SpaOzetGenel, 2026-12-02).
//
//   OG1 üst kartlar: SPA / Internet / Intranet / Ad kalıbına uymayan (alt satırda uyan); "SPA olup olmadığı
//       ölçülemedi" notu yalnız sayı varsa; sınıfı ölçülemeyen SPA notu
//   OG2 ortam tablosu: satırlar Production, QA, Test, Development, Education; sütunlar Internet SPA | Internet
//       Nginx'te | Intranet SPA | Intranet Nginx'te (I9: iki aynı adlı "Nginx'te" yok); Internet başlık / sayı kalın
//       mavi, Intranet kalın yeşil (I21, tema token'ı); Nginx'te hücresi kurulu sayıyı, eksik için uyarı notunu,
//       ölçülemedi / kapsam dışı için soluk notu yazar
//   OG3 ölçülmeyen hiçbir hücre "0" yazmaz: kapsam dışı ortam (EDU) "Kapsam dışı" + sebep; hiç taranmayan ortam
//       "Ölçülemedi"; sınıfın tüm SPA'ları ölçülemedi / kapsam dışıysa Nginx'te hücresi metin; kısmi kapsam notu
//   OG4 SPA keşfi okunamadı (dagilim null): kart ve tablo yok, "ölçülemedi" uyarısı; uç hatası LoadError
//   OG5 saf yardımcılar: satirDurumu / nginxHucresi
//   OG6 satır sayısı olan ama kapsamı eksik / bilinmeyen / kapsam dışı ortam: sayılar gösterilir, notla (tam
//       ölçüm gibi yazılmaz); kendi cluster'ı taranmayan ortamda bulunan SPA gizlenmez
//   OG7 SPA keşfinin tazelik notu Özet'te YOK (2026-12-04: sayfa üstündeki veri tazeliği satırında; kesifSaglikNotu
//       testi spa-veri-tazeligi.test.tsx VT4)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import SpaOzetGenel from '@/components/nginx_console/SpaOzetGenel';
import * as G from '@/components/nginx_console/spaOzetGenelSaf';
import type {
  SpaOzetDagilim,
  SpaOzetDagilimOrtam,
  SpaOzetDagilimSayac
} from '@/api/nginxConsoleApi';

const yanit = (govde: unknown, status = 200) =>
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
    beklenenCluster: 2,
    tarananCluster: 2,
    spa: (internet?.toplam ?? 0) + (intranet?.toplam ?? 0),
    sinifOlculemedi: 0,
    ...o,
    internet,
    intranet
  };
};

const DAGILIM: SpaOzetDagilim = {
  ortamlar: [
    ortam('prod', {
      internet: sayac({ nginxte: 12, nginxteDegil: 3, olculemedi: 2 }),
      intranet: sayac({ nginxte: 40 })
    }),
    ortam('qa', {
      internet: sayac({ kapsamDisi: 4, kapsamDisiSebep: { 'ortamda-internet-nginx-yok': 4 } }),
      intranet: sayac({ olculemedi: 5 }),
      sinifOlculemedi: 1
    }),
    ortam('test', {
      kapsam: 'kismi',
      beklenenCluster: 2,
      tarananCluster: 1,
      internet: sayac({ nginxte: 1 }),
      intranet: sayac()
    }),
    ortam('dev', { kapsam: 'kismi', beklenenCluster: 1, tarananCluster: 0 }),
    ortam('edu', {
      kapsam: 'kapsam-disi',
      kapsamSebep: 'kesif-kapsami-disi',
      beklenenCluster: 0,
      tarananCluster: 0,
      spa: null,
      internet: null,
      intranet: null,
      sinifOlculemedi: null
    })
  ],
  ust: {
    spa: 68,
    internet: 22,
    intranet: 45,
    sinifOlculemedi: 1,
    adKalibinaUyan: 60,
    adKalibinaUymayan: 8,
    spaOlculemedi: 3,
    ortamYok: 2
  }
};

const govde = (dagilim: SpaOzetDagilim | null, o: Record<string, unknown> = {}) => ({
  ok: true,
  satirlar: [],
  veriSagligi: {},
  dagilim,
  ...o
});

function kur(g: unknown, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => yanit(g, status))
  );
}

const metin = (id: string) => screen.getByTestId(id).textContent || '';

describe('SPA Uygulamaları › Özet (SpaOzetGenel)', () => {
  beforeEach(() => kur(govde(DAGILIM)));
  afterEach(() => vi.unstubAllGlobals());

  it('OG1 üst kartlar ve notlar', async () => {
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    expect(metin('genel-kart-spa-deger')).toBe('68');
    expect(metin('genel-kart-internet-deger')).toBe('22');
    expect(metin('genel-kart-intranet-deger')).toBe('45');
    expect(metin('genel-kart-kalip-deger')).toBe('8');
    expect(metin('genel-kart-kalip')).toContain('Uyan: 60');
    expect(metin('genel-kart-spa')).toContain('1 SPA’nın sınıfı ölçülemedi');
    expect(metin('genel-spa-olculemedi')).toBe('+3 uygulamanın SPA olup olmadığı ölçülemedi.');
    expect(metin('genel-ortam-yok')).toContain('2 SPA ortam eki taşımayan');
  });

  it('OG1b ölçülemeyen SPA yoksa not yok; sınıfı ölçülemeyen yoksa SPA kartı alt satırsız', async () => {
    kur(
      govde({
        ...DAGILIM,
        ust: { ...DAGILIM.ust, spaOlculemedi: 0, sinifOlculemedi: 0, ortamYok: 0 }
      })
    );
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    expect(screen.queryByTestId('genel-spa-olculemedi')).toBeNull();
    expect(screen.queryByTestId('genel-ortam-yok')).toBeNull();
    expect(metin('genel-kart-spa')).not.toContain('ölçülemedi');
  });

  it('OG2 ortam tablosu: satır ve sütunlar, Nginx’te hücresi', async () => {
    render(<SpaOzetGenel />);
    const tablo = await screen.findByTestId('genel-tablo');
    expect(
      within(tablo)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Ortam', 'Internet SPA', 'Internet Nginx’te', 'Intranet SPA', 'Intranet Nginx’te']);
    // I21: sınıf rengi tema token'ıyla (sabit renk değil), kalın; başlık ve sütun aynı renk.
    const basliklar = within(tablo).getAllByRole('columnheader');
    const renk = (el: Element | null | undefined) => (el as HTMLElement | null)?.style.color;
    expect(basliklar.slice(1).map((h) => renk(h.firstElementChild))).toEqual([
      'var(--accent)',
      'var(--accent)',
      'var(--status-success)',
      'var(--status-success)'
    ]);
    expect(
      basliklar
        .slice(1)
        .every((h) => (h.firstElementChild as HTMLElement).style.fontWeight === '700')
    ).toBe(true);
    expect(renk(screen.getByTestId('genel-prod-internet'))).toBe('var(--accent)');
    expect(renk(screen.getByTestId('genel-prod-internet-nginx-ana'))).toBe('var(--accent)');
    expect(renk(screen.getByTestId('genel-prod-intranet'))).toBe('var(--status-success)');
    expect(renk(screen.getByTestId('genel-prod-intranet-nginx-ana'))).toBe('var(--status-success)');
    expect(
      within(tablo)
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[0].querySelector('div')?.textContent)
    ).toEqual(['Production', 'QA', 'Test', 'Development', 'Education']);
    expect(metin('genel-prod-internet')).toBe('17');
    expect(metin('genel-prod-internet-nginx-ana')).toBe('12');
    const pi = metin('genel-prod-internet-nginx');
    expect(pi).toContain('3 Nginx’te değil');
    expect(pi).toContain('2 ölçülemedi');
    expect(metin('genel-prod-intranet')).toBe('40');
    // P2 (2026-12-04): Nginx'te hücresi sayı + oran; eksik yoksa not yok.
    expect(metin('genel-prod-intranet-nginx-ana')).toBe('40');
    expect(metin('genel-prod-intranet-nginx')).toBe('40%100');
  });

  it('OG3 ölçülmeyen hücre “0” yazmaz; kapsam dışı / ölçülemedi / kısmi', async () => {
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    // QA internet: hepsi kapsam dışı (ortamda internet Nginx yok) -> metin, sayı değil.
    expect(metin('genel-qa-internet')).toBe('4');
    expect(metin('genel-qa-internet-nginx-ana')).toBe('kapsam dışı');
    expect(
      screen.getByTestId('genel-qa-internet-nginx').closest('td')?.getAttribute('title')
    ).toContain('internet Nginx ya da RP sunucusu tanımlı değil');
    // QA intranet: hepsi ölçülemedi.
    expect(metin('genel-qa-intranet-nginx-ana')).toBe('ölçülemedi');
    expect(
      within(screen.getByTestId('genel-qa')).getByText('1 SPA’nın sınıfı ölçülemedi')
    ).toBeTruthy();
    // Test: kısmi kapsam notu; SPA'sı olmayan sınıfta Nginx'te "—".
    expect(within(screen.getByTestId('genel-test')).getByText(/kısmi: 1\/2 cluster/)).toBeTruthy();
    expect(metin('genel-test-intranet-nginx-ana')).toBe('—');
    // Development: hiç cluster taranmadı -> Ölçülemedi, sayı yok.
    expect(metin('genel-dev-durum')).toContain('Ölçülemedi');
    expect(screen.queryByTestId('genel-dev-internet')).toBeNull();
    // Education: kapsam dışı, sebebiyle.
    expect(metin('genel-edu-durum')).toContain('Kapsam dışı');
    expect(metin('genel-edu-durum')).toContain('SPA keşfi bu ortamın cluster’ını taramıyor');
    expect(screen.queryByTestId('genel-edu-internet')).toBeNull();
    for (const o of ['dev', 'edu']) {
      expect(metin(`genel-${o}`), o).not.toMatch(/\b0\b/);
    }
  });

  it('OG4 SPA keşfi okunamadı: uyarı; uç hatası LoadError', async () => {
    kur(govde(null));
    const r = render(<SpaOzetGenel />);
    expect(await screen.findByText('SPA keşfi okunamadı')).toBeTruthy();
    expect(screen.queryByTestId('genel-tablo')).toBeNull();
    expect(screen.queryByTestId('genel-kart-spa')).toBeNull();
    r.unmount();
    kur({ ok: false, message: 'taklit hata' }, 500);
    render(<SpaOzetGenel />);
    expect(await screen.findByTestId('genel-hata')).toBeTruthy();
  });

  it('OG5 saf yardımcılar', () => {
    expect(G.satirDurumu(ortam('prod'))).toEqual({ tip: 'sayi', not: null });
    expect(
      G.satirDurumu(ortam('qa', { kapsam: 'olculemedi', spa: 0 })).tip,
      'kapsamı bilinmeyen ve satırsız ortam 0 değil'
    ).toBe('olculemedi');
    expect(G.satirDurumu(ortam('qa', { kapsam: 'olculemedi', spa: 3 }))).toEqual({
      tip: 'sayi',
      not: 'keşif kapsamı bilinmiyor, sayılar en az'
    });
    expect(
      G.satirDurumu(
        ortam('edu', { kapsam: 'kapsam-disi', spa: null, internet: null, intranet: null })
      ).tip
    ).toBe('kapsam-disi');
    // Kapsam dışı ama başka cluster'dan satırı olan ortam sayılır, notla.
    expect(G.satirDurumu(ortam('edu', { kapsam: 'kapsam-disi', spa: 2 }))).toEqual({
      tip: 'sayi',
      not: 'SPA keşfi bu ortamın cluster’ını taramıyor; yalnız başka cluster’da bulunanlar'
    });

    expect(G.nginxHucresi(sayac())).toEqual({ ana: '—', anaSayi: false, notlar: [] });
    expect(G.nginxHucresi(sayac({ nginxteDegil: 2 }))).toEqual({
      ana: '0',
      anaSayi: true,
      notlar: [{ metin: '2 Nginx’te değil', ton: 'uyari', tur: 'nginx-yok' }]
    });
    const karma = G.nginxHucresi(sayac({ olculemedi: 1, kapsamDisi: 2 }));
    expect([karma.ana, karma.anaSayi]).toEqual(['ölçülemedi', false]);
    expect(karma.notlar.map((n) => n.metin)).toEqual(['1 ölçülemedi', '2 kapsam dışı']);
    expect(karma.notlar.map((n) => n.tur)).toEqual(['nginx-olculemedi', 'nginx-kapsam-disi']);
    expect(G.nginxHucresi(sayac({ olculemedi: 3 })).notlar).toEqual([]);
    expect(G.nginxHucresiTitle(sayac({ nginxte: 2, duzPaket: 1 }))).toBe('1 yalnız düz paketle');
  });
  it('OG6 kendi cluster’ı taranmayan ortamda bulunan SPA gizlenmez; kapsam notu yazılır', async () => {
    const dev = ortam('dev', {
      kapsam: 'kismi',
      beklenenCluster: 3,
      tarananCluster: 0,
      internet: sayac({ nginxte: 4 }),
      intranet: sayac({ nginxte: 3 })
    });
    expect(G.satirDurumu(dev)).toEqual({ tip: 'sayi', not: 'kısmi: 0/3 cluster, sayılar en az' });
    const edu = ortam('edu', {
      kapsam: 'kapsam-disi',
      kapsamSebep: 'kesif-kapsami-disi',
      beklenenCluster: 0,
      tarananCluster: 0,
      internet: sayac({ nginxte: 1, nginxteDegil: 1 })
    });
    const qa = ortam('qa', { kapsam: 'olculemedi', internet: sayac({ nginxte: 3 }) });
    kur(
      govde({
        ...DAGILIM,
        ortamlar: DAGILIM.ortamlar.map((o) =>
          o.ortam === 'dev' ? dev : o.ortam === 'edu' ? edu : o.ortam === 'qa' ? qa : o
        )
      })
    );
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    expect(metin('genel-dev-internet')).toBe('4');
    expect(metin('genel-dev-intranet')).toBe('3');
    expect(metin('genel-dev')).toContain('kısmi: 0/3 cluster, sayılar en az');
    expect(screen.queryByTestId('genel-dev-durum')).toBeNull();
    expect(metin('genel-edu-internet')).toBe('2');
    expect(metin('genel-edu')).toContain('SPA keşfi bu ortamın cluster’ını taramıyor');
    expect(metin('genel-qa-internet')).toBe('3');
    expect(metin('genel-qa')).toContain('keşif kapsamı bilinmiyor, sayılar en az');
  });

  it('OG7 SPA keşfinin tazelik notu Özet’te yok (sayfa üstündeki veri tazeliği satırında)', async () => {
    kur(govde(DAGILIM, { veriSagligi: { kesif: { durum: 'bayat', taze: 8, toplam: 10 } } }));
    render(<SpaOzetGenel />);
    await screen.findByTestId('genel-tablo');
    expect(screen.queryByTestId('genel-kesif-notu')).toBeNull();
    expect(screen.queryByText(/güncel değil/)).toBeNull();
    expect(screen.queryByRole('button', { name: /veri sağlığı/ })).toBeNull();
  });
});
