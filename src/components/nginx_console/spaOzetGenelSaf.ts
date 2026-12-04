// src/components/nginx_console/spaOzetGenelSaf.ts — SPA Uygulamaları › Özet ekranının saf yardımcıları
// (SpaOzetGenel, 2026-12-02).
//
// Ürün kuralı: ölçülmeyen / okunamayan / kapsam dışı hiçbir hücre "0", "yok" ya da "eşit" yazmaz.
// "Ölçülemedi" (ölçülmeliydi, ölçülemedi) ile "kapsam dışı" (tasarım gereği ölçülmüyor, ör. EDU cluster'ı SPA
// keşfinde yok) ayrı metindir. Veri: GET /spa-discovery/envanter/ozet `dagilim` alanı (spa-envanter-ozet.cjs
// ortamDagilimi).
import type {
  SpaHarf,
  SpaMatrisHucre,
  SpaMatrisOrtam,
  SpaMatrisSunucu,
  SpaOzetDagilimOrtam,
  SpaOzetDagilimSayac,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';

/** Özet tablosunun satır adları (kullanıcı: Production, QA, Test, Development, Education). */
export const GENEL_ORTAM_ADI: Record<SpaOzetDagilimOrtam['ortam'], string> = {
  prod: 'Production',
  qa: 'QA',
  test: 'Test',
  dev: 'Development',
  edu: 'Education'
};

/** Kapsam dışı sebep kodu -> kısa açıklama (sunucu: npNginxKurulumu / npKurulumu). */
const KAPSAM_DISI_SEBEP: Record<string, string> = {
  'ortamda-intranet-nginx-yok': 'Bu ortamda intranet Nginx sunucusu tanımlı değil',
  'ortamda-internet-nginx-yok': 'Bu ortamda internet Nginx ya da RP sunucusu tanımlı değil',
  'ortam-listede-yok': 'Bu ortamın Nginx sunucuları kurum ayarında yok',
  'ortam-yok': 'Namespace ortam eki taşımıyor',
  'kesif-kapsami-disi': 'SPA keşfi bu ortamın cluster’ını taramıyor'
};
export const kapsamDisiAciklama = (kod: string): string => KAPSAM_DISI_SEBEP[kod] || kod;

/**
 * Bir ortam satırının genel durumu.
 *   sayi        sayılar gösterilir (kismi: alt sınır, not ile)
 *   kapsam-disi SPA keşfi bu ortamı taramıyor (sayı yok, 0 DEĞİL)
 *   olculemedi  ortamın hiçbir cluster'ı taranamadı ya da kapsam bilinmiyor ve satır yok (sayı yok, 0 DEĞİL)
 */
export type SatirDurumu =
  | { tip: 'sayi'; not: string | null }
  | { tip: 'kapsam-disi'; aciklama: string }
  | { tip: 'olculemedi'; aciklama: string };

export function satirDurumu(o: SpaOzetDagilimOrtam): SatirDurumu {
  if (o.spa == null || o.internet == null || o.intranet == null) {
    if (o.kapsam === 'kapsam-disi') {
      return {
        tip: 'kapsam-disi',
        aciklama: kapsamDisiAciklama(o.kapsamSebep || 'kesif-kapsami-disi')
      };
    }
    return { tip: 'olculemedi', aciklama: 'SPA keşfi bu ortam için sayı vermedi' };
  }
  // Satır sayısı ortamın cluster'ından değil namespace ekinden gelir (DEV namespace'leri test / qa cluster'ında):
  // ortamın kendi cluster'ı taranmasa da başka cluster'dan bulunan SPA sayılır, ama "tam" gibi yazılmaz.
  if (o.kapsam === 'kismi' && o.tarananCluster === 0 && o.spa === 0) {
    return { tip: 'olculemedi', aciklama: 'Ortamın cluster’ları taranamadı' };
  }
  if (o.kapsam === 'olculemedi' && o.spa === 0) {
    return { tip: 'olculemedi', aciklama: 'Ortamın keşif kapsamı bilinmiyor' };
  }
  if (o.kapsam === 'kismi') {
    return {
      tip: 'sayi',
      not: `kısmi: ${fmtNumber(o.tarananCluster ?? 0)}/${fmtNumber(o.beklenenCluster ?? 0)} cluster, sayılar en az`
    };
  }
  if (o.kapsam === 'olculemedi') {
    return { tip: 'sayi', not: 'keşif kapsamı bilinmiyor, sayılar en az' };
  }
  if (o.kapsam === 'kapsam-disi') {
    return {
      tip: 'sayi',
      not: 'SPA keşfi bu ortamın cluster’ını taramıyor; yalnız başka cluster’da bulunanlar'
    };
  }
  return { tip: 'sayi', not: null };
}

export interface HucreNotu {
  metin: string;
  ton: 'uyari' | 'soluk';
  title?: string;
  /** Tıklanınca açılan liste (I20): o ortam + sınıfın bu durumdaki uygulamaları. */
  tur: 'nginx-yok' | 'nginx-olculemedi' | 'nginx-kapsam-disi';
}

/**
 * "Nginx'te" hücresi: ana değer Nginx'te bulunan SPA sayısı. Ölçülen hiç yoksa (hepsi ölçülemedi / kapsam
 * dışı) ana değer sayı DEĞİL, metindir ("0" yazılmaz). Eksik (Nginx'te değil) uyarı notu; ölçülemedi ve kapsam
 * dışı soluk not. SPA'sı olmayan sınıfta "—".
 */
export function nginxHucresi(c: SpaOzetDagilimSayac): {
  ana: string;
  anaSayi: boolean;
  notlar: HucreNotu[];
} {
  if (c.toplam === 0) {
    return { ana: '—', anaSayi: false, notlar: [] };
  }
  const kapsamTitle = Object.keys(c.kapsamDisiSebep || {})
    .map(kapsamDisiAciklama)
    .join('; ');
  const notlar: HucreNotu[] = [];
  const olculen = c.nginxte + c.nginxteDegil;
  if (c.nginxteDegil > 0) {
    notlar.push({
      metin: `${fmtNumber(c.nginxteDegil)} Nginx’te değil`,
      ton: 'uyari',
      tur: 'nginx-yok'
    });
  }
  let ana = fmtNumber(c.nginxte);
  let anaSayi = true;
  if (olculen === 0) {
    anaSayi = false;
    ana = c.olculemedi > 0 ? 'ölçülemedi' : 'kapsam dışı';
  }
  if (c.olculemedi > 0 && (anaSayi || c.kapsamDisi > 0)) {
    notlar.push({
      metin: `${fmtNumber(c.olculemedi)} ölçülemedi`,
      ton: 'soluk',
      tur: 'nginx-olculemedi'
    });
  }
  if (c.kapsamDisi > 0 && (anaSayi || c.olculemedi > 0)) {
    notlar.push({
      metin: `${fmtNumber(c.kapsamDisi)} kapsam dışı`,
      ton: 'soluk',
      title: kapsamTitle,
      tur: 'nginx-kapsam-disi'
    });
  }
  return { ana, anaSayi, notlar };
}

/** Ana metin "kapsam dışı" ise sebebi (ipucu). */
export function nginxHucresiTitle(c: SpaOzetDagilimSayac): string | undefined {
  const parca: string[] = [];
  if (c.duzPaket > 0) {
    parca.push(`${fmtNumber(c.duzPaket)} yalnız düz paketle`);
  }
  const sebepler = Object.keys(c.kapsamDisiSebep || {}).map(kapsamDisiAciklama);
  if (c.kapsamDisi > 0 && sebepler.length) {
    parca.push(`Kapsam dışı: ${sebepler.join('; ')}`);
  }
  return parca.length ? parca.join(' · ') : undefined;
}

// ── Oran ve renk (P2 / I6 / I12, 2026-12-04; eski NginxSpaSummary toneOf) ──────────────────────────

/** a / b yüzdesi (tek ondalık); payda 0 ya da ölçülemediyse null ("%0" yazılmaz). */
export function oran(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) || b <= 0) {
    return null;
  }
  return Math.round((a / b) * 1000) / 10;
}

/** Türkçe yüzde ("%87,5"); ölçülemediyse "—". */
export const oranMetni = (p: number | null): string => (p == null ? '—' : `%${fmtNumber(p)}`);

export type OranTonu = 'iyi' | 'uyari' | 'kritik' | 'olculemedi';
/** Eski toneOf: >= %90 iyi, >= %60 uyarı, altı kritik; ölçülemediyse ayrı (gri tarama). */
export function oranTonu(p: number | null): OranTonu {
  if (p == null) {
    return 'olculemedi';
  }
  if (p >= 90) {
    return 'iyi';
  }
  if (p >= 60) {
    return 'uyari';
  }
  return 'kritik';
}
/** Ton -> bar dolgusu (tema token'ı). */
export const TON_RENGI: Record<OranTonu, string> = {
  iyi: 'var(--status-success)',
  uyari: 'var(--status-warning)',
  kritik: 'var(--status-danger)',
  olculemedi: 'var(--text-muted)'
};
/** Ton -> metin rengi (sarı dolgu metinde okunmaz: uyarı metni --status-warning-text). */
export const TON_METIN: Record<OranTonu, string> = {
  iyi: 'var(--status-success)',
  uyari: 'var(--status-warning-text)',
  kritik: 'var(--status-danger-text)',
  olculemedi: 'var(--text-muted)'
};

/**
 * Nginx'te oranı: payda ÖLÇÜLEN SPA (Nginx'te + Nginx'te değil). Ölçülemeyen ve kapsam dışı paydaya girmez
 * (ölçülemedi != yok); hiç ölçülen yoksa null (tarama, "%0" DEĞİL).
 */
export const nginxOrani = (c: SpaOzetDagilimSayac): number | null =>
  oran(c.nginxte, c.nginxte + c.nginxteDegil);

/** I12: ortamın SPA payı = SPA / SPA keşfinin gördüğü uygulama (eski yanıtta uygulama yok: null). */
export const spaPayi = (o: SpaOzetDagilimOrtam): number | null => oran(o.spa, o.uygulama);

// ── Tıklanır liste (I20; eski MissingAppsModal) ──────────────────────────────────────────────────

/** Listenin türü: Nginx kurulum durumu, yarım kurulum, RP kararı, RP servisi, route'suz. */
export type ListeTuru =
  | 'nginx-yok'
  | 'nginx-olculemedi'
  | 'nginx-kapsam-disi'
  | 'nginx-kismi'
  | 'rp-tanimli'
  | 'rp-tanimsiz'
  | 'rp-olculemedi'
  | 'routesuz';

export interface ListeSecimi {
  ortam: SpaOzetDagilimOrtam['ortam'];
  sinif: 'internet' | 'intranet' | null;
  tur: ListeTuru;
  /** rp-tanimli: yalnız bu servis (GLOMO …). */
  servis?: string;
}

/** Satırın RP kararı -> sayaç alanı (sunucu spa-envanter-ozet.cjs RP_ALANI ile aynı; gerisi ölçülemedi). */
export function rpAlani(r: SpaOzetSatir): 'tanimli' | 'tanimsiz' | 'kapsamDisi' | 'olculemedi' {
  const d = r.rpServis?.durum;
  if (d === 'tanimli') {
    return 'tanimli';
  }
  if (d === 'tanimsiz') {
    return 'tanimsiz';
  }
  if (d === 'kapsam-disi') {
    return 'kapsamDisi';
  }
  return 'olculemedi';
}

/** Yarım kurulum (sunucu kurulumKismiMi ile aynı kural; PROD dışı ölçülemeyen sunucu eksik sayılmaz). */
export function kismiMi(r: SpaOzetSatir): boolean {
  if (r.ortam === 'prod') {
    return r.deploy?.durum === 'kismi' || r.deploy?.durum === 'kismi-kurulum';
  }
  const sinif = r.agSinifi?.deger;
  const t = sinif === 'internet' || sinif === 'intranet' ? r.npKurulum?.[sinif] : null;
  return !!t && t.var > 0 && t.taranan > t.var;
}

const LISTE_KURALI: Record<ListeTuru, (r: SpaOzetSatir, servis?: string) => boolean> = {
  'nginx-yok': (r) => r.nginxKurulum?.durum === 'yok',
  'nginx-olculemedi': (r) => r.nginxKurulum?.durum === 'olculemedi',
  'nginx-kapsam-disi': (r) => r.nginxKurulum?.durum === 'kapsam-disi',
  'nginx-kismi': (r) => r.nginxKurulum?.durum === 'var' && kismiMi(r),
  'rp-tanimli': (r, servis) =>
    rpAlani(r) === 'tanimli' && (!servis || (r.rpServis?.servisler || []).includes(servis)),
  'rp-tanimsiz': (r) => rpAlani(r) === 'tanimsiz',
  'rp-olculemedi': (r) => rpAlani(r) === 'olculemedi',
  routesuz: (r) => r.routeDurumu === 'yok'
};

/** SPA satırı mı (sunucu spaMi ile aynı: Nginx kanıtı güçlü ya da zayıf); dağılım yalnız bunları sayar. */
export const spaSatiriMi = (r: SpaOzetSatir): boolean =>
  r.nginxKaniti === 'guclu' || r.nginxKaniti === 'zayif';

/**
 * Özet satırlarından seçimin uygulamaları (ortam + sınıf + tür); sayılar dağılımla aynı kuraldan. Özet yanıtı SPA
 * olmayan satırları da taşır (I12 paydası): liste yalnız SPA satırlarından (dağılım sayacıyla aynı küme).
 */
export function listeSuz(satirlar: SpaOzetSatir[], s: ListeSecimi): SpaOzetSatir[] {
  const kural = LISTE_KURALI[s.tur];
  return satirlar.filter(
    (r) =>
      spaSatiriMi(r) &&
      r.ortam === s.ortam &&
      (s.sinif == null || r.agSinifi?.deger === s.sinif) &&
      kural(r, s.servis)
  );
}

const TUR_ADI: Record<ListeTuru, string> = {
  'nginx-yok': 'Nginx’te değil',
  'nginx-olculemedi': 'Nginx’te olup olmadığı ölçülemedi',
  'nginx-kapsam-disi': 'Nginx sunucusu kapsam dışı',
  'nginx-kismi': 'Nginx’e yarım kurulu',
  'rp-tanimli': 'reverse proxy servisinde tanımlı',
  'rp-tanimsiz': 'reverse proxy servisinde tanımlı değil',
  'rp-olculemedi': 'reverse proxy tanımı ölçülemedi',
  routesuz: 'route’u olmayan'
};
export const SINIF_ADI = { internet: 'Internet', intranet: 'Intranet' } as const;

/** Pencere başlığı: "Production · Internet SPA · Nginx’te değil" (+ servis). */
export function listeBasligi(s: ListeSecimi): string {
  return [
    GENEL_ORTAM_ADI[s.ortam],
    s.sinif ? `${SINIF_ADI[s.sinif]} SPA` : 'SPA',
    s.servis ? `${s.servis} servisinde tanımlı` : TUR_ADI[s.tur]
  ].join(' · ');
}

const RP_DURUM_METNI = {
  tanimli: 'reverse proxy servisinde tanımlı',
  tanimsiz: 'reverse proxy servisinde tanımlı değil',
  kapsamDisi: 'kapsam dışı',
  olculemedi: 'ölçülemedi'
} as const;

/** Satırın reverse proxy durumu (RP listelerinin "Durum" sütunu): karar + tanımlı olduğu servisler. */
export function rpDurumMetni(r: SpaOzetSatir): string {
  const a = rpAlani(r);
  const servisler = r.rpServis?.servisler || [];
  return a === 'tanimli' && servisler.length
    ? `${RP_DURUM_METNI[a]} (${servisler.join(', ')})`
    : RP_DURUM_METNI[a];
}

/**
 * Satırın durum metni (pencere "Durum" sütunu). Liste RP kararından açıldıysa (rp-*) RP durumu; route'suz listesi
 * "route yok" + Nginx durumu; gerisi Nginx kurulumu + sebep.
 */
export function satirDurumMetni(r: SpaOzetSatir, tur?: ListeTuru): string {
  if (tur === 'rp-tanimli' || tur === 'rp-tanimsiz' || tur === 'rp-olculemedi') {
    return rpDurumMetni(r);
  }
  const nginx = nginxDurumMetni(r);
  return tur === 'routesuz' ? `route yok · ${nginx}` : nginx;
}

function nginxDurumMetni(r: SpaOzetSatir): string {
  const k = r.nginxKurulum;
  if (!k) {
    return 'bilinmiyor';
  }
  const ana = {
    var: 'Nginx’te',
    yok: 'Nginx’te değil',
    olculemedi: 'ölçülemedi',
    'kapsam-disi': 'kapsam dışı'
  }[k.durum];
  const sebep = k.sebep ? kapsamDisiAciklama(k.sebep) : '';
  return sebep && k.durum !== 'var' ? `${ana} (${sebep})` : ana;
}

/** Ekip grup adları (sıralı, tekil): pencerenin "Ekipleri kopyala" düğmesi. Okunamayan / bilinmeyen eklenmez. */
export function ekipAdlari(satirlar: SpaOzetSatir[]): string[] {
  return [...new Set(satirlar.flatMap((r) => r.ekip?.gruplar || []))].sort((a, b) =>
    a.localeCompare(b, 'tr')
  );
}

// ── Ortam matrisi H / A / C (I5, I25) ─────────────────────────────────────────────────────────────

export interface HarfGorunumu {
  harf: string;
  /** var: yeşil büyük; yok: kırmızı küçük; olculemedi: gri "?" yanında (yok DEĞİL). */
  durum: 'var' | 'yok' | 'olculemedi';
  title: string;
}
const HARF_YOLU = {
  H: '/hysdeploy/<ns>/<app>/',
  A: '/usr/nginx/applications/<ns>/<app>/',
  C: 'application-confs/<app>-<ns>.conf'
} as const;

/**
 * Tek harf: true büyük, false küçük, 'bos' küçük a (dizin var ama boş, I25), null ölçülemedi. olculmuyor: PROD H
 * (tasarım gereği ölçülmüyor; gri, "yok" değil, ipucu sebebini söyler).
 */
export function harfGorunumu(ad: 'H' | 'A' | 'C', v: SpaHarf, olculmuyor = false): HarfGorunumu {
  const yol = HARF_YOLU[ad];
  if (olculmuyor && v == null) {
    return {
      harf: ad,
      durum: 'olculemedi',
      title: `${yol}: PROD’da ölçülmüyor (Nginx Hub dökümünde yok)`
    };
  }
  if (v === true) {
    return { harf: ad, durum: 'var', title: `${yol}: var` };
  }
  if (v === 'bos') {
    return { harf: ad.toLowerCase(), durum: 'yok', title: `${yol}: dizin var ama BOŞ (dosya yok)` };
  }
  if (v === false) {
    return { harf: ad.toLowerCase(), durum: 'yok', title: `${yol}: YOK` };
  }
  return { harf: ad, durum: 'olculemedi', title: `${yol}: ölçülemedi (taranmadı / döküm yok)` };
}

/**
 * Kutu: H ve A var -> yeşil (hazır); ölçülen H ya da A eksik -> kırmızı; ölçülemeyen harf varsa ve eksik yoksa gri.
 * PROD (hOlculmuyor): H tasarım gereği ölçülmüyor (Nginx Hub dökümünde /hysdeploy yok; sunucu H'yi hep null
 * verir), "ölçülemedi" sayılmaz: kutu A'ya göre (A var -> hazır). Yoksa sağlam PROD sunucusu ile ölçülemeyen
 * sunucu aynı gri görünürdü.
 */
export function kutuTonu(
  s: Pick<SpaMatrisSunucu, 'h' | 'a' | 'c'>,
  hOlculmuyor = false
): 'hazir' | 'eksik' | 'olculemedi' {
  if (s.h === false || s.a === false || s.a === 'bos') {
    return 'eksik';
  }
  const hTamam = s.h === true || (hOlculmuyor && s.h == null);
  if (hTamam && s.a === true) {
    return 'hazir';
  }
  return 'olculemedi';
}

/** PROD sunucusu mu (matris PROD hücresi filo taşır, PROD dışı taraf): PROD'da H ölçülmüyor. */
export const prodSunucusuMu = (s: Pick<SpaMatrisSunucu, 'filo'>): boolean => !!s.filo;

/** Hücrenin durum etiketi (PROD: deploy hükmü; diğerleri Nginx kurulumu). */
export function hucreEtiketi(h: SpaMatrisHucre): {
  metin: string;
  ton: 'iyi' | 'uyari' | 'kritik' | 'soluk';
} {
  if (h.deploy) {
    const d: Record<string, { metin: string; ton: 'iyi' | 'uyari' | 'kritik' | 'soluk' }> = {
      tam: { metin: 'Nginx’te', ton: 'iyi' },
      kismi: { metin: 'yarım kurulu', ton: 'uyari' },
      'kismi-kurulum': { metin: 'yarım kurulu', ton: 'uyari' },
      'yanlis-internet-filosu': { metin: 'yanlış filo', ton: 'kritik' },
      yok: { metin: 'Nginx’te değil', ton: 'kritik' },
      'duz-paket': { metin: 'düz paket', ton: 'soluk' },
      olculemedi: { metin: 'ölçülemedi', ton: 'soluk' }
    };
    return d[h.deploy] || { metin: h.deploy, ton: 'soluk' };
  }
  if (h.durum === 'var') {
    return { metin: 'Nginx’te', ton: h.sorunlu ? 'uyari' : 'iyi' };
  }
  if (h.durum === 'yok') {
    return { metin: 'Nginx’te değil', ton: 'kritik' };
  }
  if (h.durum === 'kapsam-disi') {
    return { metin: 'kapsam dışı', ton: 'soluk' };
  }
  return { metin: 'ölçülemedi', ton: 'soluk' };
}

/** CSV hücresi: "Nginx’te · ORNGX01:HAC ORNGX02:hAc" (ölçülemeyen harf '?'). */
export function hucreCsv(h: SpaMatrisHucre | undefined): string {
  if (!h) {
    return '-';
  }
  const harf = (ad: 'H' | 'A' | 'C', v: SpaHarf) => {
    const g = harfGorunumu(ad, v);
    return g.durum === 'olculemedi' ? '?' : g.harf;
  };
  const sunucu = h.sunucular
    .map((s) => `${s.host}:${harf('H', s.h)}${harf('A', s.a)}${harf('C', s.c)}`)
    .join(' ');
  return [hucreEtiketi(h).metin, sunucu].filter(Boolean).join(' · ');
}

// ── Matris hücre ayrıntısı metinleri (sunucu kodu ekrana çıkmaz) ─────────────────────────────────

const KURULUM_METNI: Record<string, string> = {
  'servis-edilebilir': 'kurulu ve tanımlı',
  'kismi-kurulum': 'yarım kurulu',
  yok: 'yok',
  'duz-paket': 'yalnız düz paket',
  olculemedi: 'ölçülemedi'
};
/** PROD sunucu kurulumu (sunucu sunucuKurulumu durumu) -> ekran metni. */
export const kurulumMetni = (d: string | null | undefined): string =>
  d ? KURULUM_METNI[d] || d : '—';

const OCP_KARSILASTIRMA_METNI: Record<string, string> = {
  esit: 'OpenShift ile aynı',
  geride: 'Nginx geride',
  ileride: 'Nginx ileride',
  farkli: 'farklı',
  olculemedi: 'ölçülemedi'
};
/** Sunucu sürümü OpenShift etiketine göre (sunucu ocpHucresi); null: sürüm yok, karşılaştırılmadı. */
export const ocpKarsilastirmaMetni = (d: string | null | undefined): string =>
  d ? OCP_KARSILASTIRMA_METNI[d] || d : '—';

const CONF_METNI: Record<string, string> = {
  olculdu: 'var',
  yok: 'yok',
  olculemedi: 'ölçülemedi'
};
/** Uygulama conf'u dökümde (sunucu conf durumu) -> ekran metni. */
export const confMetni = (d: string | null | undefined): string => (d ? CONF_METNI[d] || d : '—');

/** Matris hücresindeki kısa sunucu etiketi (eski matris: kurum öneki ve NGX atılır; tam ad ipucunda). */
export const kisaHost = (h: string): string => h.replace(/^[A-Z]{2}NGX/i, '') || h;

/** Matris sütun adları (eski matris: DEV TEST QA EDU PROD). */
export const MATRIS_ORTAM_ADI: Record<SpaMatrisOrtam, string> = {
  dev: 'DEV',
  test: 'TEST',
  qa: 'QA',
  edu: 'EDU',
  prod: 'PROD'
};
