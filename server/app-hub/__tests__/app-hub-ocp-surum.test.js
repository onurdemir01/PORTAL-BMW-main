// server/app-hub/__tests__/app-hub-ocp-surum.test.js - OCP PROD imaj etiketi okuyucusu (ocp-surum.cjs; 2026-12-02,
// Nginx Hub SPA Ozeti V: Nginx .version <-> OCP etiketi).
//
// Kilitler (sentetik ad: cluster 'ark-prod-a', imaj 'registry.sirket.invalid/...'):
//   OS1 SQL: TOP (SATIR_TAVANI + 1) + ORDER BY (kesilme belirli ve tespit edilir); OUTER APPLY (JSON'u bozuk ya
//       da nesnesiz satir kaybolmaz; CROSS APPLY yok); tam sonuc_json secilmez; ISJSON korumasi; cluster suzgeci
//       parametreli, namespace '-prod'
//   OS2 ozetle: ana nesne = en yuksek istenen (0'a olcekli Deployment + Rollout -> Rollout'un etiketi); imaj yolu
//       ns/app degil -> imaj-yolu-farkli; nesne / imaj yok -> imaj-yok; digest; etiketsiz; bicim disi etiket;
//       gecerli=0 -> json-bozuk (satir var); iki container farkli etiket -> cok-etiket; bayat sinir 2 x aralik
//   OS3 oku: bos / gecersiz cluster listesi HATA (sessizce bos donmez); N+1 satirda kesildi ve son (eksik) grup
//       atilir; N satirda kesilmez; ozetle sonucu ve sonKosu doner
//   OS4 paket kurulumu ayni kurali kullanir: anaImajEtiketi kodlari okumaSurumu uyarilariyla birebir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function sahte(yol, exp) {
  const m = new Module(yol, null);
  m.loaded = true;
  m.exports = exp;
  require.cache[yol] = m;
}

const dbDurum = { sorgular: [], satirlar: [] };
sahte(require.resolve('../../db/index.cjs'), {
  query: async (sql, p = []) => {
    dbDurum.sorgular.push({ sql: String(sql), p });
    if (String(sql).includes('FROM app_hub_ocp_filo f')) {
      return { rows: dbDurum.satirlar };
    }
    return { rows: [] };
  }
});

const V = require('../ocp-surum.cjs');

const SIMDI = Date.parse('2026-12-02T10:00:00Z');
const TAZE = '2026-12-02T09:30:00Z';
const REG = 'registry.sirket.invalid';

/** Tek container satiri (cluster x uygulama x nesne x container). */
const satir = (o = {}) => ({
  cluster: 'ark-prod-a',
  namespace: 'kart-prod',
  uygulama: 'kart-ui',
  alinma: TAZE,
  gecerli: 1,
  n_sira: 0,
  n_istenen: 2,
  c_sira: 0,
  imaj: `${REG}/kart-prod/kart-ui:1.0.0-1-prod`,
  ...o
});
const tekOkuma = (satirlar, s = {}) =>
  V.ozetle(satirlar, { simdi: SIMDI, aralikDk: 60, ...s })[0].clusterlar[0];

test('OS1 SQL: TOP N+1 + ORDER BY, OUTER APPLY, tam JSON secilmez, ISJSON, parametreli cluster', async () => {
  const sql = V._ic.SQL;
  assert.match(sql, /TOP \(50001\)/, 'satir tavani N+1 degil');
  assert.equal(V._ic.SATIR_TAVANI, 50000);
  assert.ok(!/CROSS APPLY/i.test(sql), 'CROSS APPLY bozuk JSON satirini kaybeder');
  assert.equal((sql.match(/OUTER APPLY OPENJSON/g) || []).length, 2);
  // Secim listesinde sonuc_json yalniz ISJSON(...) icinde: tam JSON Node'a tasinmaz.
  const secim = sql.slice(0, sql.indexOf('FROM app_hub_ocp_filo'));
  assert.ok(!/f\.sonuc_json(?!\))/.test(secim), 'tam sonuc_json secildi');
  assert.match(sql, /ISJSON\(f\.sonuc_json\) = 1/);
  dbDurum.sorgular = [];
  dbDurum.satirlar = [];
  await V.oku(
    { clusters: ['Ark-Prod-B', 'ark-prod-a', 'ark-prod-a'], simdi: SIMDI },
    { aralikDk: 60 }
  );
  const q = dbDurum.sorgular.find((x) => x.sql.includes('FROM app_hub_ocp_filo f'));
  assert.match(q.sql, /WHERE f\.cluster IN \(\$1, \$2\) AND f\.namespace LIKE '%-prod'/);
  assert.match(q.sql, /ORDER BY f\.cluster, f\.namespace, f\.uygulama, n_sira, c_sira\s*$/);
  assert.deepEqual(q.p, ['ark-prod-a', 'ark-prod-b']);
});

test('OS2 ozetle: ana nesne, imaj yolu, digest, etiketsiz, json-bozuk, cok-etiket, bayat siniri', () => {
  // 0'a olcekli Deployment (once) + Rollout (istenen 2): Rollout'un etiketi.
  const ana = tekOkuma([
    satir({ n_sira: 0, n_istenen: 0, imaj: `${REG}/kart-prod/kart-ui:0.9.0-1-prod` }),
    satir({ n_sira: 1, n_istenen: 2, imaj: `${REG}/kart-prod/kart-ui:1.0.0-1-prod` })
  ]);
  assert.deepEqual([ana.durum, ana.etiket], ['ok', '1.0.0-1-prod']);
  assert.equal(ana.imaj, `${REG}/kart-prod/kart-ui:1.0.0-1-prod`);
  assert.equal(ana.bayat, false);
  // Sira satir sirasindan degil n_sira'dan: ters gelen satirlar ayni sonucu verir.
  const ters = tekOkuma([
    satir({ n_sira: 1, n_istenen: 2, imaj: `${REG}/kart-prod/kart-ui:1.0.0-1-prod` }),
    satir({ n_sira: 0, n_istenen: 2, imaj: `${REG}/kart-prod/kart-ui:0.9.0-1-prod` })
  ]);
  assert.equal(ters.etiket, '0.9.0-1-prod', 'esit istenende ilk nesne (n_sira 0) secilmedi');

  assert.equal(
    tekOkuma([satir({ imaj: `${REG}/build-ns/kart-ui:1.0.0` })]).durum,
    'imaj-yolu-farkli'
  );
  assert.equal(
    tekOkuma([satir({ n_sira: null, n_istenen: null, c_sira: null, imaj: null })]).durum,
    'imaj-yok'
  );
  assert.equal(
    tekOkuma([satir({ imaj: `${REG}/kart-prod/kart-ui@sha256:${'a'.repeat(64)}` })]).durum,
    'digest'
  );
  assert.equal(tekOkuma([satir({ imaj: `${REG}/kart-prod/kart-ui` })]).durum, 'etiketsiz');
  assert.equal(tekOkuma([satir({ imaj: `${REG}/kart-prod/kart-ui:-kotu` })]).durum, 'etiketsiz');
  const bozuk = tekOkuma([satir({ gecerli: 0, n_sira: null, c_sira: null, imaj: null })]);
  assert.deepEqual([bozuk.durum, bozuk.etiket], ['json-bozuk', null]);
  const cok = tekOkuma([
    satir({ c_sira: 0 }),
    satir({ c_sira: 1, imaj: `${REG}/kart-prod/kart-ui:1.0.1-1-prod` })
  ]);
  assert.deepEqual([cok.durum, cok.etiket], ['cok-etiket', null]);
  // Yan container (baska imaj) karari bozmaz.
  const yan = tekOkuma([
    satir({ c_sira: 0 }),
    satir({ c_sira: 1, imaj: `${REG}/araclar/sidecar:3` })
  ]);
  assert.equal(yan.durum, 'ok');

  // Bayat: 2 x aralik (120 dk) siniri; zamani okunamayan okuma bayat.
  const yas = (dk) => new Date(SIMDI - dk * 60000).toISOString();
  assert.equal(tekOkuma([satir({ alinma: yas(120) })]).bayat, false);
  assert.equal(tekOkuma([satir({ alinma: yas(121) })]).bayat, true);
  assert.equal(tekOkuma([satir({ alinma: null })]).bayat, true);
  assert.equal(
    tekOkuma([satir({ alinma: new Date(yas(10)) })]).bayat,
    false,
    'Date nesnesi okunmadi'
  );

  // Uygulama basina cluster'lar; namespace / uygulama buyuk-kucuk harf ayni grup.
  const iki = V.ozetle(
    [
      satir({ cluster: 'ark-prod-b' }),
      satir({ cluster: 'ark-prod-a', uygulama: 'KART-UI', imaj: `${REG}/kart-prod/kart-ui:2.0.0` })
    ],
    { simdi: SIMDI, aralikDk: 60 }
  );
  assert.equal(iki.length, 1);
  assert.deepEqual(
    iki[0].clusterlar.map((c) => [c.cluster, c.etiket]),
    [
      ['ark-prod-a', '2.0.0'],
      ['ark-prod-b', '1.0.0-1-prod']
    ]
  );
});

test('OS3 oku: bos cluster listesi hata; N+1 satirda kesildi ve son grup atilir', async () => {
  await assert.rejects(() => V.oku({ clusters: [] }, { aralikDk: 60 }), /boş/);
  await assert.rejects(() => V.oku({ clusters: ['!!'] }, { aralikDk: 60 }), /boş/);
  await assert.rejects(() => V.oku({}, { aralikDk: 60 }), /liste/);

  const N = V._ic.SATIR_TAVANI;
  // N - 1 satir 'a' uygulamasi, sonra 'b' (N. ve N+1. satir): b eksik okunmus olabilir, atilir.
  const tam = Array.from({ length: N - 1 }, (_, i) => satir({ uygulama: 'kart-ui', c_sira: i }));
  const fazla = [
    ...tam,
    satir({ uygulama: 'b-ui', c_sira: 0 }),
    satir({ uygulama: 'b-ui', c_sira: 1 })
  ];
  const k = V._ic.kirp(fazla);
  assert.equal(k.kesildi, true);
  assert.equal(k.satirlar.length, N - 1);
  assert.ok(k.satirlar.every((r) => r.uygulama === 'kart-ui'));
  const tamN = V._ic.kirp(fazla.slice(0, N));
  assert.deepEqual([tamN.kesildi, tamN.satirlar.length], [false, N]);

  dbDurum.satirlar = [satir()];
  const d = await V.oku({ clusters: ['ark-prod-a'], simdi: SIMDI }, { aralikDk: 60 });
  assert.equal(d.kesildi, false);
  assert.deepEqual(d.clusterSuzgeci, ['ark-prod-a']);
  assert.equal(d.uygulamalar[0].clusterlar[0].etiket, '1.0.0-1-prod');
  assert.equal(d.sonKosu, null);
  dbDurum.satirlar = fazla;
  const dk = await V.oku({ clusters: ['ark-prod-a'], simdi: SIMDI }, { aralikDk: 60 });
  assert.equal(dk.kesildi, true);
  assert.deepEqual(
    dk.uygulamalar.map((u) => u.uygulama),
    ['kart-ui']
  );
  dbDurum.satirlar = [];
});

test('OS4 ortak kural: anaImajEtiketi kodlari paket kurulumu uyarilariyla birebir', () => {
  const P = require('../../nginx-console/spa-paket-kurulum.cjs');
  const nes = (...imajlar) => [{ istenen: 1, containerlar: imajlar.map((imaj) => ({ imaj })) }];
  const vakalar = [
    [nes(`${REG}/kart-prod/kart-ui:1.0.0`), null, null],
    [
      nes(`${REG}/kart-prod/kart-ui:1.0.0`, `${REG}/kart-prod/kart-ui:1.0.1`),
      'surum-farkli',
      'surum-farkli'
    ],
    [nes(`${REG}/baska/kart-ui:1.0.0`), 'imaj-yolu-farkli', 'imaj-yolu-farkli'],
    [nes(`${REG}/kart-prod/kart-ui@sha256:${'b'.repeat(64)}`), 'etiketsiz', 'etiketsiz'],
    [nes(`${REG}/kart-prod/kart-ui:-x`), 'etiketsiz', 'etiketsiz']
  ];
  for (const [nesneler, kod, uyari] of vakalar) {
    const e = V.anaImajEtiketi(nesneler, 'kart-prod', 'kart-ui');
    const o = P._ic.okumaSurumu(
      { cluster: 'ark-prod-a', alinma: TAZE, nesneler },
      'kart-prod',
      'kart-ui'
    );
    assert.equal(e.kod, kod);
    assert.equal(o.hata ? o.hata.kod : null, uyari);
    if (!kod) {
      assert.equal(o.etiket, e.etiket);
    }
  }
});
