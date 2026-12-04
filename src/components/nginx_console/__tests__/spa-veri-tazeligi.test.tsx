// spa-veri-tazeligi.test.tsx — Nginx Hub › SPA Uygulamaları sayfasının tepesindeki veri tazeliği satırı
// (SpaVeriTazeligi; kullanıcı kararı P1, 2026-12-04).
//
//   VT1 tek satır: üç AWX işi adıyla (SPA Applications, SPA Route Metrics Prometheus, SPA Route Metrics Dynatrace) ve
//       son koşusu / veri günü + Nginx Hub dökümü (sunucu sayısı, en eski döküm yaşı); taze olan rozet, taze olmayan
//       (bayat, kısmi, ölçülmedi) sarı ve uyarı satırıyla aynı hüküm, kısmi zamanın yanında yazar; ölçülemeyen zaman
//       "okunamadı" (uydurulmaz); her şey tazeyse uyarı satırı YOK
//   VT2 keşif notları SUNUCUNUN hesabından (buildSpaDiscovery -> kesifNotlari): SPA olmayan sayısı, eşleşme kanıtı
//       (ad benzerliği oranı yalnız eşleşenler üzerinden), taranamayan cluster satırı (eksik tarama, cluster adı,
//       ayrıntı ipucunda); sayı gelmeyen ya da sorun olmayan not çizilmez ("0" yazılmaz)
//   VT3 eşleşme kanıtı ad benzerliği baskınsa (>= %50) uyarı tonu ve sebep (yetki: services); azsa soluk
//   VT4 SPA keşfi sağlık notu (eski Özet notu, kesifSaglikNotu): bayat / kısmi / ölçülmedi / okunamadı; taze null;
//       bayat not satırda da çizilir (cluster'lar sorunsuz ama iş koşmayı bıraktıysa son koşu günüyle)
//   VT5 veri sağlığı: taze olmayan kaynaklar tek satırda (Bulgular ile aynı liste ve sıra), ayrıntı ipucunda
//   VT6 filo uyarıları (eski FiloUyarilari): ayar okunamadı, iki filoda sunucu, boş filo, sayı farkı; dışarıda
//       kalan sunucular sorun değil: satır çizmez, Nginx Hub dökümü ipucunda
//   VT7 reverse proxy kaynakları: taranmayan RP sunucusu, host kipi yok, envanter / Dynatrace okunamadı
//   VT8 uç okunamadı / beklenen biçimde değil: satır "okunamadı" + hata satırı (boş görünmez)
//   VT9 bir bölümün "Yenile"si (özet fresh=1) satırı yeniden okutur: bölüm ile satır aynı hesabı gösterir
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { createRequire } from 'node:module';
import { render } from '@/test/test-utils';
import SpaVeriTazeligi from '@/components/nginx_console/SpaVeriTazeligi';
import * as T from '@/components/nginx_console/spaVeriTazeligiSaf';
import {
  nginxConsoleApi,
  type SpaOzetVeriSagligi,
  type SpaTazelikYanit,
} from '@/api/nginxConsoleApi';

const requireCjs = createRequire(import.meta.url);
const KOK = '../../../../server';
const { buildSpaDiscovery } = requireCjs(`${KOK}/nginx-console/spa-discovery.cjs`);
const B = requireCjs(`${KOK}/nginx-console/spa-envanter-birlestir.cjs`);

const GUN = '2026-12-03';
const D = (o: Record<string, unknown>) => ({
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
  ...o,
});
const A = (app: string, o: Record<string, unknown> = {}) =>
  D({ route: app, workload: app, host: `${app}-kart-test.apps-t.fw.sirket.invalid`, ...o });
const RUN = (cluster: string, durum: string, sebep = '') => ({
  cluster,
  durum,
  routes: durum === 'ok' ? 4 : null,
  svc_kip: 'namespace',
  svc_okunamayan_ns: 0,
  spa: durum === 'ok' ? 2 : null,
  eslesmeyen: 0,
  sebep,
  scan_date: GUN,
});

/** Sunucunun GERÇEK keşif hesabı -> kesifNotlari (spaGirdisi ile, ozet yanıtındaki gibi). */
function kesifNotlari(disc: unknown[], runs: unknown[]) {
  const r = buildSpaDiscovery(disc, [], [], runs, {
    prxKolon: 4,
    cfg: [],
    dir: [],
    ups: [],
    trf: [],
    tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' },
  });
  return B.kesifNotlari(B.spaGirdisi({ deger: { ...r, scanDate: GUN } }));
}

const SAAT = 3600000;
const taze = (): SpaOzetVeriSagligi =>
  ({
    kesif: { durum: 'taze', taze: 2, toplam: 2, sonKosu: GUN, scanDate: GUN },
    nd: { durum: 'taze', olculen: 5, toplam: 5 },
    dokum: {
      durum: 'taze',
      n: 4,
      taze: 4,
      tazeSaat: 3,
      filolar: {
        glomo: {
          n: 2,
          taze: 2,
          enEski: new Date(Date.now() - 2 * SAAT).toISOString(),
          olculemeyen: [],
        },
        intranet: {
          n: 2,
          taze: 2,
          enEski: new Date(Date.now() - SAAT).toISOString(),
          olculemeyen: [],
        },
      },
    },
    dynatrace: { durum: 'taze', scanDate: GUN },
    rp: { durum: 'taze', configTarih: GUN },
    ocp: { durum: 'taze', toplam: 3, olculen: 3 },
    routeTrafik: { durum: 'taze', sonGun: GUN, tabloSonGun: GUN },
    routesuz: { durum: 'taze' },
    npDizin: { durum: 'taze' },
    ozet: { taze: 9, toplam: 9 },
  }) as SpaOzetVeriSagligi;

const yanitOf = (o: Partial<SpaTazelikYanit> = {}): SpaTazelikYanit => ({
  ok: true,
  generatedAt: `${GUN}T08:00:00Z`,
  hesaplandi: null,
  okunamadi: { spa: null, nd: null, filo: null },
  filo: { uyarilar: [], haric: [], beklenen: null, hata: null },
  veriSagligi: taze(),
  kesifNotlari: null,
  ...o,
});

const json = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
let cagrilar: string[] = [];
function kur(govde: unknown, status = 200) {
  cagrilar = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string) => {
      cagrilar.push(String(u));
      return json(govde, status);
    }),
  );
}

describe('SPA Uygulamaları › veri tazeliği satırı', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('VT1 üç AWX işi + Nginx Hub dökümü; bayat sarı, ölçülemeyen "okunamadı"; tazeyken uyarı yok', async () => {
    kur(yanitOf());
    const r = render(<SpaVeriTazeligi />);
    const satir = await screen.findByTestId('tazelik-kesif');
    expect(cagrilar).toEqual(['/api/nginx-console/spa-discovery/envanter/ozet?tazelik=1']);
    const kap = screen.getByTestId('spa-tazelik-satiri');
    expect(kap.textContent).toContain('SPA Applications');
    expect(kap.textContent).toContain('SPA Route Metrics Prometheus');
    expect(kap.textContent).toContain('SPA Route Metrics Dynatrace');
    expect(satir.textContent).toContain(GUN);
    expect(satir.getAttribute('data-bayat')).toBe('0');
    // Playbook adı ipucunda (iş adı kullanıcının AWX'teki adı).
    expect(satir.querySelector('[title]')?.getAttribute('title')).toContain(
      'openshift_spa_discovery.yml',
    );
    expect(screen.getByTestId('tazelik-dokum').textContent).toContain(
      '4 sunucu, en eski 2 saat önce',
    );
    expect(screen.getByTestId('tazelik-dokum').getAttribute('data-bayat')).toBe('0');
    expect(screen.getByTestId('spa-tazelik-uyarilari').textContent).toBe('');
    r.unmount();

    const vs = taze();
    vs.routeTrafik = { durum: 'bayat', sonGun: '2026-11-28' };
    vs.dynatrace = { durum: 'olculmedi' };
    vs.dokum = { ...vs.dokum, durum: 'bayat', taze: 3 };
    vs.ozet = { taze: 6, toplam: 9 };
    kur(yanitOf({ veriSagligi: vs }));
    render(<SpaVeriTazeligi />);
    const rt = await screen.findByTestId('tazelik-routeTrafik');
    expect([rt.getAttribute('data-bayat'), rt.textContent]).toEqual([
      '1',
      'SPA Route Metrics Prometheus 2026-11-28',
    ]);
    const dt = screen.getByTestId('tazelik-dynatrace');
    expect([dt.getAttribute('data-bayat'), dt.textContent]).toEqual([
      '1',
      'SPA Route Metrics Dynatrace okunamadı',
    ]);
    expect(dt.getAttribute('style')).toContain('var(--status-warning-text)');
    expect(screen.getByTestId('tazelik-dokum').getAttribute('data-bayat')).toBe('1');
    expect(screen.getByTestId('tazelik-kesif').getAttribute('data-bayat')).toBe('0');
  });

  it('VT1b kısmi kaynak da sarı (uyarı satırıyla aynı hüküm) ve nedeni zamanın yanında', async () => {
    const vs = taze();
    vs.routeTrafik = { durum: 'kismi', sonGun: GUN, kolonYok: true };
    vs.ozet = { taze: 8, toplam: 9 };
    expect(T.isZamani(T.VERI_ISLERI[1], vs)).toMatchObject({
      metin: `${GUN} (kısmi)`,
      bayat: true,
    });
    kur(yanitOf({ veriSagligi: vs }));
    render(<SpaVeriTazeligi />);
    const rt = await screen.findByTestId('tazelik-routeTrafik');
    expect([rt.getAttribute('data-bayat'), rt.textContent]).toEqual([
      '1',
      `SPA Route Metrics Prometheus ${GUN} (kısmi)`,
    ]);
    expect(rt.getAttribute('title')).toContain('conn_total kolonu yok');
    expect(screen.getByTestId('tazelik-kaynaklar').textContent).toContain(
      'OCP route trafiği: kısmi',
    );
  });

  it('VT2 keşif notları sunucunun hesabından: SPA olmayan, eşleşme kanıtı, taranamayan cluster', async () => {
    const n = kesifNotlari(
      [
        A('kart-ui'),
        A('bos-ui', { match_by: 'ad' }),
        A('api-svc', { is_spa: 0 }),
        A('esles-yok', { note: 'servis bulunamadi: x', is_spa: 0, match_by: '' }),
      ],
      [RUN('orocptest1', 'ok'), RUN('orocptest2', 'login', 'oc login rc=1')],
    );
    expect(n.spaDegil).toBe(1);
    kur(yanitOf({ kesifNotlari: n }));
    render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('spa-degil-notu')).textContent).toContain(
      '1 uygulama SPA değil',
    );
    const es = screen.getByTestId('tazelik-eslesme');
    expect(es.textContent).toContain('Eşleşme kanıtı:');
    // Oran yalnız eşleşenler üzerinden (eşleşmeyen satır paydaya girmez); azınlıkta soluk, uyarı değil.
    expect(es.textContent).toContain('2 satır servis selector’ü ile (kesin)');
    expect(es.textContent).toContain('1 satır yalnız ad benzerliği ile (zayıf — %33.3)');
    expect(es.textContent).not.toContain('Düzeltmesi');
    expect(es.getAttribute('style')).toContain('var(--text-muted)');
    const kapsam = screen.getByTestId('tazelik-kapsam');
    expect(kapsam.textContent).toContain('SPA keşfi kapsamı (2 cluster): 1 son koşuda tam tarandı');
    expect(kapsam.textContent).toContain(' · eksik: 1 cluster taranamadı');
    expect(kapsam.textContent).toContain('orocptest2');
    expect(kapsam.getAttribute('title')).toContain('orocptest2: giriş yapılamadı');
    expect(kapsam.getAttribute('title')).toContain('oc login rc=1');
    expect(kapsam.getAttribute('style')).toContain('var(--status-danger-text)');
  });

  it('VT2b sayı gelmeyen not çizilmez; tam tarama ve kesin eşleşmede kapsam / kanıt satırı yok', async () => {
    const n = kesifNotlari([A('kart-ui')], [RUN('orocptest1', 'ok')]);
    kur(
      yanitOf({
        kesifNotlari: { ...n, platformHidden: { routes: 0, namespaces: 0 }, rpKapsam: null },
      }),
    );
    render(<SpaVeriTazeligi />);
    await screen.findByTestId('tazelik-kesif');
    expect(screen.queryByTestId('spa-degil-notu')).toBeNull();
    expect(screen.queryByTestId('tazelik-eslesme')).toBeNull();
    expect(screen.queryByTestId('tazelik-kapsam')).toBeNull();
    expect(screen.queryByTestId('tazelik-kapsam-disi')).toBeNull();
    expect(screen.getByTestId('spa-tazelik-uyarilari').textContent).toBe('');
  });

  it('VT3 ad benzerliği baskınsa uyarı ve yetki sebebi; platform namespace notu', async () => {
    const n = kesifNotlari(
      [A('a1', { match_by: 'ad' }), A('a2', { match_by: 'ad' }), A('a3')],
      [RUN('orocptest1', 'ok')],
    );
    kur(yanitOf({ kesifNotlari: { ...n, platformHidden: { routes: 12, namespaces: 3 } } }));
    render(<SpaVeriTazeligi />);
    const es = await screen.findByTestId('tazelik-eslesme');
    expect(es.textContent).toContain('(zayıf — %66.7)');
    expect(es.textContent).toContain('Düzeltmesi kod değil yetki: services (get/list) okuma izni.');
    expect(es.getAttribute('style')).toContain('var(--status-warning-text)');
    expect(screen.getByTestId('tazelik-kapsam-disi').textContent).toContain(
      "OpenShift platform namespace'leri kapsam dışı (3 namespace, 12 route)",
    );
  });

  it('VT4 SPA keşfi sağlık notu (kesifSaglikNotu) ve satırda gösterimi', async () => {
    expect(T.kesifSaglikNotu(undefined)).toBeNull();
    expect(T.kesifSaglikNotu({ durum: 'taze' })).toBeNull();
    expect(T.kesifSaglikNotu({ durum: 'bayat', taze: 7, toplam: 10 })).toBe(
      'SPA keşfi 3 cluster’da güncel değil; sayılar eski olabilir.',
    );
    expect(T.kesifSaglikNotu({ durum: 'kismi' })).toBe(
      'SPA keşfi kurum ayarındaki bazı cluster’ları taramadı; sayılar en az.',
    );
    expect(T.kesifSaglikNotu({ durum: 'olculmedi' })).toBe(
      'SPA keşfi hiçbir cluster taramamış; sayılar ölçülemedi.',
    );
    expect(T.kesifSaglikNotu({ durum: 'okunamadi' })).toBe(
      'SPA keşfi okunamadı; sayılar ölçülemedi.',
    );
    // Cluster'lar sorunsuz ama iş koşmayı bıraktı (sunucu son koşunun yaşını ölçer): son koşu günüyle.
    expect(T.kesifSaglikNotu({ durum: 'bayat', taze: 2, toplam: 2, sonKosu: '2026-11-01' })).toBe(
      'SPA keşfinin son koşusu 2026-11-01; sayılar eski olabilir.',
    );
    const vs = taze();
    vs.kesif = { durum: 'kismi', taze: 2, toplam: 2, sonKosu: GUN };
    vs.ozet = { taze: 8, toplam: 9 };
    kur(yanitOf({ veriSagligi: vs }));
    const r = render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('tazelik-kesif-notu')).textContent).toBe(
      'SPA keşfi kurum ayarındaki bazı cluster’ları taramadı; sayılar en az.',
    );
    r.unmount();
    // Bayat da satırda: iş koşmayı bıraktıysa kapsam satırı yok, not ve sarı zaman söyler.
    const eski = taze();
    eski.kesif = { durum: 'bayat', taze: 2, toplam: 2, sonKosu: '2026-11-01' };
    eski.ozet = { taze: 8, toplam: 9 };
    kur(yanitOf({ veriSagligi: eski }));
    render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('tazelik-kesif-notu')).textContent).toBe(
      'SPA keşfinin son koşusu 2026-11-01; sayılar eski olabilir.',
    );
    const k = screen.getByTestId('tazelik-kesif');
    expect([k.getAttribute('data-bayat'), k.textContent]).toEqual([
      '1',
      'SPA Applications 2026-11-01',
    ]);
  });

  it('VT5 taze olmayan veri sağlığı kaynakları tek satırda, Bulgular ile aynı sıra; ayrıntı ipucunda', async () => {
    const vs = taze();
    vs.npDizin = {
      durum: 'kismi',
      olculen: 1,
      toplam: 2,
      taranmayan: [{ host: 'ORNGXT33', ortam: 'test', durum: 'taranmadi' }],
      taranmayanToplam: 1,
    };
    vs.nd = { durum: 'okunamadi', sebep: 'nd db yok' };
    vs.ozet = { taze: 7, toplam: 9 };
    expect(T.tazeOlmayanKaynaklar(vs)).toEqual(['nd', 'npDizin']);
    kur(yanitOf({ veriSagligi: vs }));
    render(<SpaVeriTazeligi />);
    const k = await screen.findByTestId('tazelik-kaynaklar');
    expect(k.textContent).toBe(
      'Veri: 7/9 kaynak taze — networkDomain: okunamadı · Non-PROD dizin taraması: kısmi',
    );
    const ipucu = [...k.querySelectorAll('[title]')].map((x) => x.getAttribute('title'));
    expect(ipucu[0]).toBe('nd db yok');
    expect(ipucu[1]).toContain('Non-PROD ölçülemeyen sunucu: ORNGXT33 (TEST, taranmadı)');
  });

  it('VT6 filo uyarıları: okunamadı, iki filoda sunucu, boş filo, sayı farkı; dışarıda kalanlar bilgi', async () => {
    kur(
      yanitOf({
        filo: {
          hata: null,
          beklenen: 6,
          uyarilar: [
            { kod: 'filo_kesisimi', host: 'ORNGXP40', filolar: ['glomo', 'intranet'] },
            { kod: 'bos_filo', filo: 'nonglomo' },
            { kod: 'beklenmeyen_sayi', filo: 'glomo', sayi: 5, beklenen: 6 },
          ],
          haric: [{ host: 'ORNGXP99', filo: 'intranet', neden: 'prod-degil' }],
        },
      }),
    );
    const r = render(<SpaVeriTazeligi />);
    const f = await screen.findByTestId('filo-uyarilari');
    expect(f.textContent).toContain('ORNGXP40 birden çok filoda: Glomo, Intranet');
    expect(f.textContent).toContain('Non-Glomo filosunda hiç sunucu yok (kurum ayarı).');
    expect(f.textContent).toContain('Glomo filosunda 5 sunucu var, beklenen 6.');
    // Filo dışında kalanlar sorun değil: satır çizilmez, döküm ipucunda.
    expect(screen.getByTestId('spa-veri-tazeligi').textContent).not.toContain('Filo dışında');
    expect(
      screen.getByTestId('tazelik-dokum').querySelector('[title]')?.getAttribute('title'),
    ).toContain('Filo dışında kalan sunucular: ORNGXP99 (Intranet: PROD değil)');
    r.unmount();
    // Yalnız filo dışında kalan sunucu varsa (sorun yok) filo uyarısı satırı hiç yok.
    kur(
      yanitOf({
        filo: {
          hata: null,
          beklenen: null,
          uyarilar: [],
          haric: [{ host: 'ORNGXP99', filo: 'intranet', neden: 'prod-degil' }],
        },
      }),
    );
    const r2 = render(<SpaVeriTazeligi />);
    await screen.findByTestId('tazelik-kesif');
    expect(screen.queryByTestId('filo-uyarilari')).toBeNull();
    expect(screen.getByTestId('spa-tazelik-uyarilari').textContent).toBe('');
    r2.unmount();
    kur(yanitOf({ filo: { hata: 'ayar yok', uyarilar: [], haric: [], beklenen: null } }));
    render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('filo-uyarilari')).textContent).toContain(
      'Filo listesi kurum ayarından okunamadı: ayar yok',
    );
  });

  it('VT7 reverse proxy kaynakları yalnız sorun varsa', async () => {
    const n = kesifNotlari([A('kart-ui')], [RUN('orocptest1', 'ok')]);
    kur(
      yanitOf({
        kesifNotlari: {
          ...n,
          rpKapsam: {
            configTarih: GUN,
            dizinTarih: GUN,
            trafikTarih: GUN,
            upsTarih: GUN,
            proxyKolonu: true,
            tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'okunamadi' },
            hostlar: [
              { host: 'ORNGXP60', env: 'PROD', rol: 'prod-yeni', taranan: true, trafik: 'var' },
            ],
            taranmayan: { TEST: ['ORRVPT01'] },
            cozulemeyen: {},
            belirsiz: 0,
            hostKipi: false,
            envanterOkunamadi: true,
            dynatraceOkunamadi: false,
          },
        },
      }),
    );
    render(<SpaVeriTazeligi />);
    const u = await screen.findByTestId('spa-tazelik-uyarilari');
    expect(within(u).getByTestId('tazelik-rp-tablo').textContent).toContain('upstream okunamadı');
    expect(u.textContent).toContain('ORRVPT01 son taramada yok → TEST için "tanımsız"');
    expect(within(u).getByTestId('rp-host-kipi-yok')).toBeTruthy();
    expect(u.textContent).toContain('Route envanteri okunamadı');
    expect(u.textContent).not.toContain('Dynatrace ölçümü okunamadı');
  });

  it('VT8 uç okunamadı ya da beklenen biçimde değil: hata satırı, boş görünmez', async () => {
    kur({ ok: false, message: 'yetki yok' }, 403);
    const r = render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('tazelik-hata')).textContent).toBe(
      'Veri tazeliği okunamadı: yetki yok',
    );
    expect(screen.getByTestId('tazelik-kesif').textContent).toBe('SPA Applications okunamadı');
    expect(screen.getByTestId('tazelik-dokum').textContent).toBe('Nginx Hub dökümü okunamadı');
    r.unmount();
    kur({ ok: true });
    render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('tazelik-hata')).textContent).toContain(
      'beklenen biçimde değil',
    );
  });

  it('VT9 bölümün "Yenile"si (özet fresh=1) satırı yeniden okutur; fresh olmayan okuma okutmaz', async () => {
    kur(yanitOf());
    render(<SpaVeriTazeligi />);
    expect((await screen.findByTestId('tazelik-kesif')).textContent).toContain(GUN);
    // Bölüm özeti fresh olmadan okudu: satır yeniden okunmaz.
    await act(async () => {
      await nginxConsoleApi.spaEnvanterOzeti(false);
    });
    expect(cagrilar.filter((u) => u.endsWith('?tazelik=1'))).toHaveLength(1);
    // Bölüm "Yenile" (fresh=1) başarılı: sunucu hesabı tazelendi, satır aynı hesabı yeniden okur.
    const vs = taze();
    vs.routeTrafik = { durum: 'bayat', sonGun: '2026-11-28' };
    vs.ozet = { taze: 8, toplam: 9 };
    const yeni = yanitOf({ veriSagligi: vs });
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) => {
        cagrilar.push(String(u));
        return json(
          String(u).includes('tazelik=1') ? yeni : { ok: true, satirlar: [], veriSagligi: vs },
        );
      }),
    );
    await act(async () => {
      await nginxConsoleApi.spaEnvanterOzeti(true);
    });
    await waitFor(() =>
      expect(screen.getByTestId('tazelik-routeTrafik').getAttribute('data-bayat')).toBe('1'),
    );
    expect(cagrilar.filter((u) => u.endsWith('?tazelik=1'))).toHaveLength(2);
    expect(cagrilar).toContain('/api/nginx-console/spa-discovery/envanter/ozet?fresh=1');
  });
});
