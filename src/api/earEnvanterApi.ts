// src/api/earEnvanterApi.ts — Server Hub › Uygulama Envanteri (EAR/WAR) istemcisi (2026-11-04).
//
// Uçlar server/server-hub/ear-envanter.cjs'te; Server Hub router'ı yalnız Admin'e açık. Tüm okumalar
// `okJson` ile: başarısız yanıt REDDEDİLİR, ekran "okunamadı"yı "kayıt yok"tan ayırır (LoadError).
// İndirmeler (CSV / ZIP / tree.txt / inventory.json) düz bağlantıdır: tarayıcı oturum çereziyle indirir.
import { okJson } from './http';

const BASE = '/api/server-hub/ear';

export type EarKip = 'OZET' | 'TAM';
export type EarKapsam = 'FILO' | 'SECILI' | 'ORTAM' | 'SORUNLU' | 'WEB' | 'FILO_WEB';

/** Otomatik tarama planı (P1 / P2). kapsam: FILO | SORUNLU | ORTAM:A,B */
export interface EarPlan {
  ad: 'P1' | 'P2';
  acik: boolean;
  kip: EarKip;
  kapsam: string;
  metin: string;
  /** Sonraki 3 çalışma (UTC ISO); plan kapalıysa boş. */
  sonraki: string[];
}
export type EarPlanAlani =
  'acik' | 'birim' | 'aralik' | 'gun' | 'sira' | 'saat' | 'kip' | 'kapsam' | 'baslangic';
export interface EarOrtamSayisi {
  ortam: string;
  sunucu: number;
}
export type EarKosuDurum = 'CALISIYOR' | 'TAMAMLANDI' | 'KISMI' | 'BASARISIZ' | 'IPTAL';

export interface EarKosu {
  /** Plan koşusunun anahtarı: P1-…, P2-… (eski haftalık: H-…). */
  zamanlayici_anahtari?: string | null;
  id: number;
  kip: EarKip;
  kaynak: 'ELLE' | 'ZAMANLAYICI' | 'AWX';
  kapsam: EarKapsam;
  durum: EarKosuDurum;
  beklenen: number;
  tam: number;
  kismi: number;
  kok_yok: number;
  basarisiz: number;
  parti_sayisi: number;
  baslatan: string;
  hata: string | null;
  created_at: string;
  finished_at: string | null;
  alinan?: number;
}

export interface EarParti {
  parti_no: number;
  host_sayisi: number;
  durum: 'BEKLIYOR' | 'CALISIYOR' | 'ALINIYOR' | 'BITTI' | 'HATA' | 'IPTAL';
  awx_server_id: number | null;
  awx_job_id: number | null;
  awx_durum: string | null;
  baslatma_denemesi: number;
  alim_denemesi: number;
  hata: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface EarAyarTanim {
  anahtar: string;
  ad: string;
  varsayilan: string;
}

export interface EarOzet {
  ok: boolean;
  ayarlar: {
    deger: Record<string, string>;
    kayitlar: Record<string, { updatedBy: string | null; updatedAt: string | null }>;
    okunamadi: boolean;
    hata: string;
    tanimlar: EarAyarTanim[];
  };
  zamanlayici: { acik: boolean; metin: string; sonraki: string | null };
  planlar: EarPlan[];
  /** okunamadi doluysa kayit veritabanindan okunamadi: tanimli false "tanimsiz" DEGIL, bilinmiyor. */
  template: { anahtar: string; tanimli: boolean; okunamadi?: string };
  dizin: string;
  aktif: (EarKosu & { partiler: EarParti[] }) | null;
  son: EarKosu | null;
  sayilar: { host: number; uygulama: number; eksikUygulama: number; war: number } | null;
}

/** Diskteki EAR -> domain.xml deployment -> server-group -> host.xml JVM (tarayıcı sürüm 2). */
export interface EarXmlEslesme {
  durum: 'VAR' | 'JVM_YOK' | 'OLCULEMEDI';
  /** JVM_YOK: TANIM_YOK | GRUPTA_YOK | SUNUCU_YOK; OLCULEMEDI: okunamayan dosya ve nedeni. */
  neden: string | null;
  deploymentlar: {
    kurulum: string;
    ad: string;
    tur: 'ACIK' | 'ARSIV' | 'YONETILEN';
    yol: string;
    yontem: 'YOL' | 'AD';
    gruplar: { ad: string; acik: boolean }[];
  }[];
  jvmler: {
    ad: string;
    grup: string;
    auto_start: boolean;
    deployment_acik: boolean;
    kurulum: string;
  }[];
  /** Tarayıcı sürüm 4 (JVM_YOK EAR'lar): dizin kullanımı; null / yok = ölçülmedi (eski tarayıcı). */
  kullanim?: EarKullanim | null;
}

/** JBoss'a bağlı olmayan EAR dizininin kullanım kanıtı (süreç ve son yazma). */
export interface EarKullanim {
  durum: 'VAR' | 'YOK' | 'KISMI' | 'OLCULEMEDI';
  surecler: {
    pid: number;
    comm: string;
    kullanici: string;
    /** '?' = tarayıcı tanınmayan bir yol bildirdi (alım uydurmaz). */
    nasil: 'cwd' | 'fd' | 'maps' | 'exe' | 'root' | 'cmdline' | '?';
  }[];
  /** Ağaçta en yeni dosyanın mtime'ı (epoch saniye); null = bulunamadı / ölçülemedi. */
  son_yazma: number | null;
  /** İzin yüzünden yalnız komut satırından denetlenen süreç sayısı (eski kayıtta yok). */
  okunamayan?: number;
  /** Uygulama hesabinin (uid >= UID_MIN) okunamayan sureci (2026-11-23); null = eski tarayici. >0 ise silme engeli. */
  okunamayan_diger?: number | null;
  /** /proc hidepid değeri; doluysa diğer kullanıcıların süreçleri görünmez. */
  hidepid?: string | null;
  not: string | null;
}

export interface EarUygulama {
  kosu_id: number;
  host: string;
  ortam: string | null;
  uyg_no: number;
  kip: EarKip;
  kok: string;
  jboss: '7' | '8' | '?';
  ad: string;
  bicim: string;
  durum: string;
  bag_hedefi: string | null;
  war_sayisi: number | null;
  giris: number | null;
  jsp: number | null;
  tld: number | null;
  jar: number | null;
  class_sayisi: number | null;
  application_xml: boolean | null;
  ear_kutuphane_sayisi: number | null;
  spring_boot: string | null;
  spring_framework: string | null;
  log4j: string | null;
  servlet: string | null;
  yapi_izi: string | null;
  kutuphane_izi: string | null;
  uyari_sayisi: number | null;
  /** JSON dizi (ilk 20 uyarı). */
  uyarilar?: string | null;
  /** JSON EarXmlEslesme (tarayıcı sürüm 2); null = ölçülmedi (eski tarayıcı). */
  xml_eslesme?: string | null;
  taranma_utc: string | null;
  // Sunucunun eklediği alanlar (WAR'lardan ve eşlenik analizinden).
  war_adlari?: string;
  spring_security?: string | null;
  logback?: string | null;
  jackson?: string | null;
  thymeleaf?: string | null;
  struts?: string | null;
  eslenik_ortam_ici?: EarKarar | null;
  eslenik_ortamlar_arasi?: EarKarar | null;
  eslenik_nesil?: EarKarar | null;
}

/** WAR listesi satırı (/ear/warlar). */
export interface EarWarSatiri {
  kosu_id: number;
  host: string;
  ortam: string | null;
  jboss: string;
  kok: string;
  uygulama: string;
  uyg_no: number;
  war_no: number;
  yol: string | null;
  ad: string | null;
  bicim: string | null;
  durum: string | null;
  jsp: number | null;
  tld: number | null;
  tld_dizini: boolean | null;
  jar: number | null;
  class_sayisi: number | null;
  web_xml: boolean | null;
  web_varyantlari: string | null;
  jboss_web_xml: boolean | null;
  jboss_deployment_structure: boolean | null;
  spring_boot: string | null;
  spring_framework: string | null;
  spring_security: string | null;
  log4j: string | null;
  logback: string | null;
  jackson: string | null;
  thymeleaf: string | null;
  struts: string | null;
  servlet: string | null;
  kutuphane_sayisi: number | null;
}

/** Ortamlar arası eşlenik grubu. */
export interface EarOrtamlarArasi {
  uygulama: string;
  jboss: string;
  karar: EarKarar;
  kutuphane: EarKutuphaneSonucu;
  yapi: EarYapiSonucu;
  ortam_sayisi: number;
  host_sayisi: number;
  kopya_sayisi: number;
  ortamlar: { ortam: string; hostlar: string[]; harfler: string[]; eksik: number }[];
  farkli_ortamlar: string[];
  eksik: string[];
  kipler: EarKip[];
  tarih_farki_gun: number;
  tarih_bilinmeyen: number;
  degiskenler: EarDegisken[];
}

/** Yapı farkı (iki TAM kopyanın dosya farkı). */
export interface EarYapiFarki {
  ok: boolean;
  hesaplanamadi?: string;
  ayni?: boolean;
  yalnizA?: string[];
  yalnizB?: string[];
  tipFarkli?: { yol: string; a: string; b: string }[];
  boyutFarkli?: { yol: string; a: number | string; b: number | string }[];
}

export interface EarKutuphane {
  ad: string;
  surum: string;
  boyut: number | null;
}

export interface EarWar {
  war_no: number;
  yol: string | null;
  ad: string | null;
  bicim: string | null;
  durum: string | null;
  jsp: number | null;
  tld: number | null;
  jar: number | null;
  class_sayisi: number | null;
  tld_dizini: boolean | null;
  web_xml: boolean | null;
  web_varyantlari: string | null;
  jboss_web_xml: boolean | null;
  jboss_deployment_structure: boolean | null;
  kutuphane_sayisi: number | null;
  spring_boot: string | null;
  spring_framework: string | null;
  spring_security: string | null;
  log4j: string | null;
  logback: string | null;
  jackson: string | null;
  thymeleaf: string | null;
  struts: string | null;
  servlet: string | null;
  kutuphaneler: EarKutuphane[];
}

export interface EarKopya {
  host: string;
  ortam: string | null;
  kok: string;
  jboss: string;
  durum: string;
  kip: EarKip;
  yapi_izi: string | null;
  kutuphane_izi: string | null;
  kosu_id: number;
  uyg_no: number;
  taranma_utc: string | null;
}

export interface EarUygulamaDetay {
  ok: boolean;
  uygulama: EarUygulama & { uyarilar: string | null; host_durum: string };
  warlar: EarWar[];
  earKutuphaneleri: EarKutuphane[];
  kopyalar: EarKopya[];
}

/** Tarayıcının ağaç satırı: [yol, tip, mod, uid, gid, boyut, mtime, inode, bağ hedefi]. */
export type EarAgacSatiri = [
  string,
  string,
  string,
  number | string,
  number | string,
  number,
  number,
  number | string,
  string
];

export interface EarAgac {
  ok: boolean;
  host: string;
  kosu: number;
  taranmaUtc: string | null;
  uygulama: Record<string, unknown>;
  satirlar: EarAgacSatiri[];
}

export type EarKarar =
  'AYNI' | 'FARKLI_KUTUPHANE' | 'AYNI_SURUM_FARKLI_DOSYA' | 'FARKLI_YAPI' | 'EKSIK_TARAMA' | 'TEK';
/** Kütüphane ve yapı ayrı sonuçlardır; karar ikisinin en kötüsüdür. */
export type EarKutuphaneSonucu =
  'AYNI' | 'FARKLI' | 'AYNI_SURUM_FARKLI_DOSYA' | 'KARSILASTIRILAMADI';
export type EarYapiSonucu = 'AYNI' | 'FARKLI' | 'KARSILASTIRILAMADI';
export type EarEslenikTuru = 'ORTAM_ICI' | 'ORTAMLAR_ARASI' | 'NESIL' | 'ORTAM_YOK';
export interface EarDegisken {
  harf: string;
  hostlar: string[];
  kopya_sayisi: number;
}
export interface EarEslenik {
  uygulama: string;
  ortam: string;
  jboss: string;
  karar: EarKarar;
  kutuphane: EarKutuphaneSonucu | null;
  yapi: EarYapiSonucu | null;
  host_sayisi: number;
  kopya_sayisi: number;
  hostlar: string[];
  eksik: string[];
  kipler: EarKip[];
  tarih_farki_gun: number;
  tarih_bilinmeyen: number;
  degiskenler: EarDegisken[];
  /** Eski alan: değişken harfi -> sunucular. */
  gruplar: { iz: string; hostlar: string[] }[];
}
export interface EarIkiNesil {
  host: string;
  uygulama: string;
  ortam: string;
  karar: EarKarar;
  kutuphane: EarKutuphaneSonucu;
  yapi: EarYapiSonucu;
  ayni_kutuphane: boolean | null;
}
export interface EarOrtamYok {
  uygulama: string;
  jboss: string;
  host_sayisi: number;
  kopya_sayisi: number;
  hostlar: string[];
}
export type EarFarkKategorisi = 'WAR' | 'EKSIK' | 'SURUM' | 'BOYUT';
export interface EarFarkSatiri {
  kategori: EarFarkKategorisi;
  /** WAR yolu; '' = EAR'ın kendi lib/'i. */
  konum: string;
  kutuphane: string;
  /** Kopya anahtarı (host|kök|ad) -> [[sürüm, boyut], ...]; null = yok; WAR satırında [] = var. */
  degerler: Record<string, [string, number | null][] | null>;
}
export interface EarEslenikKopyasi {
  anahtar: string;
  host: string;
  ortam: string;
  kok: string;
  jboss: string;
  durum: string;
  kip: EarKip;
  taranma_utc: string | null;
  kosu_id: number;
  uyg_no: number;
  degisken: string | null;
}
export interface EarEslenikFarki {
  ok: boolean;
  kopyalar: EarEslenikKopyasi[];
  farklar: EarFarkSatiri[];
  toplam: number;
  sayilar: Record<EarFarkKategorisi, number>;
}

export interface EarKutuphaneSatiri {
  ad: string;
  surum: string;
  host_sayisi: number;
  uygulama_sayisi: number;
  kopya: number;
}
export interface EarKullanan {
  host: string;
  ortam: string | null;
  kok: string;
  jboss: string;
  uygulama: string;
  kosu_id: number;
  uyg_no: number;
  durum: string;
}

export interface EarHost {
  host: string;
  kosu_id: number;
  parti_no: number;
  ortam: string | null;
  durum: string;
  playbook_durum: string | null;
  /** Okunur playbook sonucu ("sonuç geldi", "ulaşılamadı" …). */
  playbook_etiket: string;
  /** Hiç boş kalmayan neden metni (tam taramada "başarılı · N uygulama tam tarandı"). */
  neden: string;
  eksik_uygulama: number;
  veri_var: boolean;
  uygulama_sayisi: number;
  war_sayisi: number;
  giris: number | null;
  sure_sn: number | null;
  python: string | null;
  kullanici: string | null;
  hata: string | null;
  taranma_utc: string | null;
  alindi_at: string | null;
  veri_kosu_id: number | null;
}

export interface EarUygulamaSuzgec {
  q?: string;
  ortam?: string;
  jboss?: string;
  durum?: string;
  servlet?: string;
  kosu?: number;
  limit?: number;
  offset?: number;
  /** Sütun süzgeçleri (JSON dizi). */
  f?: string;
  /** Sıralama "kolon:asc|desc". */
  s?: string;
}
/** Tablo isteği: sayfa + sütun süzgeci + sıralama + genel arama. */
export interface EarTabloIstegi {
  f?: string;
  s?: string;
  q?: string;
  limit?: number;
  offset?: number;
  kosu?: number;
}
export interface EarEslenikIstegi {
  tur: EarEslenikTuru;
  q?: string;
  ortam?: string;
  karar?: string;
  kutuphane?: string;
  yapi?: string;
  jboss?: string;
  tarihFarki?: number;
  tarihFarkiMax?: number;
  limit?: number;
  offset?: number;
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});
const put = (body: unknown): RequestInit => ({
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

/** Boş olmayan alanlardan sorgu dizgisi. */
export function sorguDizgisi(
  p: Record<string, string | number | boolean | undefined | null>
): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) {
      s.set(k, String(v));
    }
  }
  const t = s.toString();
  return t ? `?${t}` : '';
}

const al = <T>(url: string, init?: RequestInit) => fetch(url, init).then((r) => okJson<T>(r));
const yol = (s: string | number) => encodeURIComponent(String(s));

export const earApi = {
  ozet: () => al<EarOzet>(`${BASE}/ozet`),
  kosular: (limit = 30) =>
    al<{ ok: boolean; kosular: EarKosu[] }>(`${BASE}/kosular${sorguDizgisi({ limit })}`),
  kosu: (id: number) =>
    al<{
      ok: boolean;
      kosu: EarKosu & { parametreler: Record<string, unknown> };
      partiler: EarParti[];
      hostlar: EarHost[];
    }>(`${BASE}/kosu/${yol(id)}`),
  tara: (p: { kip: EarKip; kapsam: EarKapsam; hostlar?: string; ortamlar?: string[] }) =>
    al<{ ok: boolean; id: number; beklenen: number; partiSayisi: number; ilkParti: unknown }>(
      `${BASE}/kosu`,
      post(p)
    ),
  iptal: (id: number) =>
    al<{ ok: boolean; durum: string }>(`${BASE}/kosu/${yol(id)}/iptal`, post({})),
  uygulamalar: (s: EarUygulamaSuzgec) =>
    al<{ ok: boolean; satirlar: EarUygulama[]; toplam: number }>(
      `${BASE}/uygulamalar${sorguDizgisi({ ...s })}`
    ),
  uygulama: (kosu: number, host: string, uyg: number) =>
    al<EarUygulamaDetay>(`${BASE}/uygulama/${yol(kosu)}/${yol(host)}/${yol(uyg)}`),
  agac: (kosu: number, host: string, uyg: number) =>
    al<EarAgac>(`${BASE}/agac/${yol(kosu)}/${yol(host)}/${yol(uyg)}`),
  eslenikler: (ortam = '', tumu = false) =>
    al<{ ok: boolean; gruplar: EarEslenik[]; ikiNesil: EarIkiNesil[]; ortamYok: EarOrtamYok[] }>(
      `${BASE}/eslenikler${sorguDizgisi({ ortam, tumu: tumu ? 1 : '' })}`
    ),
  eslenik: (
    ad: string,
    ortam: string,
    jboss: string,
    ek: { tur?: EarEslenikTuru; host?: string; limit?: number; offset?: number } = {}
  ) => al<EarEslenikFarki>(`${BASE}/eslenik${sorguDizgisi({ ad, ortam, jboss, ...ek })}`),
  kutuphaneler: (p: EarTabloIstegi = {}) =>
    al<{ ok: boolean; kutuphaneler: EarKutuphaneSatiri[]; toplam: number }>(
      `${BASE}/kutuphaneler${sorguDizgisi({ ...p })}`
    ),
  kutuphane: (ad: string, surum: string, sayfa: { limit?: number; offset?: number } = {}) =>
    al<{ ok: boolean; kullananlar: EarKullanan[]; toplam: number }>(
      `${BASE}/kutuphane${sorguDizgisi({ ad, surum, ...sayfa })}`
    ),
  warlar: (p: EarTabloIstegi) =>
    al<{ ok: boolean; satirlar: EarWarSatiri[]; toplam: number }>(
      `${BASE}/warlar${sorguDizgisi({ ...p })}`
    ),
  /** Açılır liste: ilk 200 değer + sayı; öteki süzgeçlere göre daralır. */
  degerler: (
    gorunum: 'uygulamalar' | 'warlar' | 'kutuphaneler',
    kolon: string,
    p: { ara?: string; f?: string; q?: string }
  ) =>
    al<{ ok: boolean; degerler: { deger: string | null; sayi: number }[]; farkli: number }>(
      `${BASE}/degerler/${yol(gorunum)}/${yol(kolon)}${sorguDizgisi({ ...p })}`
    ),
  eslenikListesi: <T = EarEslenik>(p: EarEslenikIstegi) =>
    al<{ ok: boolean; satirlar: T[]; toplam: number; sayilar: Record<string, number> }>(
      `${BASE}/eslenikler${sorguDizgisi({ ...p })}`
    ),
  /** a, b: "koşu:sunucu:uygulama". */
  yapiFarki: (a: string, b: string) =>
    al<EarYapiFarki>(`${BASE}/yapi-farki${sorguDizgisi({ a, b })}`),
  hostlar: () => al<{ ok: boolean; hostlar: EarHost[] }>(`${BASE}/hostlar`),
  ayarYaz: (anahtar: string, deger: string) =>
    al<{ ok: boolean; anahtar: string; eski: string; yeni: string }>(
      `${BASE}/ayar/${yol(anahtar)}`,
      put({ deger })
    ),
  /** Bir planın alanları tek seferde (biri geçersizse hiçbiri yazılmaz). */
  planYaz: (plan: 'p1' | 'p2', alanlar: Partial<Record<EarPlanAlani, string>>) =>
    al<{
      ok: boolean;
      plan: string;
      degisen: { anahtar: string; eski: string; yeni: string }[];
      planlar: EarPlan[];
    }>(`${BASE}/plan/${yol(plan)}`, put(alanlar)),
  ortamlar: () => al<{ ok: boolean; ortamlar: EarOrtamSayisi[] }>(`${BASE}/ortamlar`),
  /** Başlatmadan önce kaç sunucu / parti (koşu açmaz). */
  kapsamOnizleme: (kapsam: Exclude<EarKapsam, 'SECILI'>, ortamlar: string[], kip: EarKip) =>
    al<{ ok: boolean; kapsam: string; sunucu: number; parti: number; ornek: string[] }>(
      `${BASE}/kapsam-onizleme${sorguDizgisi({ kapsam, ortamlar: ortamlar.join(','), kip })}`
    )
};

export type EarGorunum = 'uygulamalar' | 'warlar' | 'kutuphaneler' | 'sunucular' | 'eslenikler';

/** İndirme bağlantıları (GET; tarayıcı indirir). */
export const earIndir = {
  csv: (g: EarGorunum, p: Record<string, string | number | undefined> | number = {}) =>
    `${BASE}/disa-aktar/${g}.csv${sorguDizgisi(typeof p === 'number' ? { kosu: p } : p)}`,
  zip: (kosu?: number, host?: string) => `${BASE}/disa-aktar-zip${sorguDizgisi({ kosu, host })}`,
  agacTxt: (kosu: number, host: string, uyg: number) =>
    `${BASE}/agac/${yol(kosu)}/${yol(host)}/${yol(uyg)}?bicim=txt`,
  inventory: (kosu: number, host: string, uyg: number) =>
    `${BASE}/agac/${yol(kosu)}/${yol(host)}/${yol(uyg)}?bicim=inventory`
};
