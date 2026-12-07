// server/nginx-console/__tests__/baglanti-deseni.test.js - passthrough route saatlik baglanti deseni
// (baglanti-deseni.cjs; 2026-12-07). Saf; DB yok.
//
// Kilitler (girdi: route-trafik.cjs indeksle `desen` alani; 7 gunun tam olculen gunlerinin toplamlari):
//   BD1 kolonlar yok (desen null / gun null) -> olculemedi 'kolon-yok'; < 3 tam gun -> olculemedi 'az-gun'
//       (2 gun olculemedi, 3 gun olculur: sinir); sayilar bos (0 DEGIL)
//   BD2 kullanim: gunduz >= 3 x gece ve gunduz >= 1 (iki sinir: tam 3x ve tam 1 kullanim; altinda degil);
//       gece 0 iken gunduz >= 1 kullanim
//   BD3 yoklama: aktif >= 22 her gun, gece > 0, 0.67 <= gunduz/gece <= 1.5, hmax / max(1, hmin) <= 3 (her kosulun
//       siniri ve bir adim disari -> belirsiz)
//   BD4 belirsiz: ne gunluk dongu ne duz; hic trafik yok (0/0) belirsiz (yoklama DEGIL)
//   BD5 uygulamaDeseni: bir kullanim yeter; yoklama yalniz HEPSI yoklamaysa; hepsi olculemedi -> olculemedi;
//       karisik (yoklama + olculemedi) belirsiz; sayilar yalniz olculenden; bos liste null
//   BD6 esikler tek yerde, dondurulmus
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const D = require('../baglanti-deseni.cjs');

/** 7 tam gun; gunduz / gece SAATLIK ortalama verilir, toplama cevrilir (9 ve 6 saat x gun). */
const girdi = ({ gun = 7, gunduzS = 10, geceS = 10, aktifMin = 24, hmin = 8, hmax = 12 } = {}) => ({
  gun,
  gunduz: gunduzS * 9 * gun,
  gece: geceS * 6 * gun,
  aktifMin,
  hmin,
  hmax
});
const desen = (o) => D.baglantiDeseni(girdi(o)).desen;

test('BD1 kolon yok ve az gun: olculemedi, sayilar bos', () => {
  for (const d of [null, undefined, { gun: null }]) {
    const r = D.baglantiDeseni(d);
    assert.deepEqual(
      [r.desen, r.sebep, r.gun, r.gunduzSaatlik],
      ['olculemedi', 'kolon-yok', null, null]
    );
  }
  const iki = D.baglantiDeseni(girdi({ gun: 2, gunduzS: 100, geceS: 1 }));
  assert.deepEqual(
    [iki.desen, iki.sebep, iki.gun, iki.gunduzSaatlik],
    ['olculemedi', 'az-gun', 2, null]
  );
  assert.equal(D.baglantiDeseni(girdi({ gun: 0 })).sebep, 'az-gun');
  assert.equal(desen({ gun: 3, gunduzS: 100, geceS: 1 }), 'kullanim', '3 gun olculmeli');
  // Tam gun var ama toplam NULL (bozuk satir): olculemedi.
  assert.equal(D.baglantiDeseni({ ...girdi(), gunduz: null }).desen, 'olculemedi');
});

test('BD2 kullanim: belirgin gunluk dongu, sinirlar', () => {
  assert.equal(desen({ gunduzS: 30, geceS: 10 }), 'kullanim', 'tam 3x');
  assert.equal(desen({ gunduzS: 29.9, geceS: 10, aktifMin: 10 }), 'belirsiz', '3x altinda');
  assert.equal(desen({ gunduzS: 1, geceS: 0 }), 'kullanim', 'gece 0, gunduz tam 1');
  assert.equal(desen({ gunduzS: 0.9, geceS: 0 }), 'belirsiz', 'gunduz 1 altinda');
  const r = D.baglantiDeseni(girdi({ gunduzS: 40, geceS: 2 }));
  assert.deepEqual([r.gun, r.gunduzSaatlik, r.geceSaatlik, r.aktifMin], [7, 40, 2, 24]);
  assert.equal(r.sebep, null);
});

test('BD3 yoklama: duz ve kesintisiz, her kosulun siniri', () => {
  assert.equal(desen(), 'yoklama');
  // aktif saat
  assert.equal(desen({ aktifMin: 22 }), 'yoklama');
  assert.equal(desen({ aktifMin: 21 }), 'belirsiz');
  assert.equal(desen({ aktifMin: null }), 'belirsiz');
  // gunduz / gece orani
  assert.equal(desen({ gunduzS: 67, geceS: 100, hmin: 60, hmax: 120 }), 'yoklama', 'oran tam 0.67');
  assert.equal(desen({ gunduzS: 66, geceS: 100, hmin: 60, hmax: 120 }), 'belirsiz');
  assert.equal(desen({ gunduzS: 15, geceS: 10 }), 'yoklama', 'oran tam 1.5');
  assert.equal(desen({ gunduzS: 15.1, geceS: 10 }), 'belirsiz');
  // gece 0: oran yok -> yoklama DEGIL (gunduz < 1 ise kullanim da degil)
  assert.equal(desen({ gunduzS: 0.5, geceS: 0 }), 'belirsiz');
  // en yogun / en sakin saat
  assert.equal(desen({ hmin: 4, hmax: 12 }), 'yoklama', 'tam 3x');
  assert.equal(desen({ hmin: 4, hmax: 13 }), 'belirsiz');
  assert.equal(desen({ hmin: 0, hmax: 3 }), 'yoklama', 'hmin 0 -> payda 1');
  assert.equal(desen({ hmin: 0, hmax: 4 }), 'belirsiz');
  assert.equal(desen({ hmin: null }), 'belirsiz');
});

test('BD4 belirsiz: hic trafik yok yoklama sayilmaz', () => {
  assert.equal(desen({ gunduzS: 0, geceS: 0, aktifMin: 0, hmin: 0, hmax: 0 }), 'belirsiz');
  assert.equal(desen({ gunduzS: 20, geceS: 10, aktifMin: 15 }), 'belirsiz');
});

test('BD5 uygulamaDeseni: birlesim kurali ve sayilar', () => {
  const k = D.baglantiDeseni(girdi({ gunduzS: 40, geceS: 2, aktifMin: 18 }));
  const y = D.baglantiDeseni(girdi({ gun: 5 }));
  const b = D.baglantiDeseni(girdi({ gunduzS: 20, geceS: 10, aktifMin: 15 }));
  const o = D.baglantiDeseni(null);
  assert.equal(D.uygulamaDeseni([]), null);
  assert.equal(D.uygulamaDeseni(undefined), null);
  assert.equal(D.uygulamaDeseni([y, k, o]).desen, 'kullanim');
  assert.equal(D.uygulamaDeseni([y, y]).desen, 'yoklama');
  assert.equal(D.uygulamaDeseni([y, o]).desen, 'belirsiz', 'olculmeyen route kullaniyor olabilir');
  assert.equal(D.uygulamaDeseni([y, b]).desen, 'belirsiz');
  assert.equal(D.uygulamaDeseni([o, o]).desen, 'olculemedi');
  const r = D.uygulamaDeseni([k, y, o]);
  assert.deepEqual(
    [r.route, r.kullanim, r.yoklama, r.belirsiz, r.olculemedi, r.gun, r.aktifMin],
    [3, 1, 1, 0, 1, 5, 18]
  );
  assert.equal(r.gunduzSaatlik, 50);
  assert.equal(r.geceSaatlik, 12);
  const yalnizO = D.uygulamaDeseni([o]);
  assert.deepEqual([yalnizO.gun, yalnizO.gunduzSaatlik, yalnizO.aktifMin], [null, null, null]);
});

test('BD6 esikler tek yerde ve dondurulmus', () => {
  assert.ok(Object.isFrozen(D.DESEN_ESIK));
  assert.deepEqual(
    [
      D.DESEN_ESIK.minGun,
      D.DESEN_ESIK.gunduzSaat,
      D.DESEN_ESIK.geceSaat,
      D.DESEN_ESIK.kullanimOrani,
      D.DESEN_ESIK.yoklamaMinAktifSaat
    ],
    [3, 9, 6, 3, 22]
  );
  const src = require('node:fs').readFileSync(require.resolve('../baglanti-deseni.cjs'), 'utf8');
  assert.match(src, /sahada kalibre edilmeli/);
});
