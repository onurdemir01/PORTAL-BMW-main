// server/nginx-console/baglanti-deseni.cjs - passthrough (yalniz baglanti sayan) route'un saatlik DESENI (2026-12-07).
//
// Kullanici karari (2026-12-07): passthrough route'ta router yalniz TCP baglantisi sayar (HTTP yok); gercek
// kullanici trafigini izleme / yoklama (monitor, probe) baglantisindan ayirmak icin gunluk satirdaki saatlik
// ozet kolonlari (conn_day, conn_night, conn_active, conn_hmin, conn_hmax, conn_hours; route_traffic isi saat
// basina 1 saatlik dilim okur, Prometheus'a ek yuk yok) son 7 gunde degerlendirilir.
//
// HUKUM BIR ISARETTIR, KANIT DEGIL: esikler sahada kalibre edilmeli (asagidaki DESEN_ESIK tek yer).
//   olculemedi  kolonlar yok ya da tam olculen (conn_hours = 24) gun sayisi < minGun
//   kullanim    gunduz saatlik ortalama >= kullanimOrani x gece ve >= kullanimMinSaatlik (belirgin gunluk dongu)
//   yoklama     her olculen gunde aktif saat >= yoklamaMinAktifSaat, gece > 0, gunduz / gece orani
//               [yoklamaOranAlt, yoklamaOranUst] icinde ve en yogun saat / en sakin saat <= yoklamaMaxMinOrani
//               (duz ve kesintisiz: izleme / yoklama olasi)
//   belirsiz    aksi
// Gunduz = yerel 09:00-18:00 (9 saat), gece = yerel 00:00-06:00 (6 saat); Europe/Istanbul (yukleyici kurali).
'use strict';

// Esikler: sahada kalibre edilmeli (ilk degerler 2026-12-07 sozlesmesi).
const DESEN_ESIK = Object.freeze({
  minGun: 3,
  tamSaat: 24,
  gunduzSaat: 9,
  geceSaat: 6,
  kullanimOrani: 3,
  kullanimMinSaatlik: 1,
  yoklamaMinAktifSaat: 22,
  yoklamaOranAlt: 0.67,
  yoklamaOranUst: 1.5,
  yoklamaMaxMinOrani: 3
});

const DESENLER = Object.freeze(['kullanim', 'yoklama', 'belirsiz', 'olculemedi']);

const sayiMi = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Tek route'un 7 gunluk deseni. Girdi route-trafik.cjs indeksle `desen` alani (yalniz conn_hours = 24 olan
 * gunlerin toplamlari); null = kolonlar yok. Saf.
 * @param {{gun: number|null, gunduz: number|null, gece: number|null, aktifMin: number|null,
 *          hmin: number|null, hmax: number|null}|null|undefined} d
 * @returns {{desen: 'kullanim'|'yoklama'|'belirsiz'|'olculemedi', sebep: string|null, gun: number|null,
 *            gunduzSaatlik: number|null, geceSaatlik: number|null, aktifMin: number|null,
 *            hmin: number|null, hmax: number|null}}
 */
function baglantiDeseni(d) {
  const bos = {
    gun: null,
    gunduzSaatlik: null,
    geceSaatlik: null,
    aktifMin: null,
    hmin: null,
    hmax: null
  };
  if (!d || !sayiMi(d.gun)) {
    return { ...bos, desen: 'olculemedi', sebep: 'kolon-yok' };
  }
  const gun = d.gun;
  if (gun < DESEN_ESIK.minGun || !sayiMi(d.gunduz) || !sayiMi(d.gece)) {
    return { ...bos, gun, desen: 'olculemedi', sebep: 'az-gun' };
  }
  const gunduzSaatlik = d.gunduz / (DESEN_ESIK.gunduzSaat * gun);
  const geceSaatlik = d.gece / (DESEN_ESIK.geceSaat * gun);
  const aktifMin = sayiMi(d.aktifMin) ? d.aktifMin : null;
  const hmin = sayiMi(d.hmin) ? d.hmin : null;
  const hmax = sayiMi(d.hmax) ? d.hmax : null;
  const sayilar = { gun, gunduzSaatlik, geceSaatlik, aktifMin, hmin, hmax };
  if (
    gunduzSaatlik >= DESEN_ESIK.kullanimOrani * geceSaatlik &&
    gunduzSaatlik >= DESEN_ESIK.kullanimMinSaatlik
  ) {
    return { ...sayilar, desen: 'kullanim', sebep: null };
  }
  const oran = geceSaatlik > 0 ? gunduzSaatlik / geceSaatlik : null;
  const duz =
    aktifMin != null &&
    aktifMin >= DESEN_ESIK.yoklamaMinAktifSaat &&
    oran != null &&
    oran >= DESEN_ESIK.yoklamaOranAlt &&
    oran <= DESEN_ESIK.yoklamaOranUst &&
    hmin != null &&
    hmax != null &&
    hmax / Math.max(1, hmin) <= DESEN_ESIK.yoklamaMaxMinOrani;
  return { ...sayilar, desen: duz ? 'yoklama' : 'belirsiz', sebep: null };
}

/**
 * Uygulama duzeyi desen: yalniz baglanti sayaciyla 'var' olan route'larin desenlerinden.
 *   null        boyle route yok
 *   kullanim    >=1 route kullanim deseni (gercek kullanici olasi; tek route yeter)
 *   yoklama     TUM route'lar yoklama deseni
 *   olculemedi  TUM route'lar olculemedi
 *   belirsiz    aksi (karisik; yoklama + olculemedi dahil: olculmeyen route kullaniyor olabilir)
 * Saatlik ortalamalar olculen route'larin toplami, gun / aktif saat en kucugu. Saf.
 * @param {ReturnType<typeof baglantiDeseni>[]} liste
 */
function uygulamaDeseni(liste) {
  const d = (liste || []).filter(Boolean);
  if (!d.length) {
    return null;
  }
  /** @type {Record<string, number>} */
  const say = Object.fromEntries(DESENLER.map((k) => [k, 0]));
  for (const x of d) {
    say[x.desen] += 1;
  }
  let desen = 'belirsiz';
  if (say.kullanim) {
    desen = 'kullanim';
  } else if (say.yoklama === d.length) {
    desen = 'yoklama';
  } else if (say.olculemedi === d.length) {
    desen = 'olculemedi';
  }
  const olculen = d.filter((x) => x.desen !== 'olculemedi');
  const topla = (alan) => (olculen.length ? olculen.reduce((a, x) => a + (x[alan] || 0), 0) : null);
  const enAz = (alan) => {
    const v = olculen.map((x) => x[alan]).filter(sayiMi);
    return v.length ? Math.min(...v) : null;
  };
  return {
    desen,
    route: d.length,
    kullanim: say.kullanim,
    yoklama: say.yoklama,
    belirsiz: say.belirsiz,
    olculemedi: say.olculemedi,
    gun: enAz('gun'),
    gunduzSaatlik: topla('gunduzSaatlik'),
    geceSaatlik: topla('geceSaatlik'),
    aktifMin: enAz('aktifMin')
  };
}

module.exports = { baglantiDeseni, uygulamaDeseni, DESEN_ESIK, DESENLER };
