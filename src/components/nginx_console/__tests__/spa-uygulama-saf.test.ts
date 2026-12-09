// spa-uygulama-saf.test.ts — SPA Uygulamaları › Uygulamalar'ın saf kararları (2026-12-04, yeniden yapım 3. aşama;
// spaUygulamaPaketSaf.ts) ve SPA özet satırının sorun çipleri / neden cümleleri (spaEnvanterOzetSaf.ts).
//
// Bulgular bölümü (spa-envanter-ozet.test.tsx) 2026-12-04'te kalktı; KALAN davranışı kilitleyen testleri buraya
// taşındı (OZ3, OZ10, OZ12, OZ12b, OZ16, OZ17, OZ18, OZ19, OZ21, OZ23, OZ24'ün çip / neden / süzgeç kısımları).
//   US1 Sorun süzgeci adreste: ?sorun= / eski ?soru= okunur; eski alt kartlar (s4 / s5 / np4 / np5 / np45) "Yanlış
//       filo"ya, eski kartlar (s7 / s8 / ocp / rs) kendi adıyla düşer; geçersiz değer "tümü"; yazınca soru silinir
//   US2 sorunaUyar: kaynak `onem.sorunlar`; "Yanlış filo" PROD s45 + non-PROD np45; bilgi kartı (ocp) süzgece uyar
//       ama sorun sayılmaz; özet satırı olmayan / okunamayan yalnız "ölçülemedi"de ("sorunsuz" DEĞİL)
//   US3 sorunCipleri: ölçülemedi "yok" / "0" yazmaz; zayıf kanıt kırmızı üretmez; uyumsuz (güçlü) kırmızı; yalnız
//       eski RP tanımı yön rozeti ve boş parantez üretmez; non-PROD yanlış Nginx ortam adıyla; non-PROD ölçülemedi
//       rozet almaz; S9 çipi
//   US4 nedenler: SPA değil "uygulanamaz" (ölçülemedi değil); eşlenik / eski RP ölçülemedi; non-PROD düz kurulum ve
//       route'suz RP; S9 cümlesi kaynağı söyler
//   US5 Nginx hücresi: birden çok servis (Glomo + Openbanking) her biri kendi eşitliğiyle (eksik ayrı); servis tanımı
//       yoksa özet hükmü; non-PROD npKurulum; ölçülemedi / kapsam dışı "yok" yazmaz
//   US6 Sürüm hücresi: aynı / farklı açık hüküm; cluster'lar farklı ve ölçülemedi "karşılaştırılamadı"; non-PROD
//       kapsam dışı (0 / aynı DEĞİL); paket yoksa hüküm yok
//   US7 route kapsamı, atıl, ekip metni, I13 non-PROD karşılığı (eşleşme yoksa "eşlenemedi")
//   US8 bölüm çözümü: eski `bolum=bulgular` ve sorun parametreli eski derin linkler Uygulamalar'ı açar
//   US9 satır açılımı neden cümleleri (OZ16 / OZ18 / OZ19 / OZ21'den taşındı): 404 riski DNS geçiş cümleleri, sınıf
//       cümlesi, olculemeyenler'in 404'ü, konfigKodu / eslenikAlan, ocpSebebi ve "OCP sürümü", route'suz / uzun route
//   US10 (2026-12-08) Sürüm: Nginx dökümü bayatsa son bilinen sürüm "(bayat)" ekiyle, hükümsüz (aynı / farklı DEĞİL)
//   US14 (2026-12-08) route envanteri trafiği (Trafik Durumu / İstek / Bağlantı).
//   US15 (2026-12-08) CORS / NO_CACHE sütunu: servislerde aynı karar tek hücre (servis adları ipucunda), farklıysa
//        servis başına; PROD dışı ve tanımı olmayan "—" (yok DEĞİL); servis envanteri okunamazsa ölçülemedi
//   US16 (2026-12-09) CORS / NO_CACHE ölçülemedi ipucu ölçülemeyen sunucuların nedenini yazar (dökülmeyen conf yolu)
//   US13 (2026-12-08) RVP location: servis başına yol + istek (rpYer), çelişkide de.
//   US11 (2026-12-08) RVP Durumu: servis başına okunur ad + istek; tanımlı değil / ölçülemedi / kapsam dışı / — ayrı;
//        eski yanıt (rpServisIstek yok) çok servisliyse ölçülemedi; intranet çelişkisi servisleriyle
//   US12 (2026-12-08) Eşitle: fark yalnız taze ölçümle; bayat / okunamayan / özette yok "ölçülemedi" (fark yok DEĞİL);
//        PROD dışı kapsam dışı
import { describe, it, expect } from 'vitest';
import {
  spaUygulamaDoldur,
  type NcServisEnvanter,
  type NcServisSatiri,
  type SpaOzetFiloKurulum,
  type SpaOzetNpKurulum,
  type SpaOzetOcpSurum,
  type SpaOzetSatir
} from '@/api/nginxConsoleApi';
import * as Z from '@/components/nginx_console/spaEnvanterOzetSaf';
import * as U from '@/components/nginx_console/spaUygulamaPaketSaf';
import type { OzetBagi } from '@/components/nginx_console/spaInternetEnvanterSaf';

const filoK = (
  id: 'glomo' | 'nonglomo' | 'intranet',
  o: Partial<SpaOzetFiloKurulum> = {}
): SpaOzetFiloKurulum => ({
  id,
  n: 2,
  servisEdilebilir: 0,
  kismi: 0,
  yok: 2,
  duzPaket: 0,
  olculemedi: 0,
  var: false,
  durum: 'yok',
  sebepler: {},
  ...o
});

/** Özet satırı: varsayılan temiz PROD intranet SPA (ns '-prod' ile bitmiyorsa TEST). */
function satir(ns: string, app: string, o: Partial<SpaOzetSatir> = {}): SpaOzetSatir {
  const prod = ns.endsWith('-prod');
  return {
    anahtar: `${ns}|${app}`,
    ortam: prod ? 'prod' : 'test',
    namespace: ns,
    uygulama: app,
    nginxKaniti: 'guclu',
    zayifSebep: null,
    adKalibi: false,
    routeDurumu: 'var',
    routesuz: null,
    route: {
      sinif: 'intranet',
      uzun: 1,
      passthrough: 0,
      reencrypt: 1,
      edge: 0,
      tlsYok: 0,
      bos: 0,
      kisaDns: 0,
      ozel: 0,
      hostOkunmadi: 0
    },
    nd: {
      deger: 'intranet',
      ham: 'intranet',
      durum: 'var',
      olculdu: true,
      bayat: false,
      sebep: null,
      okumaZamani: null,
      eksikCluster: 0
    },
    sinif: {
      sinif: 'intranet',
      isSinifi: 'intranet',
      sinifKaynak: 'nd+route',
      uyumsuzluk: null,
      uyarilar: [],
      kip: 'gecis'
    },
    agSinifi: { deger: 'intranet', kaynak: 'nd', sebep: null },
    deploy: prod
      ? {
          durum: 'tam',
          seviye: 'ok',
          beklenenFilo: 'intranet',
          beklenenSebep: null,
          bulunduguFilolar: ['intranet'],
          uyarilar: [],
          eskiRpProxy: false,
          filolar: {
            glomo: filoK('glomo'),
            nonglomo: filoK('nonglomo'),
            intranet: filoK('intranet', { servisEdilebilir: 2, yok: 0, var: true, durum: 'tam' })
          }
        }
      : null,
    surum: prod
      ? {
          durum: 'ayni',
          fark: [],
          filolar: {
            intranet: {
              durum: 'ayni',
              fark: [],
              olculen: 2,
              toplam: 2,
              cogunluk: '1.0.0',
              eksikTaze: 0,
              eksikBayat: 0,
              varyantlar: [{ version: '1.0.0', sayi: 2 }]
            }
          }
        }
      : null,
    yerlesim: prod ? { durum: 'uygun', seviye: 'ok', yon: 'S4', kodlar: [], filolar: [] } : null,
    config: prod
      ? { durum: 'ok', kodlar: [], sorunluSunucu: 0, nginxTDusen: 0, filolar: ['intranet'] }
      : null,
    esleniklik: prod
      ? { durum: 'esit', filolar: { intranet: { durum: 'esit', alanlar: [] } }, nd: null }
      : null,
    s8: prod
      ? {
          aday: false,
          hukum: null,
          seviye: null,
          risk404: false,
          intranetRisk: false,
          uzunPassthrough: 0,
          yalnizRoute: false,
          intranetFilo: 'tam',
          eskiRpTrafigi: false
        }
      : null,
    trafik: {
      istek: 'var',
      reqShown: 50,
      pencereGun: 35,
      scanDate: '2026-11-30',
      servis: 1,
      olcum: null,
      rp: 'uygulanamaz',
      rpIstek: 'uygulanamaz',
      rpReq7: null,
      eskiRpTanimli: false,
      eskiRpProxy: false
    },
    ocpSurum: null,
    nginxKurulum: prod ? { durum: 'var', duzPaket: false } : null!,
    onem: { puan: 0, sorunlar: [] },
    ...o
  };
}

const KART = satir('kart-prod', 'kart-ui');
const ODEME = satir('odeme-prod', 'odeme-ui', {
  sinif: { ...KART.sinif, sinif: 'internet', isSinifi: 'internet' },
  deploy: { ...KART.deploy!, durum: 'yok', seviye: 'uyari', bulunduguFilolar: [] },
  s8: {
    ...KART.s8!,
    aday: true,
    hukum: '404-riski',
    seviye: 'ihlal',
    risk404: true,
    uzunPassthrough: 2,
    intranetFilo: 'yok'
  },
  onem: { puan: 576, sorunlar: ['s8', 's2'] }
});
const HESAP = satir('hesap-prod', 'hesap-ui', {
  yerlesim: {
    durum: 'ihlal',
    seviye: 'ihlal',
    yon: 'S4',
    kodlar: ['intranet-internet-sunucuda'],
    filolar: ['glomo']
  },
  surum: { ...KART.surum!, durum: 'surum-farkli', fark: ['version'] },
  onem: { puan: 288, sorunlar: ['s45', 's3'] }
});
// networkDomain internet + uzun reencrypt: sınıf networkDomain'den, çelişki S1 bulgusu.
const KREDI = satir('kredi-prod', 'kredi-ui', {
  sinif: {
    ...KART.sinif,
    sinif: 'internet',
    isSinifi: 'internet',
    sinifKaynak: 'nd',
    uyumsuzluk: { nd: 'internet', route: 'intranet' }
  },
  onem: { puan: 8, sorunlar: ['s1'] }
});
const OLC = satir('olc-prod', 'olc-ui', {
  deploy: {
    ...KART.deploy!,
    durum: 'olculemedi',
    seviye: 'olculemedi',
    bulunduguFilolar: []
  },
  surum: { durum: 'olculemedi', fark: [], filolar: {} },
  onem: { puan: 1, sorunlar: [] }
});

const taraf = (o: Partial<SpaOzetNpKurulum['internet']> = {}): SpaOzetNpKurulum['internet'] => ({
  n: 2,
  taranan: 2,
  var: 0,
  iz: 0,
  olculemeyen: 0,
  durum: 'yok',
  ...o
});
const npK = (o: Partial<SpaOzetNpKurulum> = {}): SpaOzetNpKurulum => ({
  kapsam: 'olculdu',
  sebep: null,
  internet: taraf(),
  intranet: taraf({ n: 1, taranan: 1 }),
  ortamDisi: 0,
  rpTanim: false,
  ...o
});
const PANEL = satir('panel-test', 'panel-ui', {
  npKurulum: npK({
    internet: taraf({ var: 1, durum: 'var' }),
    intranet: taraf({ n: 1, taranan: 1, var: 1, durum: 'var' })
  }),
  yerlesim: {
    durum: 'ihlal',
    seviye: 'ihlal',
    yon: 'S4',
    kodlar: ['intranet-internet-sunucuda'],
    filolar: ['np-internet'],
    sunucular: ['ORNGXT33'],
    kaynak: 'dizin-taramasi',
    sebep: null
  },
  nginxKurulum: { durum: 'var', duzPaket: false, sebep: null },
  onem: { puan: 256, sorunlar: ['np45'] }
});
const NPOLC = satir('olcnp-test', 'olcnp-ui', {
  npKurulum: npK({
    kapsam: 'olculemedi',
    sebep: 'taranmadi',
    internet: taraf({ taranan: 0, olculemeyen: 2, durum: 'olculemedi' })
  }),
  yerlesim: {
    durum: 'olculemedi',
    seviye: 'olculemedi',
    yon: 'S4',
    kodlar: [],
    filolar: [],
    sunucular: ['ORNGXT33', 'ORNGXT34'],
    kaynak: 'dizin-taramasi',
    sebep: 'taranmadi'
  },
  nginxKurulum: { durum: 'olculemedi', duzPaket: false, sebep: 'tarama-eksik' },
  onem: { puan: 0, sorunlar: [] }
});

const bag = (s: SpaOzetSatir): OzetBagi => ({ durum: 'satir', satir: s });
const SATIR_YOK: OzetBagi = { durum: 'satir-yok' };

describe('Uygulamalar saf kararları', () => {
  it('US1 Sorun süzgeci adreste: sorun / eski soru okunur, eski kartlar düşer, yazınca soru silinir', () => {
    const oku = (q: string) => U.sorunOku(new URLSearchParams(q));
    expect(oku('')).toBe('tumu');
    expect(oku('sorun=s6')).toBe('s6');
    expect(oku('sorun=s9')).toBe('s9');
    // Eski Bulgular süzgeci virgüllü liste taşırdı: ilk geçerli seçenek.
    expect(oku('sorun=zz,s2,s3')).toBe('s2');
    // Eski kart parametresi; alt kartlar "Yanlış filo"ya.
    for (const k of ['s4', 's5', 's45', 'np4', 'np5', 'np45']) {
      expect(oku(`soru=${k}`), k).toBe('s45');
    }
    // Altı soruda olmayan eski kartlar kendi adıyla (sessizce "tümü"ne düşmez).
    for (const k of ['s7', 's8', 'ocp', 'rs']) {
      expect(oku(`soru=${k}`), k).toBe(k);
    }
    expect(U.sorunAdi('s8')).toBe('404 riski');
    expect(oku('soru=x9&sorun=yy')).toBe('tumu');
    expect(oku('sorun=olculemedi')).toBe('olculemedi');
    const p = U.sorunYaz(new URLSearchParams('tab=spadiscovery&soru=s8&baska=1'), 's3');
    expect([p.get('soru'), p.get('sorun'), p.get('baska'), p.get('tab')]).toEqual([
      null,
      's3',
      '1',
      'spadiscovery'
    ]);
    expect(U.sorunYaz(p, 'tumu').has('sorun')).toBe(false);
    // Altı soru, kullanıcı kararındaki sırayla (I53).
    expect(U.SORUN_SECENEKLERI.map((o) => o.id)).toEqual(['s2', 's3', 's45', 's6', 's1', 's9']);
  });

  it('US2 sorunaUyar: onem.sorunlar; Yanlış filo s45 + np45; bilgi kartı sorun sayılmaz; özetsiz yalnız ölçülemedi', () => {
    expect(U.sorunaUyar(bag(HESAP), 's45')).toBe(true);
    expect(U.sorunaUyar(bag(HESAP), 's3')).toBe(true);
    expect(U.sorunaUyar(bag(HESAP), 's2')).toBe(false);
    expect(U.sorunaUyar(bag(PANEL), 's45'), 'non-PROD np45 Yanlış filo değil').toBe(true);
    expect(U.sorunaUyar(bag(ODEME), 's8')).toBe(true);
    expect(U.sorunaUyar(bag(KREDI), 's1')).toBe(true);
    // Bilgi kartı (OZ17): süzgece uyar, ama satır sorunlu değil (çip yok).
    const bilgili = { ...KART, onem: { puan: 0, sorunlar: [], bilgiler: ['ocp'] } };
    expect(U.sorunaUyar(bag(bilgili), 'ocp')).toBe(true);
    expect(Z.sorunCipleri(bilgili)).toEqual([]);
    expect(U.sorunaUyar(bag(KART), 'ocp')).toBe(false);
    // Özet satırı yok / okunamadı: hiçbir soruya uymaz, "ölçülemedi"ye uyar; yükleniyor hiçbirine.
    for (const b of [SATIR_YOK, { durum: 'hata', sebep: 'x' } as OzetBagi]) {
      for (const o of U.SORUN_SECENEKLERI) {
        expect(U.sorunaUyar(b, o.id), o.id).toBe(false);
      }
      expect(U.sorunaUyar(b, 'olculemedi')).toBe(true);
    }
    expect(U.sorunaUyar({ durum: 'yukleniyor' }, 'olculemedi')).toBe(false);
    expect(U.sorunaUyar(bag(KART), 'olculemedi')).toBe(false);
    expect(U.sorunaUyar(SATIR_YOK, 'tumu')).toBe(true);
  });

  it('US3 sorunCipleri: ölçülemedi, zayıf kanıt, uyumsuz, eski RP, non-PROD, S9', () => {
    // OZ3: ölçülemedi "yok" ya da "0" yazmaz.
    const olc = Z.sorunCipleri(OLC)
      .map((c) => c.metin)
      .join(' | ');
    expect(olc).toContain('ölçülemedi: deploy, sürüm');
    expect(olc).not.toMatch(/\byok\b/);
    // OZ12: zayıf kanıt hiçbir rozette kırmızı üretmez; güçlü kanıtta uyumsuz kırmızı.
    const zayif: SpaOzetSatir = {
      ...HESAP,
      nginxKaniti: 'zayif',
      zayifSebep: 'imaj',
      sinif: { ...KREDI.sinif },
      yerlesim: {
        durum: 'ihlal',
        seviye: 'dogrulanmali',
        yon: 'S4',
        kodlar: ['intranet-internet-sunucuda', 'internet-rp-yayinda'],
        filolar: ['glomo']
      },
      config: { ...HESAP.config!, durum: 'sorunlu', kodlar: ['NGINX_T_FAIL'], sorunluSunucu: 1 },
      surum: { ...HESAP.surum!, durum: 'surum-farkli' },
      onem: { puan: 2, sorunlar: ['s45', 's6', 's3', 's1'] }
    };
    const cipler = Z.sorunCipleri(zayif);
    expect(cipler.length).toBeGreaterThanOrEqual(5);
    expect(cipler.filter((c) => c.ton === 'danger').map((c) => c.metin)).toEqual([]);
    expect(Z.sorunCipleri(KREDI).find((c) => c.metin === 'networkDomain ≠ route')!.ton).toBe(
      'danger'
    );
    // Yalnız eski RP tanımı: yön rozeti ve boş parantez yok.
    const rpYalniz: SpaOzetSatir = {
      ...KART,
      yerlesim: {
        durum: 'ihlal',
        seviye: 'ihlal',
        yon: 'S4',
        kodlar: ['internet-rp-yayinda'],
        filolar: []
      },
      onem: { puan: 256, sorunlar: ['s45'] }
    };
    expect(Z.sorunCipleri(rpYalniz).map((c) => c.metin)).toEqual(['eski internet RP’de yayında']);
    // OZ23: non-PROD yanlış Nginx ortam adıyla, sunucu ipucunda; ölçülemeyen non-PROD rozet almaz (karar 5).
    const np = Z.sorunCipleri(PANEL);
    expect(np.map((c) => c.metin)).toEqual(['intranet uygulama internet Nginx’te (TEST)']);
    expect(np[0].title).toBe('ORNGXT33');
    expect(Z.sorunCipleri(NPOLC)).toEqual([]);
    // S9 (2026-12-04): kurulu ama route'tan istek; kaynak ipucunda.
    const s9 = Z.sorunCipleri({
      ...KART,
      trafik: {
        ...KART.trafik,
        route: {
          durum: 'var',
          ilgili: 2,
          var: 1,
          yok: 1,
          olculemedi: 0,
          sebepler: {},
          passthroughVar: 0,
          req7: 40,
          conn7: null,
          reqSon: 4,
          connSon: null,
          sonGun: '2026-12-03',
          genisPencere: false
        }
      },
      onem: { puan: 4, sorunlar: ['s9'] }
    });
    expect(s9.map((c) => c.metin)).toEqual(['Nginx’te kurulu, route’tan hâlâ istek alıyor']);
    expect(s9[0].ton).toBe('warning');
    expect(s9[0].title).toContain(
      'route düzeyi (OCP router, 1/2 ilgili route istek aldı, 7 gün 40)'
    );
  });

  it('US4 nedenler: SPA değil uygulanamaz; eşlenik / eski RP ölçülemedi; non-PROD düz kurulum ve route’suz RP; S9', () => {
    const ned = (x: SpaOzetSatir) =>
      Object.fromEntries(Z.nedenler(x).map((n) => [n.baslik, n.cumle]));
    // OZ10: 404 riski cümlesi.
    expect(ned(ODEME)['404 riski']).toContain('404 riski');
    // OZ12b: SPA olmayan satırda sınıfa bağlı hüküm UYGULANAMAZ ("ölçülemedi" yazılmaz).
    const spaDegil: SpaOzetSatir = {
      ...KART,
      nginxKaniti: 'yok',
      yerlesim: null,
      s8: null,
      npKurulum: null
    };
    const p = ned(spaDegil);
    expect(p['Yerleşim']).toBe('Uygulanamaz (SPA değil).');
    expect(p['404 riski']).toBe('Uygulanamaz (SPA değil).');
    const npDegil = ned({ ...spaDegil, ortam: 'test' });
    expect(npDegil['Yerleşim']).toBe('Uygulanamaz (SPA değil).');
    for (const c of [...Object.values(p), ...Object.values(npDegil)]) {
      expect(c).not.toMatch(/Ölçülemedi/);
    }
    expect(ned({ ...spaDegil, nginxKaniti: 'olculemedi' })['404 riski']).toBe(
      'Ölçülemedi (SPA olup olmadığı bilinmiyor).'
    );
    expect(ned({ ...spaDegil, ortam: 'test', nginxKaniti: 'olculemedi' })['Non-PROD Nginx']).toBe(
      'SPA olup olmadığı ölçülemedi; non-PROD Nginx kurulumu aranmadı.'
    );
    // OZ12: yalnız eski RP tanımı "internet filosunda (" ya da boş parantez yazmaz.
    const rpYalniz: SpaOzetSatir = {
      ...KART,
      yerlesim: {
        durum: 'ihlal',
        seviye: 'ihlal',
        yon: 'S4',
        kodlar: ['internet-rp-yayinda'],
        filolar: []
      }
    };
    const yer = ned(rpYalniz)['Yerleşim'];
    expect(yer).not.toContain('()');
    expect(yer).not.toContain('internet filosunda (');
    expect(yer).toContain('eski internet RP');
    // Eşlenik: networkDomain ölçülemedi "farklı" denmez; ölçülemeyen boş filo "." bırakmaz.
    const es = (e: SpaOzetSatir['esleniklik']) => ned({ ...KART, esleniklik: e })['Eşlenik'];
    expect(es({ durum: 'olculemedi', filolar: {}, nd: 'olculemedi' })).toContain('ölçülemedi');
    expect(es({ durum: 'olculemedi', filolar: {}, nd: 'olculemedi' })).not.toContain('farklı');
    expect(es({ durum: 'olculemedi', filolar: {}, nd: null }).length).toBeGreaterThan(5);
    expect(Z.surumCipi('uygulanamaz').metin).toBe('paket dizini yok');
    expect(ned({ ...ODEME, s8: { ...ODEME.s8!, eskiRpTrafigi: null } })['404 riski']).toContain(
      'Eski RP ölçülemedi'
    );
    // OZ24: düz (flat) kurulum dizin taramasında görünmez: "uygun" yazılmaz; route'suz RP ölçülemez.
    const np = (o: Partial<SpaOzetSatir>) =>
      satir('panel-test', 'panel-ui', {
        npKurulum: npK({
          internet: taraf(),
          intranet: taraf({ n: 1, taranan: 1, var: 1, durum: 'var' }),
          rpTanim: null
        }),
        yerlesim: {
          durum: 'paketli-uygun',
          seviye: 'ok',
          yon: 'S4',
          kodlar: [],
          filolar: [],
          sunucular: [],
          kaynak: 'dizin-taramasi',
          sebep: 'duz-paket-olculmedi'
        },
        ...o
      });
    const pu = ned(np({}))['Yerleşim'];
    expect(pu).toContain('düz (flat) kurulum bu taramada görünmez');
    expect(pu).not.toContain('Yalnız kendi tarafının');
    const rs = np({
      routeDurumu: 'yok',
      yerlesim: {
        ...np({}).yerlesim!,
        durum: 'olculemedi',
        seviye: 'olculemedi',
        sebep: 'rp-olculemedi'
      }
    });
    expect(ned(rs)['Yerleşim']).toContain('Route’suz');
    expect(ned(rs)['Non-PROD Nginx']).toContain('internet RP tanımı ölçülemez (route’suz');
    expect(ned(np({}))['Non-PROD Nginx']).toContain('internet RP tanımı ölçülemedi');
    expect(Z.routeSebebi('ilgi-bilinmiyor')).toContain('host’u okunmadı');
    // S9: yalnız sorunlarda varsa; route ölçülemediyse kaynak Dynatrace.
    expect(ned(KART)['Route isteği']).toBeUndefined();
    expect(ned({ ...KART, onem: { puan: 4, sorunlar: ['s9'] } })['Route isteği']).toContain(
      'Dynatrace (route düzeyi ölçülemedi)'
    );
  });
});

// ── Nginx hücresi (servis envanteri) ──────────────────────────────────────────────────────
const HOSTLAR = ['ORNGXP40', 'ORNGXP41', 'ORNGXP42'];
const hucre = (paket: 'var' | 'yok', version = '1.2.3', tanim: 'var' | 'yok' = 'var') => ({
  tanim,
  paket,
  version: paket === 'var' ? version : null,
  versionZamani: null,
  imza: tanim === 'var' ? 'i1' : null
});
function servisSatiri(
  ns: string,
  app: string,
  hucreler: Record<string, ReturnType<typeof hucre>>,
  o: Partial<NcServisSatiri> = {}
): NcServisSatiri {
  const vars = Object.entries(hucreler).filter(([, c]) => c.paket === 'var');
  const versiyonlar = [...new Set(vars.map(([, c]) => c.version))];
  return {
    key: `${ns}|${app}`,
    ns,
    app,
    hucreler,
    tanimDurumu: Object.values(hucreler).some((c) => c.tanim === 'yok') ? 'eksik' : 'esit',
    tanimEksik: Object.entries(hucreler)
      .filter(([, c]) => c.tanim === 'yok')
      .map(([h]) => h),
    surumDurumu: versiyonlar.length > 1 ? 'farkli' : vars.length < 3 ? 'eksik' : 'ayni',
    surumKismi: false,
    fark: versiyonlar.length > 1 ? ['version'] : [],
    cogunlukSurum: versiyonlar[0] || null,
    varyantlar: versiyonlar
      .map((v) => ({ version: v, hosts: vars.filter(([, c]) => c.version === v).map(([h]) => h) }))
      .sort((a, b) => b.hosts.length - a.hosts.length),
    networkDomain: {
      deger: 'internet',
      durum: 'var',
      eksikCluster: 0,
      eslesme: 'prod-eki',
      namespace: `${ns}-prod`,
      bayat: false,
      okumaZamani: null
    },
    uygunluk: 'uygun',
    uygunlukSebep: null,
    kismi: false,
    ...o
  } as NcServisSatiri;
}
const ENVANTER: NcServisEnvanter = {
  ok: true,
  filolar: [
    {
      id: 'glomo',
      label: 'Glomo',
      hosts: HOSTLAR,
      sunucular: [],
      uyarilar: [],
      servisler: [
        {
          servis: 'GLOMO',
          hukum: 'esit',
          servisYok: [],
          sayac: {} as never,
          uygulamalar: [
            servisSatiri('odeme', 'iki-ui', {
              ORNGXP40: hucre('var'),
              ORNGXP41: hucre('var'),
              ORNGXP42: hucre('var')
            })
          ]
        }
      ]
    },
    {
      id: 'nonglomo',
      label: 'Non-Glomo',
      hosts: HOSTLAR,
      sunucular: [],
      uyarilar: [],
      servisler: [
        {
          servis: 'OPENBANKING',
          hukum: 'farkli',
          servisYok: [],
          sayac: {} as never,
          uygulamalar: [
            servisSatiri('odeme', 'iki-ui', {
              ORNGXP40: hucre('var', '1.2.3'),
              ORNGXP41: hucre('var', '1.2.3'),
              ORNGXP42: hucre('var', '1.2.2')
            }),
            servisSatiri('odeme', 'eksik-ui', {
              ORNGXP40: hucre('var'),
              ORNGXP41: hucre('var'),
              ORNGXP42: hucre('yok', '', 'yok')
            }),
            // Bilinmeyen uygulama: hiçbir satıra bağlanmaz.
            servisSatiri('baska', 'yabanci-ui', { ORNGXP40: hucre('var') })
          ]
        }
      ]
    }
  ]
};

describe('Uygulamalar Nginx ve sürüm hücreleri', () => {
  const anahtarlar = new Set(['odeme-prod|iki-ui', 'odeme-prod|eksik-ui', 'odeme-prod|tek-ui']);
  const harita = U.servisHaritasi(ENVANTER, anahtarlar);
  const hazir: U.ServisDurumu = { durum: 'hazir', harita };

  it('US5 Nginx: her servis kendi eşitliğiyle; servis tanımı yoksa özet hükmü; non-PROD npKurulum', () => {
    expect([...harita.keys()].sort()).toEqual(['odeme-prod|eksik-ui', 'odeme-prod|iki-ui']);
    const iki = U.nginxKarari(bag(KART), 'prod', hazir, 'odeme-prod|iki-ui');
    expect(iki.tek).toBeNull();
    expect(iki.servisler.map((x) => [x.ad, x.k.metin, x.k.ton])).toEqual([
      ['GLOMO', 'Tüm sunucularda eşit', 'iyi'],
      ['OPENBANKING', '1 sunucuda farklı', 'kotu']
    ]);
    expect(iki.csv).toBe('GLOMO: Tüm sunucularda eşit; OPENBANKING: 1 sunucuda farklı');
    // Tanımı / paketi olmayan sunucu "farklı" değil "eksik".
    const eksik = U.nginxKarari(bag(KART), 'prod', hazir, 'odeme-prod|eksik-ui');
    expect(eksik.servisler.map((x) => x.k.metin)).toEqual(['1 sunucuda eksik']);
    expect(eksik.servisler[0].k.ipucu).toContain('ORNGXP42');
    // Servis tanımı yok: özetin hükmü; yok / ölçülemedi / düz paket ayrı, "yok" yalnız ölçülmüşse.
    const tek = (n: SpaOzetSatir['nginxKurulum']) =>
      U.nginxKarari(bag({ ...KART, nginxKurulum: n }), 'prod', hazir, 'odeme-prod|tek-ui').tek!;
    expect(tek({ durum: 'yok', duzPaket: false }).metin).toBe('Nginx’te yok');
    expect(tek({ durum: 'olculemedi', duzPaket: false })).toMatchObject({
      metin: 'ölçülemedi',
      olcum: true
    });
    expect(tek({ durum: 'var', duzPaket: true }).metin).toBe('düz paket');
    expect(tek({ durum: 'var', duzPaket: false }).metin).toBe('Nginx’te');
    expect(tek(undefined).metin).toBe('ölçülemedi');
    // Servis envanteri okunamadı: özet hükmü + sebep ipucunda.
    const hata = U.nginxKarari(
      bag({ ...KART, nginxKurulum: { durum: 'var', duzPaket: false } }),
      'prod',
      { durum: 'hata', sebep: 'zaman aşımı' },
      'odeme-prod|iki-ui'
    ).tek!;
    expect(hata.ipucu).toContain('Servis ayrıntısı okunamadı: zaman aşımı');
    // Özet okunamadı / satır yok / yükleniyor: ölçülemedi ya da "…", "yok" DEĞİL.
    expect(U.nginxKarari(SATIR_YOK, 'prod', hazir, 'x|y').tek!.metin).toBe('ölçülemedi');
    expect(U.nginxKarari({ durum: 'hata', sebep: 'x' }, 'test', hazir, 'x|y').tek!.metin).toBe(
      'ölçülemedi'
    );
    expect(U.nginxKarari({ durum: 'yukleniyor' }, 'test', hazir, 'x|y').tek!.metin).toBe('…');
    // Non-PROD: npKurulum hükmü + "Int k/n · Intra k/n" eki; kapsam dışı soluk; ölçülemedi sebebiyle.
    const np = U.nginxKarari(bag(PANEL), 'test', hazir, 'panel-test|panel-ui').tek!;
    expect(np.metin).toBe('Nginx’te · Int 1/2 · Intra 1/1');
    const npOlc = U.nginxKarari(bag(NPOLC), 'test', hazir, 'olcnp-test|olcnp-ui').tek!;
    expect([npOlc.metin, npOlc.olcum]).toEqual(['ölçülemedi', true]);
    expect(npOlc.ipucu).toContain('dizin taraması eksik');
    const kd = U.nginxKarari(
      bag({
        ...PANEL,
        nginxKurulum: {
          durum: 'kapsam-disi',
          duzPaket: false,
          sebep: 'ortamda-intranet-nginx-yok'
        }
      }),
      'test',
      hazir,
      'panel-test|panel-ui'
    ).tek!;
    expect([kd.metin, kd.soluk]).toEqual(['kapsam dışı', true]);
    expect(kd.ipucu).toContain('intranet Nginx sunucusu yok');
    const npYok = U.nginxKarari(
      bag({ ...PANEL, nginxKurulum: { durum: 'yok', duzPaket: false, sebep: null } }),
      'test',
      hazir,
      'panel-test|panel-ui'
    ).tek!;
    expect(npYok.metin).toBe('Nginx’te yok');
    // Servis süzgecinin adları: Nginx servis tanımları + RP servisleri (tekil); özel kovalar ad değil.
    expect(
      U.servisAdlari({ rpServis: ['GLOMO', 'WEBFORMS'] }, harita.get('odeme-prod|iki-ui') || [])
    ).toEqual(['GLOMO', 'OPENBANKING', 'WEBFORMS']);
    expect(U.servisEtiketi({ filo: 'intranet', servis: 'KREDI' })).toBe('Intranet · KREDI');
    // I57: Glomo filosundaki kendi vhost'u / servise bağlanamayan GLOMO; Glomo dışında servis adı uydurulmaz
    // ("Non-Glomo" yazılmaz). Özel kova kaynağını taşır: aynı uygulamanın GLOMO servis vhost'u ve kendi vhost'u iki
    // ayrı, ayırt edilebilir girdi (denetim bulgusu 2026-12-04).
    expect(U.servisEtiketi({ filo: 'glomo', servis: 'GLOMO' })).toBe('GLOMO');
    expect(U.servisEtiketi({ filo: 'glomo', servis: '@host' })).toBe("GLOMO · kendi vhost'u");
    expect(U.servisEtiketi({ filo: 'glomo', servis: '?' })).toBe('GLOMO · servise bağlanamadı');
    expect(U.servisEtiketi({ filo: 'nonglomo', servis: '@host' })).toBe(
      "Servis adı çözülemedi · kendi vhost'u"
    );
    expect(U.servisEtiketi({ filo: 'nonglomo', servis: '?' })).toBe(
      'Servis adı çözülemedi · servise bağlanamadı'
    );
    expect(U.servisEtiketi({ filo: 'nonglomo', servis: 'WEBFORMS' })).toBe('WEBFORMS');
    // Süzgeç aynı kural: Glomo filosundaki kendi vhost'u GLOMO altında; Glomo dışı özel kova servis sayılmaz.
    const girdi = (filo: 'glomo' | 'nonglomo' | 'intranet', servis: string) =>
      ({ ...(harita.get('odeme-prod|iki-ui') || [])[0], filo, servis }) as U.NginxServisGirdisi;
    expect(
      U.servisAdlari({}, [
        girdi('glomo', '@host'),
        girdi('nonglomo', '@host'),
        girdi('nonglomo', '?')
      ])
    ).toEqual(['GLOMO']);
    expect(U.servisAdlari({}, [girdi('intranet', 'KREDI'), girdi('intranet', '@host')])).toEqual([
      'KREDI'
    ]);
  });

  it('US6 Sürüm: aynı / farklı açık hüküm; karşılaştırılamadı; non-PROD kapsam dışı; paket yok hükümsüz', () => {
    const OCP = (o: Partial<SpaOzetOcpSurum> = {}): SpaOzetOcpSurum => ({
      durum: 'esit',
      sebep: null,
      ocpEtiket: '1.2.3',
      ocpEtiketleri: ['1.2.3'],
      eksikCluster: 0,
      kismi: false,
      bayat: false,
      nginx: [{ version: '1.2.3', sayi: 3, karsilastirma: 'esit' }],
      clusterlar: [],
      ...o
    });
    const k = (o: Partial<SpaOzetOcpSurum>) =>
      U.surumKarsilastirmasi(bag({ ...KART, ocpSurum: OCP(o) }), 'prod');
    const esit = k({});
    expect([esit.nginx.metin, esit.ocp.metin, esit.hukum?.metin, esit.hukum?.ton]).toEqual([
      '1.2.3',
      '1.2.3',
      'aynı',
      'iyi'
    ]);
    expect(esit.csv).toEqual(['1.2.3', '1.2.3', 'ayni']);
    const geride = k({
      durum: 'nginx-geride',
      ocpEtiket: '1.2.5',
      ocpEtiketleri: ['1.2.5']
    });
    expect([geride.ocp.metin, geride.hukum?.metin, geride.hukum?.ton]).toEqual([
      '1.2.5',
      'farklı',
      'kotu'
    ]);
    expect(geride.hukum?.ipucu).toContain('Nginx geride');
    expect(geride.csv[2]).toBe('nginx-geride');
    // Bayat okuma: iki taraf da var ama hüküm verilmedi -> "karşılaştırılamadı" (aynı / farklı DEĞİL).
    const bayat = k({ durum: 'olculemedi', sebep: 'ocp-bayat', ocpEtiket: '1.2.3-1' });
    expect([bayat.hukum?.metin, bayat.hukum?.olcum]).toEqual(['karşılaştırılamadı', true]);
    // OCP etiketi yok: OpenShift tarafı ölçülemedi, hüküm yok.
    const ocpYok = k({ durum: 'olculemedi', ocpEtiket: null, ocpEtiketleri: [] });
    expect([ocpYok.ocp.metin, ocpYok.ocp.olcum, ocpYok.hukum]).toEqual(['ölçülemedi', true, null]);
    // Cluster'lar farklı: fark Nginx'in değil -> "clusterlar farklı" + karşılaştırılamadı.
    const cl = k({
      durum: 'farkli',
      sebep: 'ocp-cluster-farkli',
      ocpEtiket: null,
      ocpEtiketleri: ['a', 'b']
    });
    expect([cl.ocp.metin, cl.hukum?.metin]).toEqual(['clusterlar farklı', 'karşılaştırılamadı']);
    expect(cl.csv[2]).toBe('olculemedi');
    // Paket yok: hüküm yok, "paket yok" soluk.
    const pk = k({ durum: 'uygulanamaz', nginx: [] });
    expect([pk.nginx.metin, pk.nginx.soluk, pk.hukum]).toEqual(['paket yok', true, null]);
    // İki Nginx sürümü: "2 sürüm" uyarı (tek sürüm gibi yazılmaz).
    const iki = k({
      durum: 'farkli',
      nginx: [
        { version: '1.2.3', sayi: 2, karsilastirma: 'esit' },
        { version: '1.2.2', sayi: 1, karsilastirma: 'farkli' }
      ]
    });
    expect([iki.nginx.metin, iki.nginx.ton, iki.hukum?.metin]).toEqual([
      '2 sürüm',
      'uyari',
      'farklı'
    ]);
    // Non-PROD: kapsam dışı (iki taraf AYNI karar, hüküm yok; 0 / aynı yazmaz).
    const np = U.surumKarsilastirmasi(bag(PANEL), 'test');
    expect([np.nginx.metin, np.nginx === np.ocp, np.hukum, np.csv[2]]).toEqual([
      'kapsam dışı',
      true,
      null,
      'kapsam-disi'
    ]);
    expect(U.surumKarsilastirmasi(SATIR_YOK, 'test').nginx.metin).toBe('kapsam dışı');
    // PROD ama özette yok / özet okunamadı / OCP hükmü yok: ölçülemedi.
    for (const b of [SATIR_YOK, { durum: 'hata', sebep: 'x' } as OzetBagi, bag(KART)]) {
      const r = U.surumKarsilastirmasi(b, 'prod');
      expect([r.nginx.metin, r.ocp.metin, r.hukum]).toEqual(['ölçülemedi', 'ölçülemedi', null]);
    }
  });

  it('US7 route kapsamı, atıl, ekip metni, non-PROD karşılığı (I13)', () => {
    expect(U.routeKapsami({ kapsamDurum: 'tam', kapsamVar: 4, kapsamToplam: 4 })).toEqual({
      metin: '4/4 Tam',
      ton: 'iyi',
      olcum: false
    });
    expect(U.routeKapsami({ kapsamDurum: 'kismi', kapsamVar: 3, kapsamToplam: 4 }).metin).toBe(
      '3/4 Kısmi'
    );
    expect(U.routeKapsami({ kapsamDurum: 'olculemedi', kapsamVar: 0, kapsamToplam: 0 })).toEqual({
      metin: 'ölçülemedi',
      ton: 'uyari',
      olcum: true
    });
    // Atıl: ROUTE isteği ölçülüp 0 ile ölçülemedi ayrı; "kısmi" ölçülemedi sayılır (0 DEĞİL). Dynatrace "0"ı servis
    // çağrısıdır, route isteği değil: atıl sayılmaz, ölçülemedi'ye düşer; Dynatrace'in gördüğü istek "var".
    expect(U.atilDurumu({ metin: '0', olcum: false, kaynak: 'OpenShift' })).toBe('sifir');
    expect(U.atilDurumu({ metin: '0', olcum: false, kaynak: 'Dynatrace' })).toBe('olculemedi');
    expect(U.atilDurumu({ metin: '0', olcum: false, kaynak: null })).toBe('olculemedi');
    expect(U.atilDurumu({ metin: 'kısmi', olcum: true, kaynak: 'OpenShift' })).toBe('olculemedi');
    expect(U.atilDurumu({ metin: 'ölçülemedi', olcum: true, kaynak: null })).toBe('olculemedi');
    expect(U.atilDurumu({ metin: '≥ 5', olcum: false, kaynak: 'Dynatrace' })).toBe('var');
    expect(U.atilDurumu({ metin: '…', olcum: false, kaynak: null })).toBe('yukleniyor');
    // Ekip: namespace sahibi işaretli; okunamadı ile bilinmiyor ayrı.
    expect(
      U.ekipMetni({
        durum: 'var',
        gruplar: ['A', 'B'],
        kaynaklar: ['SI51_AGILE', 'NAMESPACE'],
        namespaceSahibi: true,
        sebep: null
      })
    ).toBe('A, B (namespace sahibi)');
    expect(
      U.ekipMetni({
        durum: 'okunamadi',
        gruplar: [],
        kaynaklar: [],
        namespaceSahibi: false,
        sebep: 'x'
      })
    ).toBe('okunamadı');
    expect(
      U.ekipMetni({
        durum: 'bilinmiyor',
        gruplar: [],
        kaynaklar: [],
        namespaceSahibi: false,
        sebep: null
      })
    ).toBe('bilinmiyor');
    expect(U.ekipMetni(undefined)).toBe('ölçülemedi');
    // I13: namespace kökü + uygulama adı (büyük / küçük harf duyarsız); eşleşme yoksa "eşlenemedi".
    const a = (namespace: string, application: string) => ({ namespace, application });
    const ind = U.npKarsilikIndeksi([
      a('odeme-test', 'odeme-ui'),
      a('ODEME-qa', 'Odeme-UI'),
      a('odeme-prod', 'odeme-ui'),
      a('odeme', 'odeme-ui'),
      a('kart-test', 'odeme-ui')
    ]);
    expect(U.npKokAnahtari('odeme-prod', 'x')).toBeNull();
    expect(U.npKokAnahtari('odeme', 'x')).toBeNull();
    const k = U.npKarsiliklari(a('odeme-prod', 'odeme-ui'), ind);
    expect(k.durum).toBe('eslesti');
    expect(k.durum === 'eslesti' && k.satirlar.map((x) => x.namespace)).toEqual([
      'odeme-test',
      'ODEME-qa'
    ]);
    expect(U.npKarsiliklari(a('baska-prod', 'odeme-ui'), ind).durum).toBe('eslenemedi');
    expect(U.npKarsiliklari(a('odeme-test', 'odeme-ui'), ind).durum).toBe('uygulanamaz');
    expect(U.npKarsiliklari(a('odeme', 'odeme-ui'), ind).durum).toBe('uygulanamaz');
  });

  it('US8 bölüm çözümü: eski bulgular ve sorun parametreli derin linkler Uygulamalar’ı açar', () => {
    const c = (q: string) => Z.spaBolumCoz(new URLSearchParams(q));
    expect(c('')).toBe('ozet');
    expect(c('bolum=kesif')).toBe('kesif');
    expect(c('bolum=filo')).toBe('filo');
    expect(c('bolum=envanter')).toBe('filo');
    expect(c('bolum=bulgular')).toBe('kesif');
    expect(c('bolum=bulgular&soru=s8')).toBe('kesif');
    expect(c('bolum=ozet&soru=s2')).toBe('kesif');
    expect(c('sorun=s6,s2')).toBe('kesif');
    // Eski Bulgular'ın öteki parametreleri tek başına Uygulamalar açmaz (sorun değil).
    expect(c('bolum=ozet&ortam=prod&ac=a%7Cb')).toBe('ozet');
    expect(c('bolum=kapsam')).toBe('ozet');
    expect(c('bolum=filo&soru=s8')).toBe('filo');
    expect([...Z.SORUN_PARAMLARI]).toEqual(['soru', 'sorun']);
  });
});

// US9 (Bulgular testinden taşındı: OZ16, OZ18, OZ19, OZ21'in saf kısımları; satır açılımındaki neden cümleleri ve
// Sorun sütununun ölçülemedi listesi bu yardımcıları kullanır).
describe('Satır açılımı neden cümleleri ve ölçülemedi listesi', () => {
  it('US9 404 riski DNS geçiş cümleleri, sınıf cümlesi, ölçülemedi 404; konf / eşlenik / OCP / route metinleri', () => {
    // OZ16: DNS geçişi.
    expect(Z.s8Metni('dns-gecis-disi')).toContain('404 riski değil');
    const kapsam = (dns: NonNullable<SpaOzetSatir['s8']>['dns'], hukum = ODEME.s8!.hukum) =>
      ({ ...ODEME, s8: { ...ODEME.s8!, hukum, dns } }) as SpaOzetSatir;
    const neden = (r: SpaOzetSatir) => Z.nedenler(r).find((n) => n.baslik === '404 riski')!.cumle;
    expect(
      neden(
        kapsam({
          kapsamda: true,
          kaynak: 'namespace',
          olculemedi: false,
          eslesenHostlar: ['a'],
          gecmeyenHostlar: []
        })
      )
    ).toContain('DNS geçişi kapsamında (namespace’ten; 1 host geçer, 0 host geçmez)');
    expect(
      neden(
        kapsam(
          {
            kapsamda: false,
            kaynak: null,
            olculemedi: false,
            eslesenHostlar: [],
            gecmeyenHostlar: ['b']
          },
          'dns-gecis-disi'
        )
      )
    ).toContain('DNS geçişi dışında');
    const olc = kapsam(
      { kapsamda: false, kaynak: null, olculemedi: true, eslesenHostlar: [], gecmeyenHostlar: [] },
      'dns-kapsami-olculemedi'
    );
    expect(Z.olculemeyenler(olc)).toContain('404');
    expect(neden(olc)).toContain('DNS geçiş kapsamı ölçülemedi');
    // Kapsamda, sınıf belirsiz: geçiş sınıftan bağımsız; 404 riski internet koluyla aynı, ölçülemedi DEĞİL.
    const bel0 = kapsam(
      {
        kapsamda: true,
        kaynak: 'uygulama',
        olculemedi: false,
        eslesenHostlar: ['a'],
        gecmeyenHostlar: []
      },
      '404-riski'
    );
    const bel = { ...bel0, s8: { ...bel0.s8!, sinifBelirsiz: true } } as SpaOzetSatir;
    expect(Z.olculemeyenler(bel)).not.toContain('404');
    expect(neden(bel)).toContain('404 riski: istek alıyor, intranet Nginx’te servis edilemiyor');
    expect(neden(bel)).toContain('Sınıf belirsiz; DNS geçişi sınıftan bağımsız');
    expect(neden(bel0)).not.toContain('Sınıf belirsiz');
    // Intranet Nginx'te tam: hüküm yok ama "Aday değil" DENMEZ (kapsamda, sınıftan bağımsız geçer).
    const belTam = { ...bel, s8: { ...bel.s8!, hukum: null } } as SpaOzetSatir;
    expect(neden(belTam)).toContain('Sınıf belirsiz, DNS geçiş kapsamında');
    expect(neden(belTam)).not.toContain('Aday değil');
    // Sınıf cümlesi S8 ile çelişmez: belirsiz satırda "hüküm verilmez" DENMEZ; S8 sınıftan bağımsız.
    const sinifNeden = (r: SpaOzetSatir) => Z.nedenler(r).find((n) => n.baslik === 'Sınıf')!.cumle;
    const belSinif = {
      ...bel,
      sinif: { ...bel.sinif!, sinif: 'belirsiz', isSinifi: null }
    } as SpaOzetSatir;
    expect(sinifNeden(belSinif)).toContain(
      'sınıfa bağlı hükümler (yerleşim, beklenen filo) verilmez'
    );
    expect(sinifNeden(belSinif)).toContain('DNS geçişi (S8) sınıftan bağımsızdır');
    expect(sinifNeden(belSinif)).not.toContain('hüküm verilmez');
    // DNS kapsamı ölçülemedi + sınıf belirsiz: ölçülemedi hükmü, "Aday değil" DENMEZ.
    const belOlc = {
      ...olc,
      s8: { ...olc.s8!, aday: true, sinifBelirsiz: true }
    } as SpaOzetSatir;
    expect(neden(belOlc)).toContain('DNS geçiş kapsamı ölçülemedi');
    expect(neden(belOlc)).not.toContain('Aday değil');
    expect(Z.olculemeyenler(belOlc)).toContain('404');
    const belOlcTam = { ...belOlc, s8: { ...belOlc.s8!, hukum: null } } as SpaOzetSatir;
    expect(neden(belOlcTam)).toContain('Sınıf belirsiz, DNS geçiş kapsamı ölçülemedi');
    expect(neden(belOlcTam)).not.toContain('DNS geçiş kapsamında;');
    // "Aday değil" cümlesi DNS geçiş kapsamındaki internet kolunu da söyler (kural ile ekran aynı).
    const adayDegil = neden(
      kapsam(
        {
          kapsamda: false,
          kaynak: null,
          olculemedi: false,
          eslesenHostlar: [],
          gecmeyenHostlar: ['b']
        },
        null
      )
    );
    expect(adayDegil).toContain('Aday değil');
    expect(adayDegil).toContain('DNS geçiş kapsamında uzun route’lu internet uygulaması');

    // OZ18: konfigürasyon kodu ve eşlenik alan metinleri.
    expect(Z.konfigKodu('CONF_FARKLI')).toBe('conf içeriği sunucular arasında farklı');
    expect(Z.konfigKodu('BILINMEYEN_KOD')).toBe('BILINMEYEN_KOD');
    expect(Z.eslenikAlan('conf')).toBe('conf içeriği');

    // OZ19: OCP sebebi ve "OCP sürümü" neden cümlesi cluster etiketini söyler.
    expect(Z.ocpSebebi('ocp-okunamadi: db yok')).toBe('OCP okunamadı: db yok');
    expect(Z.ocpSebebi('ocp: okuma-yok, kesildi')).toBe('OCP okuması: okuma-yok, kesildi');
    const geride: SpaOzetSatir = {
      ...KART,
      ocpSurum: {
        durum: 'nginx-geride',
        sebep: null,
        ocpEtiket: '1.0.1',
        ocpEtiketleri: ['1.0.1'],
        eksikCluster: 0,
        kismi: false,
        bayat: false,
        nginx: [{ version: '1.0.0', sayi: 2, karsilastirma: 'geride' }],
        clusterlar: [
          {
            cluster: 'orocpprod1',
            etiket: '1.0.1',
            durum: 'ok',
            alinma: '2026-12-02T09:00:00Z',
            bayat: false
          }
        ]
      },
      onem: { puan: 0, sorunlar: [], bilgiler: ['ocp'] }
    };
    expect(Z.nedenler(geride).find((n) => n.baslik === 'OCP sürümü')!.cumle).toContain(
      'orocpprod1 1.0.1'
    );

    // OZ21: route'suz iş yükü ve uzun route cümleleri.
    const DOG: SpaOzetSatir = {
      ...satir('dog-test', 'dog-ui'),
      routeDurumu: 'yok',
      nginxKaniti: 'zayif',
      zayifSebep: 'routesuz',
      routesuz: {
        clusters: ['orocptest1'],
        kinds: [],
        kapsam: 'cluster',
        dogrulanmali: true,
        kesildi: false
      },
      onem: { puan: 0, sorunlar: [], bilgiler: ['rs'] }
    };
    expect(Z.nedenler(DOG)[0].cumle).toContain('Route’suz iş yükü');
    expect(Z.nedenler(KART).find((n) => n.baslik === 'Route')!.cumle).toContain('Uzun route');
  });
});

describe('Sadeleştirilmiş tablo (2026-12-08): Sürüm bayat, RVP Durumu, Eşitle', () => {
  const OCP = (o: Partial<SpaOzetOcpSurum> = {}): SpaOzetOcpSurum => ({
    durum: 'olculemedi',
    sebep: 'nginx-bayat',
    ocpEtiket: '1.2.5',
    ocpEtiketleri: ['1.2.5'],
    eksikCluster: 0,
    kismi: false,
    bayat: false,
    nginx: [{ version: '1.2.3', sayi: 3, karsilastirma: null }],
    nginxBayat: true,
    clusterlar: [],
    ...o
  });

  it('US10 Sürüm: bayat Nginx sürümü "(bayat)" ekiyle soluk, hüküm "aynı / farklı" DEĞİL; birden çok bayat sürüm tonsuz', () => {
    const k = (o: Partial<SpaOzetOcpSurum>) =>
      U.surumKarsilastirmasi(bag({ ...KART, ocpSurum: OCP(o) }), 'prod');
    const tek = k({});
    expect([tek.nginx.metin, tek.nginx.soluk, tek.nginx.ton]).toEqual([
      '1.2.3 (bayat)',
      true,
      null
    ]);
    expect(tek.hukum?.metin).not.toMatch(/^(aynı|farklı)$/);
    expect(tek.csv[0]).toBe('1.2.3 (bayat)');
    const iki = k({
      nginx: [
        { version: '1.2.3', sayi: 2, karsilastirma: null },
        { version: '1.2.2', sayi: 1, karsilastirma: null }
      ]
    });
    expect([iki.nginx.metin, iki.nginx.ton]).toEqual(['2 sürüm (bayat)', null]);
    expect(iki.csv[0]).toBe('1.2.3 1.2.2 (bayat)');
    // Taze ölçüm ekte "(bayat)" taşımaz.
    const taze = k({ nginxBayat: false, durum: 'esit', sebep: null, ocpEtiket: '1.2.3' });
    expect(taze.nginx.metin).toBe('1.2.3');
  });

  it('US11 RVP Durumu: servis başına ad + istek; tek karar durumları; eski yanıt; çelişki', () => {
    const A = (o: Parameters<typeof spaUygulamaDoldur>[0]) =>
      spaUygulamaDoldur({ application: 'x-ui', namespace: 'x-prod', env: 'prod', ...o });
    expect(U.rvpServisAdi('GLOMO-OPENBANKING')).toBe('Glomo Openbanking');
    expect(U.rvpServisAdi('non_glomo  x')).toBe('Non Glomo X');
    const iki = U.rvpDurumu(
      A({
        rp: 'tanimli',
        rpServis: ['GLOMO', 'GLOMO-OPENBANKING'],
        rpServisIstek: [
          { servis: 'GLOMO', durum: 'var', req7: 1234 },
          { servis: 'GLOMO-OPENBANKING', durum: 'yok' }
        ]
      })
    );
    expect(iki.servisler.map((x) => [x.ad, x.istek.metin, x.istek.ton])).toEqual([
      ['Glomo', 'istek var · 1.234', 'iyi'],
      ['Glomo Openbanking', 'istek yok', 'uyari']
    ]);
    expect([iki.tek, iki.csv]).toEqual([
      null,
      'Glomo: istek var · 1.234; Glomo Openbanking: istek yok'
    ]);
    // Kısmi ölçüm "istek yok" DEMEZ (kesik); kaynak-yok ve bilinmeyen kod ölçülemedi.
    expect([U.rvpIstekKarari('kismi').metin, U.rvpIstekKarari('kismi').olcum]).toEqual([
      'istek görülmedi (kısmi)',
      true
    ]);
    for (const d of ['kaynak-yok', 'olculemedi', null, 'bilinmeyen']) {
      expect(U.rvpIstekKarari(d).metin, String(d)).toBe('ölçülemedi');
    }
    expect(U.rvpIstekKarari('ayrilamaz').soluk).toBe(true);
    // Eski yanıt (rpServisIstek yok): tek servis -> uygulama düzeyi istek; çok servis -> ölçülemedi (bölünemez).
    const eskiTek = U.rvpDurumu(
      A({ rp: 'tanimli', rpServis: ['GLOMO'], rpIstek: 'var', rpReq7: 5 })
    );
    expect(eskiTek.servisler[0].istek.metin).toBe('istek var · 5');
    const eskiIki = U.rvpDurumu(
      A({ rp: 'tanimli', rpServis: ['GLOMO', 'OPENBANKING'], rpIstek: 'var', rpReq7: 5 })
    );
    expect(eskiIki.servisler.map((x) => x.istek.metin)).toEqual(['ölçülemedi', 'ölçülemedi']);
    // Servis adı çözülemeyen tanım ayrı sayılır; hiç ad yoksa tek karar "tanımlı · ...".
    const adsiz = U.rvpDurumu(
      A({ rp: 'tanimli', rpServis: [], rpServisAdsiz: 2, rpIstek: 'yok', rpReq7: 0 })
    );
    expect([adsiz.adsiz, adsiz.tek?.metin, adsiz.csv]).toEqual([
      2,
      'tanımlı · istek yok',
      '2 adsız tanım; tanımlı · istek yok'
    ]);
    // Tek karar durumları: tanımlı değil kırmızı; ölçülemedi "tanımlı değil" DEMEZ; kapsam dışı soluk; uygulanamaz "—".
    const tanimsiz = U.rvpDurumu(A({ rp: 'tanimsiz' }));
    expect([tanimsiz.tek?.metin, tanimsiz.tek?.ton, tanimsiz.csv]).toEqual([
      'tanımlı değil',
      'kotu',
      'tanımlı değil'
    ]);
    const olc = U.rvpDurumu(A({ rp: 'olculemedi' }), '2 sunucu taranamadı');
    expect([olc.tek?.metin, olc.tek?.olcum, olc.tek?.ipucu]).toEqual([
      'ölçülemedi',
      true,
      '2 sunucu taranamadı'
    ]);
    expect(U.rvpDurumu(A({ rp: 'kapsam-disi' })).tek?.metin).toBe('kapsam dışı');
    const uyg = U.rvpDurumu(A({ rp: 'uygulanamaz' }));
    expect([uyg.tek?.metin, uyg.tek?.soluk, uyg.csv, uyg.celisme]).toEqual(['—', true, '', false]);
    // Intranet uygulama internet RP'de tanımlı: servisleriyle "çelişki" (kırmızı); servis yoksa tek karar.
    const cel = U.rvpDurumu(A({ rp: 'uygulanamaz', agCelisme: true, rpCelismeServis: ['GLOMO'] }));
    expect([
      cel.celisme,
      cel.servisler.map((x) => [x.ad, x.istek.metin, x.istek.ton]),
      cel.csv
    ]).toEqual([true, [['Glomo', 'çelişki', 'kotu']], 'Glomo: çelişki']);
    expect(U.rvpDurumu(A({ rp: 'uygulanamaz', agCelisme: true })).tek?.metin).toBe(
      'internet RP’de tanımlı (çelişki)'
    );
  });

  it('US13 RVP location: servis başına yol + istek; çelişkide de; başka ortam işaretli; CSV', () => {
    const A = (o: Parameters<typeof spaUygulamaDoldur>[0]) =>
      spaUygulamaDoldur({ application: 'x-ui', namespace: 'x-prod', env: 'prod', ...o });
    const t = U.rvpDurumu(
      A({
        rp: 'tanimli',
        rpServis: ['GLOMO'],
        rpServisIstek: [{ servis: 'GLOMO', durum: 'var', req7: 12 }],
        rpYer: [
          { servis: 'GLOMO', env: 'PROD', yer: '/x-ui/', durum: 'var', req7: 12 },
          { servis: 'GLOMO', env: 'PROD', yer: 'conf.d/x-ui-x-prod.conf', durum: 'yok', req7: 0 },
          { servis: 'BASKA', env: 'PROD', yer: '/y/', durum: 'var', req7: 1 }
        ]
      })
    );
    expect(t.servisler[0].yerler.map((y) => [y.yer, y.istek.metin, y.ortamDisi])).toEqual([
      ['/x-ui/', 'istek var · 12', null],
      ['conf.d/x-ui-x-prod.conf', 'istek yok', null]
    ]);
    expect(t.csv).toBe(
      'Glomo: istek var · 12 [/x-ui/: istek var · 12, conf.d/x-ui-x-prod.conf: istek yok]'
    );
    // Çelişki: intranet uygulamanın Glomo location'ı ve isteği görünür; başka ortamın tanımı işaretlenir.
    const cel = U.rvpDurumu(
      A({
        rp: 'uygulanamaz',
        agCelisme: true,
        rpCelismeServis: ['GLOMO'],
        rpYer: [
          { servis: 'GLOMO', env: 'PROD', yer: '/designer/', durum: 'var', req7: 233 },
          { servis: 'GLOMO', env: 'TEST', yer: '/designer/', durum: 'olculemedi' }
        ]
      })
    );
    expect(cel.servisler[0].yerler.map((y) => [y.yer, y.istek.metin, y.ortamDisi])).toEqual([
      ['/designer/', 'istek var · 233', null],
      ['/designer/', 'ölçülemedi', 'TEST']
    ]);
    expect(cel.csv).toBe(
      'Glomo: çelişki [/designer/: istek var · 233, /designer/ (TEST): ölçülemedi]'
    );
    // Eski yanıt (rpYer yok): location satırı yok.
    expect(U.rvpDurumu(A({ rp: 'tanimli', rpServis: ['GLOMO'] })).servisler[0].yerler).toEqual([]);
    // İnceleme bulgusu: ortam eki olmayan namespace (env yok) — sunucu tüm ortamları sayar; aynı yol iki ortamda iki
    // AYRI etiketli satır (ortamsız iki "/foo/" satırı ayırt edilemezdi).
    const ortamsiz = U.rvpDurumu(
      spaUygulamaDoldur({
        application: 'foo',
        namespace: 'foo',
        env: null,
        rp: 'tanimli',
        rpServis: ['GLOMO'],
        rpServisIstek: [{ servis: 'GLOMO', durum: 'var', req7: 5 }],
        rpYer: [
          { servis: 'GLOMO', env: 'PROD', yer: '/foo/', durum: 'var', req7: 5 },
          { servis: 'GLOMO', env: 'TEST', yer: '/foo/', durum: 'yok', req7: 0 }
        ]
      })
    );
    expect(
      ortamsiz.servisler[0].yerler.map((y) => [y.yer, y.ortam, y.ortamDisi, y.istek.metin])
    ).toEqual([
      ['/foo/', 'PROD', 'PROD', 'istek var · 5'],
      ['/foo/', 'TEST', 'TEST', 'istek yok']
    ]);
    // İnceleme bulgusu: servis adı çözülemeyen tanımın location'ı da yazılır (eskiden düşüyordu).
    const adsiz = U.rvpDurumu(
      A({
        rp: 'tanimli',
        rpServisAdsiz: 1,
        rpIstek: 'var',
        rpReq7: 500,
        rpYer: [
          { servis: null, env: 'PROD', yer: 'conf.d/x-ui-x-prod.conf', durum: 'var', req7: 500 }
        ]
      })
    );
    expect(adsiz.adsizYerler.map((y) => [y.yer, y.istek.metin])).toEqual([
      ['conf.d/x-ui-x-prod.conf', 'istek var · 500']
    ]);
    expect(adsiz.csv).toBe(
      '1 adsız tanım; tanımlı · istek var · 500; adsız [conf.d/x-ui-x-prod.conf: istek var · 500]'
    );
    const celAdsiz = U.rvpDurumu(
      A({
        rp: 'uygulanamaz',
        agCelisme: true,
        rpYer: [{ servis: null, env: 'PROD', yer: '/d/', durum: 'kismi' }]
      })
    );
    expect([celAdsiz.tek?.metin, celAdsiz.adsizYerler.map((y) => y.yer), celAdsiz.csv]).toEqual([
      'internet RP’de tanımlı (çelişki)',
      ['/d/'],
      'internet RP’de tanımlı (çelişki); adsız [/d/: istek görülmedi (kısmi)]'
    ]);
  });

  it('US14 route envanteri trafiği: ACTIVE / IDLE / kısmi; alt sınır "≥ N"; ölçülemedi 0 değil; CSV', () => {
    const T = (env: NonNullable<SpaOzetSatir['trafik']['env']>) =>
      U.envTrafikKarari(bag(satir('kart-prod', 'kart-ui', { trafik: { ...KART.trafik, env } })));
    const a = T({ durum: 'ACTIVE', req: 60, conn: 1234, gun: 1 });
    expect([a.durum.metin, a.durum.ton, a.istek.metin, a.baglanti.metin, a.csv]).toEqual([
      'ACTIVE',
      'iyi',
      '60',
      '1.234',
      ['ACTIVE', '60', '1234']
    ]);
    expect(a.istek.ipucu).toContain('son 1 gün');
    // Pencereler farklı: tek gün yazılmaz, karışık + aralık; bir kısmı bilinmiyorsa o da söylenir.
    const km = T({ durum: 'ACTIVE', req: 1010, conn: 5, gunKarisik: true, gunMin: 1, gunMax: 7 });
    expect(km.istek.ipucu).toContain('pencere karışık');
    expect(km.istek.ipucu).toContain('1–7 gün');
    expect(km.istek.ipucu).not.toContain('son 1 gün');
    const kb = T({ durum: 'IDLE', req: 0, conn: 0, gunKarisik: true, gunMin: 7, gunMax: 7 });
    expect(kb.durum.ipucu).toContain('7 gün ve bilinmeyen');
    expect(T({ durum: 'IDLE', req: 0, conn: 0 }).durum.ipucu).toContain('pencere bilinmiyor');
    expect(T({ durum: 'IDLE', req: 0, conn: 0 }).csv).toEqual(['IDLE', '0', '0']);
    // Ölçülmeyen route varken: hiçbiri ACTIVE değilse "IDLE" DENMEZ; sayılar alt sınır.
    const k = T({ durum: 'kismi', req: 0, conn: 3, olculen: 1, toplam: 2 });
    expect([k.durum.metin, k.durum.olcum, k.istek.metin, k.baglanti.metin, k.csv]).toEqual([
      'IDLE (kısmi)',
      true,
      '≥ 0',
      '≥ 3',
      ['IDLE (kismi)', '>=0', '>=3']
    ]);
    expect(k.istek.ipucu).toContain('1/2 route ölçüldü');
    const ka = T({ durum: 'ACTIVE', req: 5, conn: 5, olculen: 2, toplam: 3 });
    expect([ka.durum.metin, ka.istek.metin]).toEqual(['ACTIVE', '≥ 5']);
    // Ölçülemedi: her sebep kendi metniyle, hücre "0" / "IDLE" yazmaz.
    for (const sebep of ['kolon-yok', 'okunamadi', 'envanterde-yok', 'route-yok'] as const) {
      const o = T({ durum: 'olculemedi', sebep });
      expect([o.durum.metin, o.istek.metin, o.baglanti.metin, o.csv], sebep).toEqual([
        'ölçülemedi',
        'ölçülemedi',
        'ölçülemedi',
        ['olculemedi', 'olculemedi', 'olculemedi']
      ]);
    }
    expect(T({ durum: 'olculemedi', sebep: 'kolon-yok' }).durum.ipucu).toContain('traffic_status');
    // Eski sunucu (alan yok), özet satırı yok, özet hatası: ölçülemedi; yükleniyor boş.
    expect(U.envTrafikKarari(bag(KART)).csv).toEqual(['olculemedi', 'olculemedi', 'olculemedi']);
    expect(U.envTrafikKarari({ durum: 'satir-yok' }).istek.metin).toBe('ölçülemedi');
    expect(U.envTrafikKarari({ durum: 'hata', sebep: 'x' }).istek.metin).toBe('ölçülemedi');
    expect(U.envTrafikKarari({ durum: 'yukleniyor' }).csv).toEqual(['', '', '']);
  });

  it('US12 Eşitle: fark yalnız taze ölçümle; bayat / okunamayan / özette yok ölçülemedi; PROD dışı kapsam dışı', () => {
    const filo = KART.surum!.filolar!.intranet!;
    const farkli = satir('kart-prod', 'kart-ui', {
      surum: {
        ...KART.surum!,
        filolar: {
          intranet: {
            ...filo,
            varyantlar: [
              { version: '1.0.0', sayi: 1 },
              { version: '1.0.1', sayi: 1 }
            ]
          }
        }
      }
    });
    const fark = U.esitleDurumu(bag(farkli), 'prod');
    expect(fark).toEqual({ tur: 'fark', filolar: ['intranet'] });
    expect(U.esitleCsv(fark)).toBe('fark var (intranet)');
    // Eksik sunucu da fark: filoda uygulaması olmayan sunucu.
    const eksik = satir('kart-prod', 'kart-ui', {
      deploy: {
        ...KART.deploy!,
        filolar: { ...KART.deploy!.filolar, intranet: filoK('intranet', { yok: 1, var: true }) }
      }
    });
    expect(U.esitleDurumu(bag(eksik), 'prod').tur).toBe('fark');
    // Tek sürüm, eksik yok, OpenShift ile aynı: gerekmiyor (CSV boş).
    const esit = U.esitleDurumu(bag(KART), 'prod');
    expect([esit.tur, U.esitleCsv(esit)]).toEqual(['gerekmiyor', '']);
    // Bayat / ölçülemeyen Nginx dökümü: "fark yok" DENMEZ.
    for (const deploy of [
      null,
      { ...KART.deploy!, durum: 'olculemedi' as const, bulunduguFilolar: [] }
    ]) {
      const d = U.esitleDurumu(bag({ ...KART, deploy }), 'prod');
      expect([d.tur, U.esitleCsv(d)], String(deploy?.durum)).toEqual(['olculemedi', 'olculemedi']);
    }
    const hata = U.esitleDurumu({ durum: 'hata', sebep: 'zaman aşımı' }, 'prod');
    expect(hata.tur === 'olculemedi' && hata.ipucu).toContain('zaman aşımı');
    expect(U.esitleDurumu(SATIR_YOK, 'prod').tur).toBe('olculemedi');
    // PROD dışı: kapsam dışı (özette olsun olmasın).
    expect(U.esitleDurumu(SATIR_YOK, 'test').tur).toBe('kapsam-disi');
    expect(U.esitleDurumu(bag(PANEL), 'test').tur).toBe('kapsam-disi');
    expect(U.esitleCsv({ tur: 'kapsam-disi' })).toBe('kapsam-disi');
    expect(U.esitleDurumu({ durum: 'yukleniyor' }, 'prod').tur).toBe('yukleniyor');
  });
});

describe('Uygulamalar CORS / NO_CACHE sütunları', () => {
  const anahtarlar = new Set(['odeme-prod|iki-ui', 'odeme-prod|eksik-ui']);
  const temel = U.servisHaritasi(ENVANTER, anahtarlar);
  const [glomo, ob] = temel.get('odeme-prod|iki-ui') || [];
  type Ham = Record<string, unknown> & { durum: string };
  const ozet = (o: Ham) => ({ ...o, olculemeyen: [] as string[] });
  const harita = (
    gc: Ham | undefined,
    gn: Ham | undefined,
    oc: Ham | undefined,
    on: Ham | undefined
  ): U.ServisDurumu => ({
    durum: 'hazir',
    harita: new Map([
      [
        'odeme-prod|iki-ui',
        [
          { ...glomo, r: { ...glomo.r, cors: gc && ozet(gc), noCache: gn && ozet(gn) } },
          { ...ob, r: { ...ob.r, cors: oc && ozet(oc), noCache: on && ozet(on) } }
        ] as unknown as U.NginxServisGirdisi[]
      ]
    ])
  });

  it('US16 ölçülemedi ipucu sunucu nedenini yazar (dökülmeyen conf hangi dosya)', () => {
    // 2026-12-09: intranet satırında "ölçülemedi" hangi conf'un dökülmediğini söylemiyordu.
    const eksik = 'conf içeriği dökümde yok: /usr/nginx/conf.d/ornek-private-app-ornek-prod.conf';
    const olcOzet = { durum: 'olculemedi', olculemeyen: ['ORNGXP40', 'ORNGXP41'] };
    const hucreler = {
      ORNGXP40: { tanim: 'olculemedi', neden: eksik },
      ORNGXP41: { tanim: 'olculemedi', neden: eksik }
    };
    const durum: U.ServisDurumu = {
      durum: 'hazir',
      harita: new Map([
        [
          'odeme-prod|iki-ui',
          [
            { ...glomo, r: { ...glomo.r, cors: olcOzet, noCache: olcOzet, hucreler } }
          ] as unknown as U.NginxServisGirdisi[]
        ]
      ])
    };
    for (const tur of ['cors', 'noCache'] as const) {
      const k = U.nginxAyarKarari(tur, bag(KART), 'prod', durum, 'odeme-prod|iki-ui');
      expect(k.tek?.metin).toBe('ölçülemedi');
      expect(k.tek?.ipucu).toContain(`ORNGXP40, ORNGXP41: ${eksik}`);
    }
  });

  it('US15 aynı karar tek hücre, farklıysa servis başına; — ile ölçülemedi ayrı', () => {
    const ayni = harita(
      { durum: 'liste', origins: ['https://a.ornek.invalid', 'https://b.ornek.invalid'] },
      { durum: 'var', dosyalar: ['main', 'runtime'] },
      { durum: 'liste', origins: ['https://a.ornek.invalid', 'https://b.ornek.invalid'] },
      { durum: 'var', dosyalar: ['main', 'runtime'] }
    );
    const c = U.nginxAyarKarari('cors', bag(KART), 'prod', ayni, 'odeme-prod|iki-ui');
    expect([c.tek?.metin, c.servisler.length, c.csv]).toEqual(['2 origin', 0, '2 origin']);
    expect(c.tek?.ipucu).toContain('CORS · GLOMO, OPENBANKING');
    expect(c.tek?.ipucu).toContain('https://a.ornek.invalid');
    const n = U.nginxAyarKarari('noCache', bag(KART), 'prod', ayni, 'odeme-prod|iki-ui');
    expect([n.tek?.metin, n.csv]).toEqual(['var', 'var']);
    expect(n.tek?.ipucu).toContain('main.js, runtime.js');
    expect(n.tek?.ipucu).toContain('NO_CACHE_JS_FILES');

    // Servisler farklı: servis başına, CSV servis adıyla.
    const farkli = harita(
      { durum: 'tum' },
      { durum: 'var', dosyalar: ['main'] },
      { durum: 'yok' },
      { durum: 'yok' }
    );
    const cf = U.nginxAyarKarari('cors', bag(KART), 'prod', farkli, 'odeme-prod|iki-ui');
    expect(cf.tek).toBeNull();
    expect(cf.servisler.map((x) => [x.ad, x.k.metin])).toEqual([
      ['GLOMO', 'Tüm originler (*)'],
      ['OPENBANKING', 'yok']
    ]);
    expect(cf.csv).toBe('GLOMO: Tüm originler (*); OPENBANKING: yok');
    expect(U.nginxAyarKarari('noCache', bag(KART), 'prod', farkli, 'odeme-prod|iki-ui').csv).toBe(
      'GLOMO: var; OPENBANKING: yok'
    );

    // Ölçülemeyen "yok" değil; ölçülen ile ölçülemeyen aynı hücreye birleşmez.
    const olc = harita({ durum: 'olculemedi' }, undefined, { durum: 'yok' }, undefined);
    const co = U.nginxAyarKarari('cors', bag(KART), 'prod', olc, 'odeme-prod|iki-ui');
    expect(co.servisler.map((x) => x.k.metin)).toEqual(['ölçülemedi', 'yok']);
    const no = U.nginxAyarKarari('noCache', bag(KART), 'prod', olc, 'odeme-prod|iki-ui');
    expect([no.tek?.metin, no.tek?.olcum]).toEqual(['ölçülemedi', true]);

    // Servis tanımı olmayan PROD uygulama: Nginx kurulum hükmüne göre (Nginx sütunuyla çelişmez).
    const kurulum = (durum: 'var' | 'yok' | 'olculemedi') =>
      bag({ ...KART, nginxKurulum: { durum, duzPaket: false } });
    const tanimsiz = U.nginxAyarKarari('cors', kurulum('yok'), 'prod', ayni, 'odeme-prod|baska-ui');
    expect([tanimsiz.tek?.metin, tanimsiz.tek?.soluk, tanimsiz.csv]).toEqual(['—', true, '—']);
    expect(tanimsiz.tek?.ipucu).toContain('"yok" demek değil');
    // Nginx'te kurulu ama servis tanımı bulunamadı / kurulum ölçülemedi / hüküm yok / özette yok: ölçülemedi ("—" DEĞİL).
    for (const [b, parca] of [
      [kurulum('var'), 'servis tanımı servis envanterinde bulunamadı'],
      [kurulum('olculemedi'), 'Nginx kurulumu ölçülemedi'],
      [bag({ ...KART, nginxKurulum: undefined }), 'Nginx kurulumu ölçülemedi'],
      [SATIR_YOK, 'SPA özetinde yok'],
      [{ durum: 'hata', sebep: 'x' } as const, 'SPA özeti okunamadı']
    ] as const) {
      const k = U.nginxAyarKarari('noCache', b, 'prod', ayni, 'odeme-prod|baska-ui');
      expect([k.tek?.metin, k.tek?.olcum], parca).toEqual(['ölçülemedi', true]);
      expect(k.tek?.ipucu).toContain(parca);
    }
    const np = U.nginxAyarKarari('noCache', bag(PANEL), 'test', ayni, 'panel-test|panel-ui');
    expect([np.tek?.metin, np.tek?.soluk]).toEqual(['—', true]);
    expect(np.tek?.ipucu).toContain('yalnız PROD');
    // Envanter okunamadı / yükleniyor.
    const hata = U.nginxAyarKarari(
      'cors',
      bag(KART),
      'prod',
      { durum: 'hata', sebep: 'zaman aşımı' },
      'x|y'
    );
    expect([hata.tek?.metin, hata.tek?.ipucu]).toEqual([
      'ölçülemedi',
      'Nginx servis envanteri okunamadı: zaman aşımı'
    ]);
    expect(
      U.nginxAyarKarari('cors', bag(KART), 'prod', { durum: 'yukleniyor' }, 'x|y').tek?.metin
    ).toBe('…');
  });
});
