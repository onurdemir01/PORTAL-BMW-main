// src/components/nginx_console/spaIntranetEnvanterSaf.ts — SPA Uygulamaları › Nginx filoları › Intranet sekmesinin saf
// yardımcıları (SpaIntranetEnvanter, 2026-12-02 ADIM E).
//
// Kullanıcı (2026-12-02): PROD intranet Nginx filosundaki intranet SPA'ları; satır = uygulama (servis sayfası yok).
// Sütunlar Uygulama, Sürüm (sunucu başına; Internet sekmesiyle aynı gösterim), Eşitlik, OpenShift sürümü,
// OpenShift'te istek (7 gün), CORS, NO_CACHE. Eşitleme düğmesi YOK.
//
// Veri: Internet sekmesiyle AYNI iki uç (servis envanteri + SPA özeti) ve aynı hücre kararları (spaInternetEnvanterSaf).
// Sınıf: özet satırının `agSinifi` değeri (networkDomain kazanır; Özet ve Uygulamalar ile aynı). Sınıfı intranet
// olmayan ya da ölçülemeyen uygulama listeden SESSİZCE düşmez: ayrı sayılır ve istenirse gösterilir.
// İstek: OpenShift router route trafiği (trafik.ocp, tüm uzun route'lar); ölçülemezse Dynatrace; ikisi de yoksa
// "ölçülemedi" ("yok" ya da "0" DEĞİL). Kaynak hücrede yazılır.
// Geçiş (2026-12-04, I47): Intranet SPA geçiş takviminden (salt okunur) set + tarih (+ DC); bir uygulamaya birden
// çok set / DC düşebilir, hepsi yazılır. Takvimde yoksa "takvimde yok" (soluk), okunamazsa "okunamadı"; özet satırı
// olmadan (OCP adı bilinmeden) eşleşmezse "eşlenemedi" (takvimde yok DENMEZ).
import type {
  NcServisEnvanter,
  NcServisFilo,
  NcServisSatiri,
  SpaGecisUygulama,
  SpaOzetBaglantiDeseni,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';
import {
  corsKarari,
  esitlikKarari,
  noCacheKarari,
  ozetSatiriBul,
  servisAdi,
  type Karar,
  type OzetBagi
} from './spaInternetEnvanterSaf';

const karar = (k: Partial<Karar> & { metin: string }): Karar => ({
  ton: null,
  olcum: false,
  soluk: false,
  ipucu: '',
  ...k
});
const olculemedi = (ipucu: string): Karar =>
  karar({ metin: 'ölçülemedi', ton: 'uyari', olcum: true, ipucu });

/** Intranet filosu (yanıtta yoksa null: filo kurum ayarında tanımlı değil). */
export function intranetFilosu(d: NcServisEnvanter): NcServisFilo | null {
  return d.filolar.find((f) => f.id === 'intranet') || null;
}

/** Uygulama satırı: aynı uygulama birden çok intranet vhost'unda tanımlı olabilir (servis başına bir kayıt). */
export interface Uygulama {
  key: string;
  ns: string;
  app: string;
  servisler: { servis: string; r: NcServisSatiri }[];
}

/** Filo -> uygulama satırları (anahtar sırasıyla; servis ayrımı satır içinde). */
export function intranetUygulamalari(f: NcServisFilo): Uygulama[] {
  const m = new Map<string, Uygulama>();
  for (const s of f.servisler) {
    for (const r of s.uygulamalar) {
      const u = m.get(r.key) || { key: r.key, ns: r.ns, app: r.app, servisler: [] };
      u.servisler.push({ servis: s.servis, r });
      m.set(r.key, u);
    }
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** Uygulamanın paket satırı (paket alanları servisten bağımsızdır; ilki yeter). */
export const paketSatiri = (u: Uygulama): NcServisSatiri => u.servisler[0].r;

/**
 * Ağ sınıfına göre bölme: intranet sınıfı önce; ötekiler sebebiyle etiketlenir (sessizce düşmez). Filo intranet
 * Nginx'inde kurulu her uygulama varsayılan olarak listelenir (kullanıcı 2026-12-03: "intranet kısmı bomboş
 * geldi"; o gün beyanı olmayan uygulama kural gereği internet sayıldığı için filonun çoğu gizleniyordu). 2026-12-07
 * kararından beri networkDomain anahtarı olmayan uygulama internet sayılmaz: sınıfı route TLS tipinden gelir.
 */
export type SinifDurumu = 'intranet' | 'internet' | 'olculemedi' | 'ozet-yok';
export function sinifDurumu(u: Uygulama, harita: ReadonlyMap<string, SpaOzetSatir>): SinifDurumu {
  const s = ozetSatiriBul(paketSatiri(u), harita);
  if (!s) {
    return 'ozet-yok';
  }
  return s.agSinifi?.deger || 'olculemedi';
}

export type SinifDisi = Exclude<SinifDurumu, 'intranet'>;
export const SINIF_DISI_METNI: Record<SinifDisi, string> = {
  internet: 'sınıfı internet',
  olculemedi: 'sınıfı ölçülemedi',
  'ozet-yok': 'SPA özetinde yok'
};

/**
 * Birden çok servis vhost'undaki kararların birleşimi: tek servis ya da hepsi aynıysa o karar; farklıysa
 * "servislerde farklı" (servis başına ipucuyla). Sıra: servis sırası.
 */
export function servisBirlesimi(
  kararlar: { servis: string; k: Karar }[],
  bos: () => Karar = () => olculemedi('Tanım yok.')
): Karar {
  if (!kararlar.length) {
    return bos();
  }
  const ilk = kararlar[0].k;
  if (kararlar.every((x) => x.k.metin === ilk.metin && x.k.ton === ilk.ton)) {
    if (kararlar.length === 1) {
      return ilk;
    }
    return {
      ...ilk,
      ipucu: `${ilk.ipucu}\nServisler: ${kararlar.map((x) => servisAdi(x.servis)).join(', ')}`
    };
  }
  return karar({
    metin: 'servislerde farklı',
    ton: 'kotu',
    ipucu: kararlar.map((x) => `${servisAdi(x.servis)}: ${x.k.metin}`).join('\n')
  });
}

/** CORS (servis vhost'u başına ölçülür; uygulama satırında birleşik). */
export const corsBirlesik = (u: Uygulama): Karar =>
  servisBirlesimi(
    u.servisler.map((x) => ({ servis: x.servis, k: corsKarari(x.r.cors, x.r.hucreler) }))
  );

/** NO_CACHE (servis vhost'u başına ölçülür; uygulama satırında birleşik). */
export const noCacheBirlesik = (u: Uygulama): Karar =>
  servisBirlesimi(
    u.servisler.map((x) => ({ servis: x.servis, k: noCacheKarari(x.r.noCache, x.r.hucreler) }))
  );

/**
 * Eşitlik: her servisin kararı; en kötüsü yazılır (farklı > ölçülemedi > eşit). "Tüm sunucularda eşit" ancak her
 * servis vhost'unda eşitse.
 */
export function esitlikBirlesik(u: Uygulama, hostlar: readonly string[]): Karar {
  const ks = u.servisler.map((x) => ({ servis: x.servis, k: esitlikKarari(x.r, hostlar) }));
  const kotu = ks.find((x) => x.k.ton === 'kotu');
  const secilen = kotu || ks.find((x) => x.k.olcum) || ks[0];
  if (ks.length === 1) {
    return secilen.k;
  }
  return { ...secilen.k, ipucu: `${servisAdi(secilen.servis)}: ${secilen.k.ipucu}` };
}

// ── OpenShift'te istek (7 gün) ─────────────────────────────────────────────────────────────

export interface IstekKarari extends Karar {
  /** Ölçüm kaynağı (hücrede soluk yazılır); ölçülemediyse null. */
  kaynak: 'OpenShift' | 'Dynatrace' | null;
}

const ROUTE_SEBEP: Record<string, string> = {
  okunamadi: 'route trafik tablosu okunamadı',
  'tablo-yok': 'route trafik tablosu yok',
  'kume-olculmedi': 'cluster route trafiği ölçülmedi (yetki ya da tarama yok)',
  kesildi: 'okuma kesildi',
  'baglanti-olculmedi': 'bağlantı sayacı ölçülmedi',
  'seri-yok': 'route son günde seri üretmedi',
  'eksik-gun': 'route bazı günlerde ölçülmedi',
  bayat: 'ölçüm eski'
};

/** Route düzeyinin neden karar veremediği (ipucu için). */
function routeNedeni(o: NonNullable<SpaOzetSatir['trafik']['ocp']> | null | undefined): string {
  if (!o) {
    return "OpenShift: uygulamanın uzun route'u yok.";
  }
  const s = Object.entries(o.sebepler || {})
    .map(([k, n]) => `${ROUTE_SEBEP[k] || k} (${fmtNumber(n)})`)
    .join(', ');
  const ek = s ? `: ${s}` : '';
  return `OpenShift: ${fmtNumber(o.olculemedi)}/${fmtNumber(o.route)} route ölçülemedi${ek}.`;
}

/** Dynatrace cluster kapsamı 'ölçülen/toplam' (kisaUsage) kısmi mi: sayı yalnız ölçülen cluster'ların toplamı. */
export function dynatraceKismi(olcum: string | null | undefined): boolean {
  const m = /^(\d+)\/(\d+)$/.exec(olcum || '');
  return !!m && Number(m[1]) < Number(m[2]);
}

/**
 * Dynatrace yedeği (route düzeyi karar veremediğinde). Sütun 7 günü sorar; Dynatrace penceresi (üretimde 35 gün)
 * 7 değilse sayı 7 günlük sayı gibi yazılmaz:
 *   var, pencere > 7 ya da bilinmiyor -> "N günde var" (uyarı; son 7 günde istek olduğu bilinmiyor)
 *   var, pencere < 7 ya da cluster kapsamı kısmi -> "≥ N" (alt sınır, uyarı)
 *   yok, pencere ≥ 7 -> "0" (N günde hiç istek yok = 7 günde de yok); pencere < 7 ya da bilinmiyor -> kısmi
 */
function dynatraceKarari(t: SpaOzetSatir['trafik'], routeNot: string): IstekKarari {
  const pencere = t.pencereGun;
  const kisa = pencere != null && pencere < 7;
  const uzun = pencere == null || pencere > 7;
  const kismi = dynatraceKismi(t.olcum);
  const pencereMetni = pencere == null ? ', pencere bilinmiyor' : `, son ${fmtNumber(pencere)} gün`;
  const kapsam = kismi
    ? `\nDynatrace: ${t.olcum} cluster ölçüldü; sayı yalnız ölçülenlerin toplamı.`
    : '';
  const not = `${routeNot}\nDynatrace servis çağrıları${pencereMetni}.${kapsam}`;
  if (t.istek === 'var') {
    if (t.reqShown == null) {
      return {
        ...karar({ metin: 'var', ton: 'uyari', ipucu: `İstek var; sayı yok.\n${not}` }),
        kaynak: 'Dynatrace'
      };
    }
    const sayi = fmtNumber(t.reqShown);
    if (uzun) {
      return {
        ...karar({
          metin: pencere == null ? 'var' : `${fmtNumber(pencere)} günde var`,
          ton: 'uyari',
          ipucu: `${pencere == null ? 'Pencere bilinmiyor' : `${fmtNumber(pencere)} günde`}: ${sayi} istek. Son 7 günde istek olup olmadığı bilinmiyor.\n${not}`
        }),
        kaynak: 'Dynatrace'
      };
    }
    if (kisa || kismi) {
      return {
        ...karar({
          metin: `≥ ${sayi}`,
          ton: 'uyari',
          ipucu: `Sayı alt sınır (pencere 7 günden kısa ya da cluster'ların bir kısmı ölçüldü).\n${not}`
        }),
        kaynak: 'Dynatrace'
      };
    }
    return { ...karar({ metin: sayi, ipucu: `İstek var.\n${not}` }), kaynak: 'Dynatrace' };
  }
  if (t.istek === 'yok') {
    if (pencere == null || kisa) {
      return {
        ...karar({
          metin: pencere == null ? '0 (pencere ?)' : `0 (${fmtNumber(pencere)} gün)`,
          ton: 'uyari',
          olcum: true,
          ipucu: `${pencere == null ? 'Ölçülen pencerede (uzunluğu bilinmiyor)' : `Yalnız ${fmtNumber(pencere)} gün ölçüldü ve bu günlerde`} istek görülmedi; ölçülmeyen günler bilinmiyor (7 gün için düz "0" yazılmaz).\n${not}`
        }),
        kaynak: 'Dynatrace'
      };
    }
    return { ...karar({ metin: '0', ipucu: `Ölçüldü: istek yok.\n${not}` }), kaynak: 'Dynatrace' };
  }
  const neden =
    t.istek === 'servis-yok'
      ? "Dynatrace'te uygulamanın servisi oluşmamış (istek yok demek değil)."
      : 'Dynatrace ölçümü yok ya da okunamadı.';
  return { ...olculemedi(`${routeNot}\n${neden}`), kaynak: null };
}

/** Hücre son eki (yalnız bağlantıyla "var" iken); ölçülemediyse ek yok ("var" kalır). */
const DESEN_EKI: Record<SpaOzetBaglantiDeseni['desen'], string> = {
  kullanim: ' · kullanım deseni',
  yoklama: ' · yoklama deseni?',
  belirsiz: ' · desen belirsiz',
  olculemedi: ''
};
const DESEN_ADI: Record<SpaOzetBaglantiDeseni['desen'], string> = {
  kullanim: 'gündüz belirgin yüksek (kullanıcı trafiği olası)',
  yoklama: 'gün boyu düz ve kesintisiz (izleme / yoklama olası)',
  belirsiz: 'belirsiz',
  olculemedi: 'ölçülemedi (saatlik kolonlar yok ya da 3 günden az tam ölçüm)'
};
const saatlik = (v: number | null) => (v == null ? '—' : fmtNumber(Math.round(v * 10) / 10));

/**
 * Bağlantı deseni (yalnız bağlantı sayan route'lar, son 7 gün saatlik özet): hücre eki + ipucu satırı. İşarettir,
 * kanıt değil; desen yoksa (eski sunucu) ek ve satır boş.
 */
export function desenNotu(d: SpaOzetBaglantiDeseni | null | undefined): {
  ek: string;
  ipucu: string;
} {
  if (!d) {
    return { ek: '', ipucu: '' };
  }
  const dagilim =
    d.route > 1
      ? ` (${fmtNumber(d.route)} route: ${fmtNumber(d.kullanim)} kullanım, ${fmtNumber(d.yoklama)} yoklama, ${fmtNumber(d.belirsiz)} belirsiz, ${fmtNumber(d.olculemedi)} ölçülemedi)`
      : '';
  const aktif = d.aktifMin == null ? '—' : fmtNumber(d.aktifMin);
  const gunSayisi = d.gun == null ? '—' : fmtNumber(d.gun);
  const sayilar =
    d.desen === 'olculemedi'
      ? ''
      : `\nSaatlik ortalama bağlantı: gündüz (09-18) ${saatlik(d.gunduzSaatlik)}, gece (00-06) ${saatlik(d.geceSaatlik)}; günde en az ${aktif}/24 aktif saat; ${gunSayisi} gün.`;
  return {
    ek: DESEN_EKI[d.desen],
    ipucu: `\nBağlantı deseni: ${DESEN_ADI[d.desen]}${dagilim}.${sayilar}\nDesen bir işarettir, kanıt değil (eşikler sahada kalibre edilmeli).`
  };
}

/**
 * Bağlantı sayılı hücre (2026-12-08): yalnız bağlantı sayan (passthrough) route'ların 7 gün bağlantı toplamı yazılır;
 * HTTP istek sayısı da varsa ikisi yan yana ("N istek · M bağlantı"). Bağlantı istek değildir (passthrough'ta router
 * TLS'i açmaz; bir bağlantı birden çok istek taşır), toplanmaz. "≥" yalnız gerçekten eksik ölçümde: ölçülemeyen route
 * ya da 7 günden kısa ölçüm (istek ya da bağlantı).
 */
function baglantiKarari(
  o: NonNullable<SpaOzetSatir['trafik']['ocp']>,
  conn: number,
  reqVar: boolean,
  not: string
): Karar {
  const connKisa = o.baglantiGun != null && o.baglantiGun < 7;
  const eksikOlcum = o.olculemedi > 0 || (o.olculenGun != null && o.olculenGun < 7) || connKisa;
  const onEk = eksikOlcum ? '≥ ' : '';
  const desen = desenNotu(o.desen);
  const connMetni = `${fmtNumber(conn)} bağlantı`;
  const metin = reqVar
    ? `${onEk}${fmtNumber(o.req7 ?? 0)} istek · ${connMetni}`
    : `${onEk}${connMetni}${desen.ek}`;
  const gunNotu = connKisa ? ` (en kısa ${fmtNumber(o.baglantiGun ?? 0)} gün ölçüldü)` : '';
  const genis = o.genisPencere
    ? '\nPencerede 7 günden uzun satır var (route trafik işinin ilk koşusu): sayı 7 günden uzun dönemi kapsayabilir, fazla olabilir.'
    : '';
  const alt = eksikOlcum
    ? '\nSayılar alt sınır: ölçülemeyen route ya da 7 günden kısa ölçüm var.'
    : '';
  return karar({
    metin,
    ton: eksikOlcum || o.genisPencere ? 'uyari' : null,
    ipucu:
      `HTTP isteği sayılmayan route'larda son 7 günde ${connMetni}${gunNotu}. Bağlantı istek değildir: passthrough'ta ` +
      `router TLS'i açmaz, HTTP isteğini göremez; bir bağlantı birden çok istek taşıyabilir, hiç taşımayabilir de ` +
      `(ör. TLS yoklaması; HTTP'yi ölçen route'ta istek 0 iken yalnız bağlantı böyledir).` +
      `${alt}${genis}${desen.ipucu}${not}`
  });
}

/**
 * OpenShift'te istek (7 gün): önce route trafiği (tüm uzun route'lar, trafik.ocp); route düzeyi karar veremezse
 * (uzun route yok ya da ölçülemedi) Dynatrace; ikisi de yoksa ölçülemedi. Ölçülmeyen hiçbir zaman "0" değil.
 * `yalnizOpenShift` (SPA Uygulamaları tablosu, 2026-12-08, kullanıcı: "mutlaka OpenShift route metriğinden gelsin"):
 * Dynatrace yedeği ve Dynatrace çelişki notu yok; route düzeyi karar veremezse ölçülemedi.
 */
export function ocpIstekKarari(
  b: OzetBagi,
  secenek: { yalnizOpenShift?: boolean } = {}
): IstekKarari {
  if (b.durum === 'yukleniyor') {
    return { ...karar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' }), kaynak: null };
  }
  if (b.durum === 'hata') {
    return { ...olculemedi(`SPA özeti okunamadı: ${b.sebep}`), kaynak: null };
  }
  if (b.durum === 'satir-yok' || !b.satir.trafik) {
    return { ...olculemedi('Uygulama SPA özetinde yok; istek okunamadı.'), kaynak: null };
  }
  const t = b.satir.trafik;
  const o = t.ocp;
  const routeNot = "OpenShift router, son 7 gün, uygulamanın tüm uzun route'ları";
  if (o?.durum === 'var') {
    const gun =
      o.olculenGun != null && o.olculenGun < 7 ? `, ölçülen ${fmtNumber(o.olculenGun)} gün` : '';
    const bag = o.baglanti
      ? `\n${fmtNumber(o.baglanti)} route yalnız bağlantı sayıyor (HTTP isteği bilinmiyor).`
      : '';
    const eksik = o.olculemedi ? `\n${routeNedeni(o)}` : '';
    // Bağlantı sayısı (2026-12-08, kullanıcı: "gerçekten kaç connection olduğunu" görelim): yalnız bağlantı sayan
    // (passthrough) route'ların 7 gün toplamı. Eski sunucu yanıtında alan yok: hücre eskisi gibi "var" / "≥ N".
    const conn = o.baglanti ? (o.baglantiConn7 ?? null) : null;
    if (conn != null) {
      const reqVar = o.req7 != null && o.req7 > 0;
      return {
        ...baglantiKarari(o, conn, reqVar, `${bag}${eksik}\n${routeNot}${gun}.`),
        kaynak: 'OpenShift'
      };
    }
    if (o.req7 == null || (o.req7 === 0 && o.baglanti)) {
      // Yalnız bağlantı sayan route'larda saatlik desen (2026-12-07): "var" değişmez, yalnız işaret eklenir.
      const desen = desenNotu(o.baglanti ? o.desen : null);
      return {
        ...karar({
          metin: `var${desen.ek}`,
          ton: 'uyari',
          ipucu: `İstek ya da bağlantı var; sayı bilinmiyor.${bag}${desen.ipucu}${eksik}\n${routeNot}${gun}.`
        }),
        kaynak: 'OpenShift'
      };
    }
    if (o.altSinir) {
      return {
        ...karar({
          metin: `≥ ${fmtNumber(o.req7)}`,
          ton: 'uyari',
          ipucu: `Sayı alt sınır.${bag}${eksik}\n${routeNot}${gun}.`
        }),
        kaynak: 'OpenShift'
      };
    }
    return {
      ...karar({ metin: fmtNumber(o.req7), ipucu: `${routeNot}.` }),
      kaynak: 'OpenShift'
    };
  }
  if (o?.durum === 'yok') {
    if (o.olculenGun != null && o.olculenGun < 7) {
      return {
        ...karar({
          metin: `0 (${fmtNumber(o.olculenGun)} gün)`,
          ton: 'uyari',
          olcum: true,
          ipucu: `Yalnız ${fmtNumber(o.olculenGun)} gün ölçüldü ve bu günlerde istek / bağlantı yok; ölçülmeyen günler bilinmiyor (7 gün için düz "0" yazılmaz).\n${routeNot}.`
        }),
        kaynak: 'OpenShift'
      };
    }
    const celiski =
      !secenek.yalnizOpenShift && t.istek === 'var'
        ? '\nDynatrace istek görüyor (kısa DNS ya da küme içi çağrı olabilir).'
        : '';
    return {
      ...karar({ metin: '0', ipucu: `Ölçüldü: route'lar istek almadı.${celiski}\n${routeNot}.` }),
      kaynak: 'OpenShift'
    };
  }
  if (secenek.yalnizOpenShift) {
    return { ...olculemedi(routeNedeni(o)), kaynak: null };
  }
  return dynatraceKarari(t, routeNedeni(o));
}

/** Sınıfı intranet olmayan uygulamaların sebep sayacı (başlık notu için). */
export function sinifSayaci(durumlar: readonly SinifDisi[]): Record<SinifDisi, number> {
  const out: Record<SinifDisi, number> = {
    internet: 0,
    olculemedi: 0,
    'ozet-yok': 0
  };
  for (const d of durumlar) {
    out[d] += 1;
  }
  return out;
}

// ── Geçiş (Intranet SPA geçiş takvimi, salt okunur; 2026-12-04) ──────────────────────────────────────

export type GecisDurumu =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | {
      durum: 'hazir';
      harita: ReadonlyMap<string, SpaGecisUygulama>;
      /** Set planı okunamadı: DC bilinmiyor ("DC yok" DEĞİL). */
      planOkunamadi: string | null;
    };

const gecisAnahtari = (ns: string, app: string) => `${ns}|${app}`.toLowerCase();

/** Takvim yanıtı -> `ns|uygulama` (küçük harf) haritası. */
export function gecisHaritasi(liste: readonly SpaGecisUygulama[]): Map<string, SpaGecisUygulama> {
  return new Map(liste.map((u) => [gecisAnahtari(u.namespace, u.uygulama), u]));
}

/**
 * Uygulamanın takvim kaydı: önce özet satırının OCP namespace'i (takvim OCP yazımıyla yüklendi), sonra Nginx
 * dizininin ns'i, sonra ns + '-prod' (özet eşlemesiyle aynı sıra).
 */
export function gecisBul(
  u: Uygulama,
  ozetSatiri: SpaOzetSatir | null,
  harita: ReadonlyMap<string, SpaGecisUygulama>
): SpaGecisUygulama | null {
  const adaylar = [
    ozetSatiri ? gecisAnahtari(ozetSatiri.namespace, ozetSatiri.uygulama) : null,
    gecisAnahtari(u.ns, u.app),
    u.ns.toLowerCase().endsWith('-prod') ? null : gecisAnahtari(`${u.ns}-prod`, u.app)
  ];
  for (const a of adaylar) {
    if (a && harita.has(a)) {
      return harita.get(a) || null;
    }
  }
  return null;
}

/** ISO (yyyy-mm-dd) -> gg.aa.yyyy; geçersizse olduğu gibi. */
export function gecisTarihi(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || '';
}

export interface GecisKarari {
  /** Hücre satırları: geçiş başına "Set · tarih · DC". */
  satirlar: string[];
  ton: 'uyari' | null;
  soluk: boolean;
  ipucu: string;
}

/**
 * Geçiş hücresi: takvimdeki her set (tarih sırasıyla) ayrı satır; DC set planından. Takvimde yoksa "takvimde yok"
 * (soluk, "—" DEĞİL: boş hücre "bilinmiyor" sanılmasın); takvim okunamadıysa "okunamadı" (takvimde yok DENMEZ).
 * Takvim OCP namespace yazımıyla yüklendi: özet satırı yoksa (yükleniyor / okunamadı / uygulama özette yok) ve Nginx
 * dizin anahtarları tutmadıysa eşleme ÖLÇÜLEMEDİ; "takvimde yok" yalnız OCP adıyla da arandıysa yazılır.
 */
export function gecisKarari(g: GecisDurumu, u: Uygulama, bag: OzetBagi): GecisKarari {
  if (g.durum === 'yukleniyor') {
    return { satirlar: ['…'], ton: null, soluk: true, ipucu: 'Yükleniyor' };
  }
  if (g.durum === 'hata') {
    return {
      satirlar: ['okunamadı'],
      ton: 'uyari',
      soluk: false,
      ipucu: `Geçiş takvimi okunamadı: ${g.sebep}`
    };
  }
  const x = gecisBul(u, bag.durum === 'satir' ? bag.satir : null, g.harita);
  if (!x && bag.durum === 'yukleniyor') {
    return { satirlar: ['…'], ton: null, soluk: true, ipucu: 'SPA özeti yükleniyor' };
  }
  if (!x && bag.durum !== 'satir') {
    return {
      satirlar: ['eşlenemedi'],
      ton: 'uyari',
      soluk: false,
      ipucu:
        (bag.durum === 'hata'
          ? `SPA özeti okunamadı (${bag.sebep}); `
          : 'Uygulama SPA özetinde yok; ') +
        'OpenShift adı bilinmiyor, Nginx dizin adıyla takvimde bulunamadı.'
    };
  }
  if (!x?.gecisler.length) {
    return {
      satirlar: ['takvimde yok'],
      ton: null,
      soluk: true,
      ipucu: 'Uygulama Intranet SPA geçiş takviminde yok.'
    };
  }
  const dcOf = (dc: string | null) => {
    if (dc) {
      return dc;
    }
    return g.planOkunamadi ? 'DC okunamadı' : null;
  };
  return {
    satirlar: x.gecisler.map((v) =>
      [v.set, gecisTarihi(v.tarih), dcOf(v.dc)].filter(Boolean).join(' · ')
    ),
    ton: null,
    soluk: false,
    ipucu:
      `Geçiş takvimi: ${x.namespace}/${x.uygulama}` +
      (g.planOkunamadi ? `\nSet planı okunamadı (DC bilinmiyor): ${g.planOkunamadi}` : '')
  };
}
