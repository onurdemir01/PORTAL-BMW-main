// src/components/nginx_console/NginxSpaDiscovery.tsx — Nginx Hub > "Gerçek SPA Keşfi".
//
// Kullanıcı (2026-10-01): "gerçekten SPA olan tüm uygulamaların çekilmesi, bu uygulamalara
// nazaran route envanterinin karşılaştırılması ve route'larının yazılması, aynı zamanda
// uygulama trafiğinin de yanlarına işlenmesi."
//
// SADELEŞTİRME (kullanıcı, aynı gün): "her uygulama için tek satır olsun; route adresleri ve
// cluster isimleri aynı satıra yazılsın; iş yükü kolonuna gerek yok; SPA, ad kalıbı ve istek
// kolonları önemli; 'kalıp kaçırdı' ne demek anlamadım." Satırlar sunucuda uygulama başına
// gruplanır (spa-discovery.cjs uygulamalar()); bu bileşen yalnız gösterir ve süzer.
//
// AYNI TABLODA ÜÇ SORU DAHA (kullanıcı, aynı gün): "uygulamanın istek alıp almadığı, intranet
// mi internet mi, internet ise BİZİM reverse proxy sunucularımızda tanımlı mı ve RP tanımı
// istek alıyor mu — hepsi tek yerde."
//
// KAYNAKLAR — hiçbiri ötekini düzeltmez, fark bilgidir:
//   keşif            → kabinde gerçekten nginx var mı (SPA) + route TLS tipi (Ağ)
//   route envanteri  → route'u envanterde kayıtlı mı (Route envanteri) + Ağ çapraz kontrolü
//   Dynatrace        → uygulama (pod) istek alıyor mu (Uygulama isteği)
//   nginx denetimi   → internet RP'de tanımlı mı (Reverse proxy) ve access log (RP isteği)
// ÖLÇÜLEMEDİ ile YOK/TANIMSIZ ASLA KARIŞMAZ: her hücre ayrı etiket taşır; satırda yalnız kod
// ve sayı var, tanım listesi satıra tıklayınca ayrı uçtan (/spa-discovery/rp) gelir.
//
// KULLANICI KARARLARI (2026-10-02): (1) yeni PROD dizin tanımlarının RP isteği host kipiyle
// (uygulama vhost'u, Host/SNI) ölçülür; (2) yalnız başka ortamın RP'sinde tanımlı uygulama
// KENDİ ortamında "tanımsız" (ya da ölçülemedi) görünür, "ortam dışı" yalnız uyarıdır;
// (3, K3) hem kendi hem başka ortamın RP'sinde tanımlıysa RP isteği kararı ve sayısı YALNIZ
// kendi ortamının tanımlarındandır — başka ortamın isteği (rpReq7Disi) yalnız bilgi olarak
// hücrede/ipucunda görünür, sayıya eklenmez, kararı değiştirmez.
//
// OKUNURLUK (kullanıcı, 2026-10-03): "kolonlar çok geniş görünüyor, okumakta çok
// zorlanıyorum". Ölçülen sebepler ve çözüm index.css `.ng-spa-tablo` başında. Düzen:
// Uygulama+namespace tek hücre (yapışkan ilk kolon), SPA+ad kalıbı tek hücre, "Reverse
// proxy" üst başlığı altında Ağ / Tanım / İstek, Adresler ve Cluster'lar ilk öğe + "+N"
// (tamamı ipucunda ve ayrıntı panelinde). Yoğunluk (Sıkı/Rahat) ve gizlenebilir kolonlar
// tarayıcıda hatırlanır. Süzgeçler ve CSV DEĞİŞMEDİ.
// DOĞRULAMA TURU (aynı gün): ikinci satırdaki rozetler kırpılmaz (yalnız düz metin kısalır);
// adresin alan adı ve uygulama adının "-app-v" eki görünür kalır (baş kısım kısalır); artan
// genişliği Adresler alır; yapışkan başlık klavye odağını örtmez (scroll-padding); ikincil
// metin --text-secondary (AA); "Reverse proxy" başlığı kendi <colgroup>'unda.
// SPA KOLONU KALKTI (kullanıcı, 2026-11-12: "SPA ad kalıbı kısmını direkt kaldıralım"): SPA
// olmayan / ölçülemeyen satır Uygulama hücresinde rozetle işaretlenir; SPA ve ad kalıbı
// süzgeçleri ve CSV kolonları yerinde. "Uygulama isteği" artık Kolonlar menüsünden gizlenebilir.
//
// SADELEŞTİRME (kullanıcı, 2026-12-02; ADIM C):
//   - Üstteki özet matrisi kalktı (içeriği "Özet" bölümünde); "Reverse proxy · internet SPA'ları" bloğu da onunla.
//   - Liste YALNIZ SPA uygulamaları gösterir; SPA olmayan route'lu uygulamalar listelenmez (sayısı sayfa üstündeki
//     veri tazeliği uyarılarında), SPA olup olmadığı ölçülemeyenler ayrı sayı + "göster" bağlantısıyla (sessizce düşmez).
//
// VERİ NOTLARI KALKTI (kullanıcı kararı P1, P7, 2026-12-04): "Tarama kapsamı ve veri notları" ve "Kolonlar ne
// anlatıyor?" katlanırları kalktı. Uyarıları (taranamayan cluster, eşleşme kanıtı oranı, SPA olmayan sayısı,
// platform namespace'leri, eksik tarama, reverse proxy kaynakları) sayfa üstündeki veri tazeliği satırının altında,
// yalnız sorun varsa (SpaVeriTazeligi); kolon açıklamaları sütun başlığının ipucunda.
//   - Ağ = Özet ile AYNI sınıf (agSinifi: networkDomain kazanır); süzgeç yalnız Tümü / Intranet / Internet /
//     Diğer (sınıfı ölçülemeyen Diğer'e düşer). Route TLS sınıfı (`ag`) ipucunda ve ayrıntıda ayrıntıdır.
//   - Glomo kapsam seçici kalktı; servis süzgeci veriden (normalize servis adları, sunucu servisAnahtari).
//
// YENİDEN YAPIM 3. AŞAMA (kullanıcı kararları P4, I34, I53, Q3, Q4, I13, I24; 2026-12-04):
//   - Sütunlar (I34 sırası): Namespace | Uygulama | Ortam | Ağ | İstek (7g) | Route (cluster kapsamı "4/4 Tam") | Nginx
//     (servis(ler) + eşitlik) | Nginx sürümü / OpenShift sürümü (açık "aynı / farklı") | Ekip | Sorun. Pod adı değil
//     uygulama adı. Adresler, cluster listesi, route envanteri, reverse proxy (tanım + istek), Dynatrace isteği,
//     non-PROD karşılığı ve hükümlerin neden cümleleri SATIR AÇILIMINDA.
//   - Nginx hücresi: birden çok servise / filoya tanımlı uygulamada (Glomo + Openbanking ...) TÜM servisler, her biri
//     kendi eşitliğiyle (servis envanteri, Nginx filoları ile aynı hesap); non-PROD satırda özet satırının Nginx
//     hükmü (dizin taraması + nonprod RP). Saf kararlar spaUygulamaPaketSaf.ts.
//   - Süzgeçler: arama, ortam, ağ (tümü / intranet / internet / diğer), servis, sorun (altı soru + sayı; adreste
//     `?sorun=`, eski Bulgular derin linkleri buraya düşer), atıl (route isteği 0 / istek ölçülemedi). Namespace,
//     ad kalıbı, Dynatrace, RP, RP isteği ve cluster süzgeçleri kalktı (I33 / I55: sade, sıkı, okunur).
//   - Bulgular bölümü kalktı: satırın sorunları "Sorun" sütununda çip, neden cümleleri açılımda.
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  ArrowPathIcon,
  ArrowDownTrayIcon,
  MagnifyingGlassIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ViewColumnsIcon
} from '@heroicons/react/24/outline';
import { useSearchParams } from 'react-router-dom';
import {
  nginxConsoleApi,
  type NgSpaApp,
  type NgSpaDiscovery,
  type NgSpaRpDetay,
  type NgSpaRpHost,
  type NgSpaRpIstekNeden,
  type NgSpaRpKapsam,
  type NgSpaRpTanim,
  type NcServisEnvanter,
  type SpaAgSinifi,
  type SpaOzetSatir
} from '@/api/nginxConsoleApi';
import {
  atilDurumu,
  ekipMetni,
  nginxKarari,
  npKarsilikIndeksi,
  npKarsiliklari,
  ozetAnahtari,
  ozetHaritasi,
  routeKapsami,
  servisAdlari,
  servisHaritasi,
  sorunaUyar,
  sorunAdi,
  sorunOku,
  sorunYaz,
  rvpDurumu,
  envTrafikKarari,
  esitleCsv,
  esitleDurumu,
  surumKarsilastirmasi,
  ESKI_SORUN_ADI,
  SORUN_SECENEKLERI,
  type NginxKarari,
  nginxAyarKarari,
  type RvpYer,
  type ServisDurumu,
  type SorunSecim,
  type SurumKarsilastirma
} from './spaUygulamaPaketSaf';
import type { Karar, OzetBagi } from './spaInternetEnvanterSaf';
import { EsitleDugmesi, useYonetici } from './SpaPaketKurulum';
import { ocpIstekKarari, type IstekKarari } from './spaIntranetEnvanterSaf';
import { nedenler, sorunCipleri, type Ton as CipTon } from './spaEnvanterOzetSaf';
import { EkipListesi } from './EkipKaynak';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { downloadCsv } from '@/utils/csv';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';

// ORTAK BICIMLENDIRICI (G19): yerel ayar ve saat dilimi tek yerde (utils/datetime.ts).
const nf = (n: number) => fmtNumber(n);

// ── AĞ / RP / RP İSTEĞİ ETİKETLERİ ─────────────────────────────────────────────────────
/** Konfigürasyon'da sunucuyu (dizini biliniyorsa namespace ve uygulamayı da) açar. */
type SunucuAc = (host: string, ns?: string, app?: string) => void;
/** Dizin tanımının location'ı sunucudaki <namespace>/<uygulama> dizinidir; ötekilerde yalnız sunucu bilinir. */
const tanimYeri = (t: Pick<NgSpaRpTanim, 'yol' | 'location'>) =>
  t.yol === 'dizin' ? t.location.split('/') : [];
const MUTED = 'var(--text-muted)';
/**
 * TABLODA ikincil ama ANLAM taşıyan metin (namespace, "Hayır", "kapsam dışı", "—" ...).
 * --text-muted küçük metinde AA'nın altında kalıyordu (doğrulama, 2026-10-03: koyu temada
 * normal satır 4.33, zebra 3.92, seçili satır 3.11; eşik 4.5). MUTED yalnız süs ekleri ("/7g").
 */
const SOLUK = 'var(--text-secondary)';
const WARN = 'var(--status-warning)';
const DANGER = 'var(--status-danger)';
const OK = 'var(--status-success)';

const AG_ETIKET: Record<NgSpaApp['ag'], { t: string; renk: string; ipucu: string }> = {
  internet: {
    t: 'internet',
    renk: 'var(--text-primary)',
    ipucu: 'Route TLS passthrough → internet (kural).'
  },
  intranet: {
    t: 'intranet',
    renk: 'var(--text-secondary)',
    ipucu: 'Route TLS reencrypt → intranet (kural).'
  },
  karisik: {
    t: 'karışık',
    renk: WARN,
    ipucu: "Hem passthrough hem reencrypt route var. RP'de internet gibi aranır."
  },
  diger: {
    t: 'diğer',
    renk: SOLUK,
    ipucu: "Yalnız edge ya da TLS'siz route — kural dışında, sınıflanmaz; RP aranmaz."
  },
  bilinmiyor: {
    t: 'bilinmiyor',
    renk: WARN,
    ipucu: 'Route TLS bilgisi boş (NULL) — ağ ölçülemedi; "intranet" sayılmaz.'
  },
  yok: {
    t: 'uzun route yok',
    renk: SOLUK,
    ipucu:
      "Yalnız kısa DNS (noktasız) route var. Kısa DNS sınıfa katılmaz (kural 2026-12-01); ağ route'tan okunamaz."
  }
};
const AG_SAY_ADI: Record<string, string> = {
  passthrough: 'passthrough',
  reencrypt: 'reencrypt',
  edge: 'edge/diğer',
  tlsYok: "TLS'siz",
  bos: 'bilinmiyor',
  kisaDns: 'kısa DNS (sınıfa girmez)',
  ozel: 'özel alan adı',
  hostOkunmadi: 'host okunmadı'
};
const AG_ENVANTER_METNI: Record<NgSpaApp['agEnvanter'], string> = {
  uyumlu: 'termination_type keşifle aynı',
  celisik: 'termination_type keşiften FARKLI (Ağ keşiften alınır, bu yalnız uyarı)',
  'envanterde-yok': 'route envanterde yok (haftalık tablo; bilgi)',
  olculemedi: 'route envanteri okunamadı ya da termination_type gelmedi'
};

/**
 * AĞ SINIFI (kullanıcı kararı 2026-12-02): Özet ile AYNI sınıf (sunucu agSinifi; networkDomain kazanır).
 * Süzgeç dört seçenek: Tümü / Intranet / Internet / Diğer; sınıfı ölçülemeyen (ya da eski yanıtta alanı
 * olmayan) uygulama "Diğer"e düşer — internet ya da intranet SAYILMAZ.
 */
type AgSinif = 'internet' | 'intranet' | 'diger';
const agSinifOf = (a: NgSpaApp): AgSinif =>
  a.agSinifi?.deger === 'internet' || a.agSinifi?.deger === 'intranet' ? a.agSinifi.deger : 'diger';
/** Sınıfın görünen adı: hücre, süzgeç ve ayrıntı AYNI adı yazar (CSV ham anahtarı yazar). */
const AG_ADI: Record<AgSinif, string> = {
  internet: 'Internet',
  intranet: 'Intranet',
  diger: 'Diğer'
};
const AG_KAYNAK_METNI: Record<NonNullable<SpaAgSinifi['kaynak']>, string> = {
  nd: 'networkDomain etiketinden (OpenShift).',
  route: 'networkDomain kullanılamadı; route TLS tipinden (yedek).'
};
/**
 * networkDomain anahtarı yoksa (kullanıcı kararı 2026-12-07) uygulama internet sayılmaz, sınıf route TLS tipinden
 * gelir: bu yedek değil kuraldır, metin durumu ayrı ve açık söyler.
 */
const agKaynakMetni = (s: SpaAgSinifi | undefined): string => {
  if (!s?.kaynak) {
    return '';
  }
  if (s.kaynak === 'route' && s.sebep === 'nd-yok') {
    return 'networkDomain anahtarı yok; route TLS tipinden.';
  }
  return AG_KAYNAK_METNI[s.kaynak];
};
/**
 * Sınıf ölçülemediyse sebep: anahtar yok + sınıf vermeyen route, route sınıfıyla açık yazılır (sunucu agSinifi
 * nd-yok-route-<sınıf>); öteki sebepler kodlarıyla.
 */
const ND_YOK_ROUTE_METNI: Record<string, string> = {
  'nd-yok-route-diger': 'networkDomain anahtarı yok ve uzun route yalnız edge / TLS’siz',
  'nd-yok-route-karisik':
    'networkDomain anahtarı yok ve uzun route karışık (passthrough + reencrypt birlikte)',
  'nd-yok-route-bilinmiyor': 'networkDomain anahtarı yok ve route TLS tipi okunamadı',
  'nd-yok-route-yok':
    'networkDomain anahtarı yok ve uzun route yok (route yok ya da yalnız kısa DNS)'
};
const agSebepMetni = (sebep: string | null | undefined): string =>
  (sebep && ND_YOK_ROUTE_METNI[sebep]) || sebep || '';

const RP_ETIKET: Record<NgSpaApp['rp'], { t: string; renk: string }> = {
  tanimli: { t: 'tanımlı', renk: OK },
  tanimsiz: { t: 'tanımsız', renk: DANGER },
  olculemedi: { t: 'ölçülemedi', renk: WARN },
  'kapsam-disi': { t: 'kapsam dışı', renk: SOLUK },
  uygulanamaz: { t: '—', renk: SOLUK }
};
const RPI_ETIKET: Record<NgSpaApp['rpIstek'], { t: string; renk: string; ipucu: string }> = {
  var: {
    t: 'istek var',
    renk: 'var(--text-primary)',
    ipucu:
      'RP access log: kendi ortamının RP tanımlarında son 7 günde istek var (hc.jsp/hc.html hariç).'
  },
  yok: {
    t: 'istek yok',
    renk: WARN,
    ipucu:
      "Kendi ortamının tüm RP tanımları ölçüldü, pencere ≥ 7 gün, örnekleme yok ve toplam 0 (başka ortamın RP'sindeki istek bu karara girmez)."
  },
  kismi: {
    t: 'kısmi',
    renk: WARN,
    ipucu: '0 istek bir ALT SINIRDIR — "istek yok" DEĞİL. Neden:'
  },
  olculemedi: {
    t: 'ölçülemedi',
    renk: WARN,
    ipucu:
      'En az bir tanım ölçülemedi (log okunamadı, satır yok, location tipi) ve hiçbir yerde istek görülmedi.'
  },
  'kaynak-yok': {
    t: 'ölçüm kaynağı yok',
    renk: MUTED,
    ipucu:
      "Yalnız yeni PROD dizin tanımı var ve o gün hiçbir sunucuda host kipi satırı üretilmedi (nginx_spa_traffic.sh host kipi henüz koşmadı ya da SPA_HOST_MODE kapalı) — uygulama vhost'ları için access log sayımı yok."
  },
  ayrilamaz: {
    t: 'ayrılamaz',
    renk: MUTED,
    ipucu:
      'Tanım bu uygulamaya ayrılamıyor (adresi başka route\'larla paylaşılıyor ya da ad birden çok uygulamaya çözülüyor) — trafiği bu uygulamanın "istek var/yok" kararına katılmaz. Ayrıntı için satıra tıklayın.'
  },
  uygulanamaz: {
    t: '—',
    renk: SOLUK,
    ipucu:
      "Kendi ortamının RP'sinde tanım yok, bulunamadı (RP ölçülemedi — 'yok' denmedi) ya da RP kapsam dışı; veya RP kolonları bu uygulama için hesaplanmıyor."
  }
};
/** rpIstek='kismi' iken 0'ın neden alt sınır olduğu (sunucu: spa-rp.cjs KODLAR.rpIstekNeden). */
const RPI_NEDEN_METNI: Record<NgSpaRpIstekNeden, string> = {
  pencere:
    'ölçülen pencere 7 günden kısa, log örneklendi (512 MB kuyruk ya da Host alanı olmayan satır) veya pencere başı bilinmiyor',
  'eslesmeyen-host':
    'yeni PROD sunucusunda hiçbir uygulamaya yazılamayan istek var (eşleşmeyen Host / IP / Host alanı yok) — nginx bunları varsayılan sunucuya düşürür, o vhost bu uygulama olabilir',
  'kaynak-yok':
    'ölçüm kaynağı olmayan tanım da var (yeni PROD dizin tanımı; host kipi satırı hiç üretilmedi)',
  ayrilamaz: 'uygulamaya ayrılamayan (paylaşımlı / belirsiz) tanım da var',
  'host-taranmadi':
    'ortamın bir RP sunucusu son taramada yok — orada görülmeyen bir tanım istek alıyor olabilir'
};
const YOL_ADI: Record<string, { t: string; ipucu: string }> = {
  proxy: { t: 'proxy', ipucu: 'Eski PROD (…RVP*) proxy_pass → OpenShift route' },
  include: { t: 'include', ipucu: 'Servis vhost location → application-confs include' },
  dizin: {
    t: 'dizin',
    ipucu:
      "Yeni PROD sunucularındaki dizin kurulumu (application-confs conf var). RP isteği: uygulama vhost'unun (conf.d/<app>-<ns>.conf) ortak log'unda Host/SNI sayımı (host kipi)."
  }
};
const ESLES_ADI: Record<string, string> = {
  kesin: 'kesin',
  'ek-prod': "'-prod' eki eklenerek eşlendi",
  ad: 'ad kalıbından eşlendi',
  envanter: 'route envanteri üzerinden eşlendi',
  zayif: 'zayıf eşleşme (yalnız ad + ortam)',
  paylasimli: "aynı adresi paylaşan route'lar — tanım bu uygulamaya ayrılamaz",
  belirsiz: 'ad birden çok uygulamaya çözülüyor — tanım bu uygulamaya ayrılamaz'
};
const TABLO_ADI: Record<string, string> = {
  config: 'Nginx_Config_Audit',
  dizin: 'Nginx_Intranet_Audit',
  upstream: 'Nginx_Audit_Upstreams'
};
/** Tanım başına trafik 'ölçülemedi' nedeni (sunucu: spa-rp.cjs KODLAR.trafikNeden). */
const TRAFIK_NEDEN: Record<string, string> = {
  log: 'log / betik hatası',
  'location-tipi': 'location tipi ölçülmüyor (=, ~ ya da regex)',
  host: 'sunucunun o gün hiç trafik satırı yok (zaman aşımı, ulaşılamadı ya da spa_traffic=false)',
  'satir-yok': "bu location / uygulama vhost'u için trafik satırı yok",
  'host-kipi-yok':
    "sunucuda host kipi (uygulama vhost'u) satırı yok — SPA_HOST_MODE kapalı ya da conf.d'de uygulama vhost'u bulunamadı",
  'tablo-yok': 'trafik tablosu yok',
  okunamadi: 'trafik tablosu okunamadı'
};
/** Ortam dışı tanım uyarısı: "PROD RP'de tanımlı". */
const ortamDisiMetni = (a: NgSpaApp) =>
  `${(a.rpOrtamDisi || []).join(', ') || 'başka ortam'} RP'sinde tanımlı`;
/**
 * K3 BİLGİSİ: başka ortamın RP tanımlarında görülen istek (rpReq7Disi). Sayıya EKLENMEZ, kararı
 * değiştirmez; yalnız sunucu yazdıysa (> 0) metin döner.
 */
const disiIstekMetni = (a: NgSpaApp) =>
  a.rpReq7Disi == null
    ? ''
    : `Bilgi (ortam dışı): ${(a.rpOrtamDisi || []).join('/') || 'başka ortam'} RP tanımında son 7 günde ${nf(a.rpReq7Disi)} istek görüldü — ${String(a.env || '').toUpperCase() || 'kendi ortamının'} RP isteği kararına ve sayısına girmez.`;
/**
 * rpIstek='uygulanamaz' GEREKÇESİ: RP kolonları hesaplanmıyor (K4) ya da uygulama KENDİ
 * ortamının RP'sinde tanımlı değil (K1/K3 — başka ortamın tanımı RP isteği sorusunu açmaz).
 * rp 'ölçülemedi' iken "tanım yok" denmez: tanım BULUNAMADI (olmadığı kesin değil).
 */
function rpIstekUygulanamazMetni(a: NgSpaApp): string {
  if (a.rp === 'uygulanamaz') {
    return a.spa === 'evet'
      ? `Ağ "${AG_ETIKET[a.ag]?.t || a.ag}": RP yalnız internet ve karışık uygulamalarda aranır.`
      : 'RP kolonları yalnız SPA uygulamalar için hesaplanır.';
  }
  const ENV = String(a.env || '').toUpperCase() || '?';
  if (a.rp === 'olculemedi') {
    return `Kendi ortamının (${ENV}) RP'sinde tanım bulunamadı — RP ölçülemedi ("tanımsız" da denmedi); RP isteği sorulmaz.`;
  }
  if (a.rp === 'kapsam-disi') {
    return `RP kapsam dışı (${ENV}) — kendi ortamının RP'sinde tanım aranmıyor; RP isteği sorulmaz.`;
  }
  return `Kendi ortamının (${ENV}) RP'sinde tanım yok — RP isteği sorulmaz.`;
}
/** Kovanın 7 günlük toplamı (hiçbir uygulamaya yazılmayan istek). */
const kovaToplam = (k?: NgSpaRpHost['kova']) => (k ? k.eslesmeyen + k.ip + k.alansiz : 0);
const kovaMetni = (k?: NgSpaRpHost['kova']) =>
  k
    ? `uygulamaya yazılamayan istek (7g): eşleşmeyen Host ${nf(k.eslesmeyen)} · IP ${nf(k.ip)} · Host alanı yok ${nf(k.alansiz)}`
    : '';

/** 'yyyymmddHHMMSS' → 'yyyy-mm-dd HH:MM' */
const zaman = (s?: string | null) =>
  s && s.length >= 12
    ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}`
    : s || '—';
const pencere = (sa?: number | null) =>
  sa == null ? 'bilinmiyor' : sa >= 48 ? `${Math.floor(sa / 24)} gün` : `${sa} sa`;

/** rpNeden kodu → okunur metin (ortamın taranmayan host listesi kapsamdan). */
function rpNedenMetni(a: NgSpaApp, k?: NgSpaRpKapsam | null): string {
  const [kod, ek] = String(a.rpNeden || '').split(':');
  const ENV = String(a.env || '').toUpperCase();
  switch (kod) {
    case 'host-taranmadi': {
      const l = k?.taranmayan?.[ENV] || [];
      return `${l.join(', ') || 'Ortamın RP sunucularından biri'} son taramada yok → ${ENV} için "tanımsız" denmiyor.`;
    }
    case 'proxy-kolonu-yok':
      return "Nginx_Config_Audit'te proxy kolonları (kind/upstream_name/target_url/upstream_defined) yok: PROD proxy_pass satırları yazılmıyor.";
    case 'tablo-yok':
      return `${TABLO_ADI[ek] || ek || 'Tablo'} tablosu yok.`;
    case 'okunamadi':
      return `${TABLO_ADI[ek] || ek || 'Tablo'} okunamadı (sorgu düştü).`;
    case 'ortam-yok':
      return "Namespace'ten ortam çıkmıyor (-dev/-test/-qa/-edu/-prod eki yok).";
    case 'rp-listesi-yok':
      return `${ENV} ortamı için internet RP listesi yok (kapsam dışı).`;
    case 'platform':
      return 'ARK dışı platform — bizim RP\'lerden geçtiği teyit edilmedi; tanım bulunamazsa "tanımsız" denmez.';
    case 'hedef-cozulemedi':
      return `${ENV} RP'lerinde gerçek arka ucu bulunamayan upstream takma adlı proxy tanımı var (Nginx_Audit_Upstreams adı içermiyor) — bu uygulamaya gidiyor olabilir; "tanımsız" denmiyor.`;
    case 'belirsiz':
      return "Aynı adlı uygulama birden çok namespace'te; RP'deki namespace'siz (flat) tanım hangisine ait bilinmiyor — \"tanımsız\" denmiyor.";
    case 'tarih-farkli':
      return `${TABLO_ADI[ek] || ek || 'Tablo'} taraması (${k?.dizinTarih || '?'}) config taramasından (${k?.configTarih || '?'}) farklı günden — yeni PROD sunucularının o günkü durumu bilinmiyor; PROD için "tanımsız" denmiyor.`;
    default:
      return a.rpNeden || '';
  }
}

/** RP isteği 'kısmi'nin NEDEN alt sınır olduğu (taranmayan sunucular kapsamdan). */
function rpIstekNedenMetni(a: NgSpaApp, k?: NgSpaRpKapsam | null): string {
  const ENV = String(a.env || '').toUpperCase();
  return (a.rpIstekNeden || [])
    .map((n) => {
      const m = RPI_NEDEN_METNI[n] || n;
      if (n !== 'host-taranmadi') {
        return `• ${m}`;
      }
      const l = k?.taranmayan?.[ENV] || [];
      return `• ${m}${l.length ? ` (taranmayan: ${l.join(', ')})` : ''}`;
    })
    .join('\n');
}

/** Tablo durumu + tarih: "2026-10-01" | "tablo yok" | "okunamadı". */
const kaynakMetni = (durum: string | undefined, tarih: string) =>
  durum === 'yok' ? 'tablo yok' : durum === 'okunamadi' ? 'okunamadı' : tarih || 'satır yok';

// ── HÜCRE YAPI TAŞLARI (2026-10-03) ───────────────────────────────────────────────────
// Kullanıcı: "kolonlar çok geniş, okumakta zorlanıyorum". Her hücre İKİ SATIR: 1. satır
// karar (rozet ya da sayı), 2. satır ikincil işaret (ad kalıbı, envanter farkı, ortam dışı,
// ölçülemedi nedeni...). Uzun açıklama ipucunda kalır; hücre tek satırda uzamaz.
type Ton = 'iyi' | 'kotu' | 'uyari' | 'notr' | 'bilgi';
/** PF Label tonları (index.css .pf-label--*): metin rengi iki temada da okunur. */
const TON_SINIFI: Record<Ton, string> = {
  iyi: 'pf-label--green',
  kotu: 'pf-label--red',
  uyari: 'pf-label--gold',
  notr: 'pf-label--grey',
  bilgi: 'pf-label--orange'
};

/**
 * Durum rozeti. `olcum`: ÖLÇÜLEMEDİ türü durum (ölçülemedi / bilinmiyor / ölçüm yok / ölçüm
 * kaynağı yok) KESİK çerçeveyle çizilir; "yok" ve "tanımsız" düz çerçeve. Ayrım yalnız renge
 * kalmaz: rozet metni her zaman yazar, çerçeve ikinci işarettir.
 */
function Rozet({
  ton,
  olcum,
  testId,
  ipucu,
  children
}: Readonly<{
  ton: Ton;
  olcum?: boolean;
  testId?: string;
  ipucu?: string;
  children: ReactNode;
}>) {
  return (
    <span
      className={`pf-label ${TON_SINIFI[ton]}${olcum ? ' ng-olcum' : ''}`}
      data-testid={testId}
      title={ipucu}
    >
      {children}
    </span>
  );
}

/**
 * İki satırlı hücre. İpucu (title) DIŞ kapta: td'nin ilk öğesi bütün hücrenin ipucunu taşır.
 * Satırlar arasındaki boşluk metin düğümü: kopyalanan metin "istek yok ortam dışı ..." diye
 * ayrılır (bloklar arasında görünmez).
 *
 * İKİNCİ SATIR SIRASI YAPIDAN GELİR (doğrulama bulgusu, 2026-10-03): önce `rozetler`, en sonda
 * `kisa` düz metin. Eskiden ikinci satır TEK kırpılan satırdı (11rem + "…"); rozet bölünmeyen
 * bir kutu olduğundan kısa neden metninin ARKASINDAKİ rozet hiç çizilmiyordu ("ölçülemedi /
 * sunucu taranmadı…" görünür, "PROD RP'sinde tanımlı" görünmez; tanımlı hücrede
 * BROKEN_INCLUDE "…" arkasında). Şimdi rozetler KIRPILMAZ (sığmazsa alt satıra sarar,
 * index.css `.ng-ikinci`); yalnız `kisa` metin (`.ng-kisa`) kısalır, tamamı ipucunda.
 * Rozet sırası çağıranda: kötü (kırmızı) → uyarı → bilgi.
 */
function Hucre({
  ipucu,
  rozetler,
  kisa,
  children
}: Readonly<{
  ipucu?: string;
  rozetler?: ReactNode[];
  kisa?: string;
  children: ReactNode;
}>) {
  const dolu = (rozetler || []).filter((r) => r != null && r !== false && r !== '');
  return (
    <span className="block" title={ipucu || undefined}>
      <span className="block">{children}</span>
      {dolu.length || kisa ? (
        <>
          {' '}
          <span className="ng-ikinci">
            {dolu.map((r, i) => (
              // Boşluk metni kopyalamada ayırır; flex kapta görünmez (gap aralığı verir).
              <Fragment key={i}>
                {i > 0 && ' '}
                {r}
              </Fragment>
            ))}
            {kisa && (
              <>
                {dolu.length > 0 && ' '}
                <span className="ng-kisa">{kisa}</span>
              </>
            )}
          </span>
        </>
      ) : null}
    </span>
  );
}

/**
 * SPA durum rozeti (Uygulama hücresinin namespace satırında). SPA kolonu kaldırıldı (kullanıcı,
 * 2026-11-12: "SPA ad kalıbı kısmını direkt kaldıralım"); SPA ve ad kalıbı süzgeçleri yerinde.
 * Olağan durum (SPA) rozetsiz; yalnız SPA OLMAYAN ("SPA değil") ve ÖLÇÜLEMEYEN ("SPA
 * ölçülemedi", kesik çerçeve — "değil" DEĞİL) satır işaretlenir; zayıf kanıtlı SPA da.
 */
function SpaDurumRozeti({ a }: Readonly<{ a: NgSpaApp }>) {
  // ZAYIF KANIT SATIRDA YOK (kullanici, 2026-11-12: "zayif kanit ibaresini kaldiralim ya da baska yerde
  // gosterelim"): satira tiklayinca acilan ayrinti panelinde 'SPA kaniti' satirinda yazar; toplam oran sayfa
  // ustundeki veri tazeligi uyarilarinda (SpaVeriTazeligi, ad benzerligi varsa). SPA OLMAYAN satir 2026-12-02'den
  // beri listelenmez (sayisi ayni uyarilarda); rozet yalniz olculemeyen satirda.
  if (a.spa !== 'bilinmiyor') {
    return null;
  }
  return (
    <Rozet
      ton="uyari"
      olcum
      testId="spa-durum"
      ipucu={`Hiçbir route bir iş yüküne eşlenemedi — SPA olup olmadığı ölçülemedi.${a.notes.length ? `\n${a.notes.join('\n')}` : ''}`}
    >
      SPA ölçülemedi
    </Rozet>
  );
}

/**
 * Uygulama isteği kolonu (Dynatrace). BEŞ DURUM AYRI: istek var ≠ istek yok ≠ Dynatrace
 * servisi yok ≠ ölçülemedi ≠ ölçüm yok. Statik SPA'nın pod'una istek gitmeyebilir: "istek yok"
 * ile "RP isteği var" birlikte tutarlıdır.
 */
function IstekHucre({ a }: Readonly<{ a: NgSpaApp }>) {
  if (a.istek === 'olcum-yok') {
    return (
      <Hucre ipucu="Bu uygulama için Dynatrace ölçümü bulunamadı — “istek almıyor” DEMEK DEĞİL.">
        <Rozet ton="notr" olcum>
          ölçüm yok
        </Rozet>
      </Hucre>
    );
  }
  if (a.istek === 'olculemedi') {
    return (
      <Hucre
        ipucu={
          a.usage
            ? `Dynatrace ölçümü denendi ama düştü${a.usage.note ? ': ' + a.usage.note : ''}. “0 istek” anlamına GELMEZ.`
            : 'Dynatrace ölçüm tablosu okunamadı. “0 istek” anlamına GELMEZ.'
        }
      >
        <Rozet ton="uyari" olcum>
          ölçülemedi
        </Rozet>
      </Hucre>
    );
  }
  const pencereMetni = a.usage
    ? `Dynatrace servis çağrıları · son ${a.usage.windowDays} gün · ${a.usage.services} servis · ölçüm ${a.usage.scanDate}`
    : '';
  if (a.istek === 'servis-yok') {
    return (
      <Hucre
        ipucu={`Dynatrace servisi yok: Dynatrace'te bu uygulama için servis oluşmamış — “istek yok” DEMEK DEĞİL (statik SPA'nın pod'u istek almayabilir).\n${pencereMetni}`}
      >
        <Rozet ton="notr">servis yok</Rozet>
      </Hucre>
    );
  }
  if (a.istek === 'yok') {
    return (
      <Hucre ipucu={pencereMetni}>
        <Rozet ton="uyari">istek yok</Rozet>
      </Hucre>
    );
  }
  return (
    <Hucre ipucu={pencereMetni}>
      <span style={{ color: 'var(--text-primary)' }}>{nf(a.reqShown || 0)}</span>
    </Hucre>
  );
}

/**
 * Ağ kolonu (2026-12-08, kullanıcı: "Ağ kolonunda sadece Intranet/Internet bilgisi yazsın başka hiçbir şey
 * yazmasın"): yalnız sınıfın adı. Sınıf Özet ile aynı (agSinifi; networkDomain kazanır, yoksa route TLS). Sınıfı
 * belirlenemeyen (Diğer / ölçülemedi) "—"; internet ya da intranet sayılmaz, nedeni yalnız fare ipucunda.
 */
function AgHucre({ a }: Readonly<{ a: NgSpaApp }>) {
  const s = agSinifOf(a);
  if (s === 'diger') {
    return (
      <span
        style={{ color: SOLUK }}
        data-testid="ag-belirsiz"
        title={`Ağ sınıfı belirlenemedi${a.agSinifi?.sebep ? `: ${agSebepMetni(a.agSinifi.sebep)}` : ''}; internet ya da intranet sayılmaz.`}
      >
        —
      </span>
    );
  }
  return (
    <span
      data-testid="ag"
      title={agKaynakMetni(a.agSinifi) || undefined}
      style={{
        color: s === 'internet' ? 'var(--text-primary)' : 'var(--text-secondary)',
        fontWeight: s === 'internet' ? 600 : 400
      }}
    >
      {AG_ADI[s]}
    </span>
  );
}

/**
 * Saf karar hücresi (spaUygulamaPaketSaf.ts / spaIntranetEnvanterSaf.ts kararları): olağan durum düz metin, sorun
 * rozet; ölçülemedi kesik çerçeve; kapsam dışı soluk metin (ölçülemedi ile karışmaz). `testId` kararın kodunu
 * (`data-durum`) değil metnini taşır.
 */
function KararMetni({ k, testId }: Readonly<{ k: Karar; testId?: string }>) {
  if (k.ton) {
    return (
      <Rozet ton={k.ton} olcum={k.olcum} testId={testId} ipucu={k.ipucu || undefined}>
        {k.metin}
      </Rozet>
    );
  }
  return (
    <span
      data-testid={testId}
      title={k.ipucu || undefined}
      style={{ color: k.soluk ? SOLUK : 'var(--text-primary)' }}
    >
      {k.metin}
    </span>
  );
}

/**
 * RP 'ölçülemedi' / 'kapsam dışı' NEDENİNİN kısa adı (hücrenin 2. satırı; tam metin ipucunda,
 * rpNedenMetni). Listede olmayan kod 2. satırda HAM görünmez (yalnız ipucu).
 */
const RP_NEDEN_KISA: Record<string, string> = {
  'ortam-yok': 'ortam çıkmıyor',
  'rp-listesi-yok': 'RP listesi yok',
  platform: 'ARK dışı platform',
  'tablo-yok': 'tablo yok',
  okunamadi: 'tablo okunamadı',
  'tarih-farkli': 'tarama günü farklı',
  'proxy-kolonu-yok': 'proxy kolonu yok',
  'host-taranmadi': 'sunucu taranmadı',
  'hedef-cozulemedi': 'hedef çözülemedi',
  belirsiz: 'birden çok namespace'
};

/** Eşleşme yolunun kısa adı (tanımlı hücrenin 2. satırı; tam metin ESLES_ADI ipucunda). */
const ESLES_KISA: Record<string, string> = {
  'ek-prod': "'-prod' eki",
  ad: 'ad kalıbından',
  envanter: 'envanterden',
  zayif: 'zayıf eşleşme',
  paylasimli: 'paylaşımlı',
  belirsiz: 'belirsiz'
};

/** Reverse proxy › Tanım kolonu: tanımlı / tanımsız / ölçülemedi / kapsam dışı / —. */
function RpHucre({ a, k }: Readonly<{ a: NgSpaApp; k?: NgSpaRpKapsam | null }>) {
  const e = RP_ETIKET[a.rp] || RP_ETIKET.olculemedi;
  if (a.rp === 'uygulanamaz') {
    return (
      <Hucre
        ipucu={
          a.spa === 'evet'
            ? `Ağ "${AG_ETIKET[a.ag]?.t || a.ag}": RP yalnız internet ve karışık uygulamalarda aranır.`
            : 'RP kolonları yalnız SPA uygulamalar için hesaplanır.'
        }
      >
        <span style={{ color: e.renk }}>{e.t}</span>
      </Hucre>
    );
  }
  const ortamDisi = !!a.rpSorun?.includes('ORTAM_DISI');
  if (a.rp === 'tanimli') {
    const sorunlar = (a.rpSorun || []).filter((s) => s !== 'ORTAM_DISI');
    // SIRA: sorun kodları (kırmızı, her biri AYRI rozet) → ortam dışı (bilgi) → eşleşme yolu.
    // Satırda yeşil "tanımlı" görünürken sorun kodu "…" arkasında kalmaz (doğrulama bulgusu).
    const rozetler = [
      ...sorunlar.map((s) => (
        <Rozet key={s} ton="kotu" testId="rp-sorun">
          {s}
        </Rozet>
      )),
      ortamDisi && (
        <Rozet ton="bilgi" testId="rp-ortam-disi">
          ortam dışı: {(a.rpOrtamDisi || []).join(', ')}
        </Rozet>
      ),
      a.rpEsles && <Rozet ton="uyari">{ESLES_KISA[a.rpEsles] || a.rpEsles}</Rozet>,
      // EŞLENİK (2026-11-12; 2026-12-02 süzgeç yerine hücrede): aynı servisi taşıyan taranmış RP
      // sunucularının bazısında tanım yok.
      a.rpEslenik === 'eksik' && (
        <Rozet ton="uyari" testId="rp-eslenik">
          {nf(a.rpEslenikEksik?.length || 0)} sunucuda yok
        </Rozet>
      )
    ];
    return (
      <Hucre
        ipucu={[
          `Internet RP'de tanımlı · ${a.rpHost || '?'} sunucu (bulunan/beklenen, ${String(a.env || '').toUpperCase()} RP'leri)`,
          a.rpServis?.length ? `Reverse proxy: ${a.rpServis.join(', ')}` : '',
          a.rpServisAdsiz ? `${a.rpServisAdsiz} tanımın servis adı çözülemedi` : '',
          a.rpEsles ? `Eşleşme: ${ESLES_ADI[a.rpEsles] || a.rpEsles}` : 'Eşleşme: kesin',
          a.rpSorun?.length ? `Sorun: ${a.rpSorun.join(', ')}` : '',
          a.rpEslenik === 'eksik'
            ? `Eşlenik: aynı servisin şu RP sunucularında tanım yok: ${(a.rpEslenikEksik || []).join(', ')}`
            : '',
          ortamDisi ? `Ortam dışı: ${ortamDisiMetni(a)} (uyarı)` : '',
          'Ayrıntı için satıra tıklayın.'
        ]
          .filter(Boolean)
          .join('\n')}
        rozetler={rozetler}
      >
        <Rozet ton="iyi">{e.t}</Rozet>
        {a.rpServis?.length ? (
          <span
            className="ml-1 font-semibold"
            data-testid="rp-servis"
            style={{ color: 'var(--text-primary)' }}
          >
            {a.rpServis.join(', ')}
          </span>
        ) : null}
        {(a.rpYol || []).map((y) => (
          <span key={y} className="ml-1" style={{ color: SOLUK }} title={YOL_ADI[y]?.ipucu}>
            {YOL_ADI[y]?.t || y}
          </span>
        ))}
        {a.rpHost && (
          <span className="ml-1 tabular-nums" style={{ color: SOLUK }}>
            {a.rpHost}
          </span>
        )}
      </Hucre>
    );
  }
  // YALNIZ BASKA ORTAMIN RP'SINDE TANIMLI (kullanici karari, 2026-10-02): hucre KENDI
  // ortaminin kararini gosterir (tanimsiz / olculemedi / kapsam disi); oteki ortamdaki tanim
  // yalniz uyaridir ve "tanimsiz" suzgecinde gorunur.
  const ENV = String(a.env || '').toUpperCase();
  const ana =
    a.rp === 'tanimsiz'
      ? `Ortamın (${ENV}) tüm internet RP sunucuları tarandı, tablolar okundu; ${ENV} RP'lerinde bu uygulamaya bağlanan tanım yok.`
      : rpNedenMetni(a, k);
  const kisa =
    a.rp === 'tanimsiz' ? '' : RP_NEDEN_KISA[String(a.rpNeden || '').split(':')[0]] || '';
  // Ortam dışı uyarısı neden metninden ÖNCE (Hucre sırası): "ölçülemedi / sunucu taranmadı"
  // kısalınca "PROD RP'sinde tanımlı" kaybolmaz (2026-10-02 kararı: hücrede görünür).
  return (
    <Hucre
      ipucu={[
        ana,
        ortamDisi
          ? `Uyarı: yalnız ${ortamDisiMetni(a)} — ${ENV} için sayılmaz. Ayrıntı için satıra tıklayın.`
          : ''
      ]
        .filter(Boolean)
        .join('\n')}
      rozetler={[
        ortamDisi && (
          <Rozet ton="bilgi" testId="rp-ortam-disi">
            {ortamDisiMetni(a)}
          </Rozet>
        )
      ]}
      kisa={kisa}
    >
      {a.rp === 'tanimsiz' ? (
        <Rozet ton="kotu">{e.t}</Rozet>
      ) : a.rp === 'olculemedi' ? (
        <Rozet ton="uyari" olcum>
          {e.t}
        </Rozet>
      ) : (
        <span style={{ color: e.renk }}>{e.t}</span>
      )}
    </Hucre>
  );
}

/**
 * Reverse proxy › İstek kolonu (access log). Ölçülemeyen hücreye 0 YAZILMAZ. 'kısmi'nin ipucu
 * genel bir metin DEĞİL, sunucunun yazdığı nedenlerdir (rpIstekNeden) — "pencere kısa" demek,
 * asıl neden "Ankara taranmadı" iken ipucunu kendisiyle çelişkiye düşürürdü (doğrulama bulgusu).
 */
function RpIstekHucre({ a, k }: Readonly<{ a: NgSpaApp; k?: NgSpaRpKapsam | null }>) {
  const e = RPI_ETIKET[a.rpIstek] || RPI_ETIKET.olculemedi;
  // K3 (2026-10-02): karar ve sayı YALNIZ kendi ortamının RP tanımlarından. Başka ortamın RP
  // tanımında görülen istek (rpReq7Disi) yalnız BİLGİ: sayıya eklenmez, kararı değiştirmez;
  // hücrede ayrı rozet, ipucunda ayrı satır. Yazılmazsa TEST RP'de 0 alan uygulamanın "istek
  // yok"u, PROD RP'nin test adresine proxy'sinin isteğini gizlerdi.
  const ENV = String(a.env || '').toUpperCase();
  const disiOrt = (a.rpOrtamDisi || []).join('/') || 'başka ortam';
  const kendiRp = a.rpOrtamDisi?.length && ENV ? ` (${ENV} RP'leri)` : '';
  const ipucu = [
    a.rpIstek === 'uygulanamaz' ? rpIstekUygulanamazMetni(a) : e.ipucu,
    a.rpIstek === 'kismi' ? rpIstekNedenMetni(a, k) : '',
    a.rpReq24 == null ? '' : `son 24 saat${kendiRp}: ${nf(a.rpReq24)}`,
    a.rpReq7 == null ? '' : `son 7 gün${kendiRp}: ${nf(a.rpReq7)}`,
    a.rpSon ? `son istek: ${zaman(a.rpSon)}` : '',
    a.rpPencereSa == null ? '' : `ölçülen pencere (en kısa): ${pencere(a.rpPencereSa)}`,
    a.rpOlcum ? `ölçülen/ölçülebilir tanım: ${a.rpOlcum}` : '',
    disiIstekMetni(a)
  ]
    .filter(Boolean)
    .join('\n');
  // Başka ortamın isteği: kendi kararının ALTINDA ayrı rozet (uygulanamaz satırda yalnız ipucu).
  const disiRozet =
    a.rpIstek !== 'uygulanamaz' && a.rpReq7Disi != null && a.rpReq7Disi > 0 ? (
      <Rozet ton="bilgi" testId="rp-istek-disi">
        ortam dışı {disiOrt}: {nf(a.rpReq7Disi)}
      </Rozet>
    ) : null;
  if (a.rpIstek === 'var') {
    return (
      <Hucre ipucu={ipucu} rozetler={[disiRozet]}>
        <span style={{ color: e.renk }}>{nf(a.rpReq7 ?? 0)}</span>
        <span className="text-[10px]" style={{ color: MUTED }}>
          {' '}
          /7g
        </span>
      </Hucre>
    );
  }
  if (a.rpIstek === 'kismi') {
    const neden = a.rpIstekNeden?.includes('host-taranmadi')
      ? 'sunucu taranmadı'
      : a.rpIstekNeden?.includes('eslesmeyen-host')
        ? 'atanamayan istek'
        : a.rpPencereSa == null
          ? ''
          : `pencere ${pencere(a.rpPencereSa)}`;
    // Başka ortamın isteği (rozet) nedenden ÖNCE: "sunucu taranmadı" kısalınca kaybolmaz.
    return (
      <Hucre ipucu={ipucu} rozetler={[disiRozet]} kisa={neden}>
        0 <Rozet ton="uyari">{e.t}</Rozet>
      </Hucre>
    );
  }
  if (a.rpIstek === 'uygulanamaz') {
    return (
      <Hucre ipucu={ipucu}>
        <span style={{ color: SOLUK }}>{e.t}</span>
      </Hucre>
    );
  }
  return (
    <Hucre ipucu={ipucu} rozetler={[disiRozet]}>
      <Rozet
        ton={a.rpIstek === 'yok' || a.rpIstek === 'olculemedi' ? 'uyari' : 'notr'}
        olcum={a.rpIstek === 'olculemedi' || a.rpIstek === 'kaynak-yok'}
      >
        {e.t}
        {a.rpIstek === 'olculemedi' && a.rpOlcum && ` (${a.rpOlcum})`}
      </Rozet>
    </Hucre>
  );
}

/** Tanım başına trafik metni (ayrıntı paneli). */
function TrafikHucre({
  t,
  yol
}: Readonly<{ t: NgSpaRpTanim['trafik']; yol?: NgSpaRpTanim['yol'] }>) {
  if (!t) {
    return (
      <span
        style={{ color: MUTED }}
        title={
          yol === 'dizin'
            ? "O gün hiçbir sunucuda host kipi satırı üretilmedi (eski betik ya da SPA_HOST_MODE kapalı) — uygulama vhost'u sayılmadı. 0 DEĞİL."
            : ''
        }
      >
        ölçüm kaynağı yok
      </span>
    );
  }
  if (t.durum === 'olculemedi') {
    return (
      <span style={{ color: WARN }} title={t.hata || ''}>
        ölçülemedi: {TRAFIK_NEDEN[t.neden || ''] || t.neden}
        {t.neden === 'log' && t.hata ? ` — ${t.hata}` : ''}
      </span>
    );
  }
  const kismi = (t.kismi || []).map((n) => RPI_NEDEN_METNI[n] || n);
  return (
    <span
      style={{ color: t.durum === 'var' ? 'var(--text-primary)' : WARN }}
      title={[
        `ilk kayıt (pencere başı): ${zaman(t.ilk)}${t.sampled ? ' · log örneklendi (512 MB kuyruk ya da Host alanı olmayan satır)' : ''}`,
        t.atanmamis
          ? `bu sunucuda hiçbir uygulamaya yazılamayan istek (7g): ${nf(t.atanmamis)}`
          : '',
        kismi.length ? `0 alt sınır: ${kismi.join('; ')}` : ''
      ]
        .filter(Boolean)
        .join('\n')}
    >
      {nf(t.req24 ?? 0)} / {nf(t.req7 ?? 0)}
      {t.durum === 'sifir-kismi' && ' · kısmi'}
    </span>
  );
}

/**
 * Satıra tıklayınca açılan panel: tanımlar + tanım başına trafik + beklenen sunucular.
 *
 * İKİ KAYNAK TEK EKRANDA ÇELİŞMEZ (doğrulama bulguları, 2026-10-01):
 *   surum      tablo her yüklendiğinde artar; bağımlılıkta olduğu için "Yenile" sonrası açık
 *              panel YENİDEN çekilir (eskiden satır yeni hesabı, panel eski hesabı gösteriyordu).
 *   tabloHesap tablonun geldiği sunucu hesabı; panelin hesabı farklıysa (bellek özeti 10 dk'da
 *              eskidi ya da başka bir kullanıcı yeniledi) bu AÇIKÇA yazılır ve Yenile önerilir.
 */
function RpAyrinti({
  a,
  k,
  surum,
  tabloHesap,
  onYenile,
  onOpen
}: Readonly<{
  a: NgSpaApp;
  k?: NgSpaRpKapsam | null;
  surum: number;
  tabloHesap?: string;
  onYenile: () => void;
  /** Sunucu adı: Konfigürasyon'da o sunucuyu, dizin tanımında uygulamayı da açar (sayfa verdiyse). */
  onOpen?: SunucuAc;
}>) {
  // Yanit HANGI tablo surumu icin cekildi: eski surumun yaniti yenisi gelene kadar GOSTERILMEZ
  // ("Yükleniyor…"), yoksa Yenile sonrasi bir an eski tanimlar yeni satirin altinda kalirdi.
  const [yanit, setYanit] = useState<{ r: NgSpaRpDetay; surum: number } | null>(null);
  const [hata, setHata] = useState('');
  useAsyncEffect(
    async (alive) => {
      try {
        const r = await nginxConsoleApi.spaRp(a.namespace, a.application);
        if (!alive()) {
          return;
        }
        if (r && r.ok === false) {
          setHata(r.message || 'Ayrıntı okunamadı.');
        } else {
          setHata('');
          setYanit({ r, surum });
        }
      } catch (e: unknown) {
        if (alive()) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [a.namespace, a.application, surum]
  );
  const d = yanit && yanit.surum === surum ? yanit.r : null;
  const ag = AG_ETIKET[a.ag] || AG_ETIKET.bilinmiyor;
  const tanimlar = d?.tanimlar || [];
  const ENV = String(a.env || '').toUpperCase();
  // ORTAM DISI: uygulamanin ortami biliniyorsa baska ortamin RP'sindeki tanim isaretlenir.
  const disiMi = (t: NgSpaRpTanim) => !!ENV && t.env !== ENV;
  const yalnizDisi = tanimlar.length > 0 && tanimlar.every(disiMi);
  // K3: hem kendi hem başka ortamın tanımı var — başka ortamınki satırdaki karara ve sayıya
  // girmez; panelde listelenir ve işaretlenir.
  const karisik = !yalnizDisi && tanimlar.some(disiMi);
  const farkliHesap = !!(d?.hesaplandi && tabloHesap && d.hesaplandi !== tabloHesap);
  return (
    <div
      className="space-y-2 text-[11px] p-2 rounded-lg"
      style={{ background: 'var(--bg-surface)' }}
    >
      {farkliHesap && (
        <div style={{ color: WARN }} data-testid="rp-ayrinti-farkli-hesap">
          Bu ayrıntı tablodan farklı bir hesaptan geliyor (tablo {fmtDateTime(tabloHesap)}, ayrıntı{' '}
          {fmtDateTime(d?.hesaplandi)}) — satırdaki değerlerle çelişebilir; tabloyu yenileyin.{' '}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onYenile();
            }}
            className="ml-1 px-1.5 py-0.5 text-[11px] border rounded"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            Yenile
          </button>
        </div>
      )}
      <div style={{ color: 'var(--text-secondary)' }} data-testid="ayrinti-ag">
        <b>Ağ</b>:{' '}
        {agSinifOf(a) === 'diger'
          ? `ölçülemedi${a.agSinifi?.sebep ? ` (${agSebepMetni(a.agSinifi.sebep)})` : ''}`
          : `${AG_ADI[agSinifOf(a)]} — ${agKaynakMetni(a.agSinifi)}`}{' '}
        · <b>Route TLS</b>: {ag.t} — {ag.ipucu} Route'lar:{' '}
        {Object.entries(a.agSay || {})
          .map(([x, v]) => `${AG_SAY_ADI[x] || x} ${v}`)
          .join(' · ') || '—'}
        . Envanter: {AG_ENVANTER_METNI[a.agEnvanter] || a.agEnvanter}
        {a.agEnvanter === 'celisik' && a.agCelisikRoute ? ` (${nf(a.agCelisikRoute)} route)` : ''}.
        {/* ÇELİŞKİ PANELDE DE YAZAR (doğrulama bulgusu, 2026-10-03): hücrede rozet, ama ipucu
            fareyle okunur; klavye / dokunmatik kullanıcı bu bilgiye panelden ulaşır. */}
        {a.agCelisme && (
          <span style={{ color: DANGER }} data-testid="ayrinti-ag-celisme">
            {' '}
            Çelişki: intranet uygulama internet RP'de tanımlı (kural ile tanım çelişiyor).
          </span>
        )}
      </div>
      <div style={{ color: 'var(--text-secondary)' }}>
        <b>Reverse proxy</b>: {RP_ETIKET[a.rp]?.t || a.rp}
        {a.rp === 'tanimli' && a.rpServis?.length ? ` (${a.rpServis.join(', ')})` : ''}
        {a.rpNeden ? ` — ${rpNedenMetni(a, k)}` : ''}
        {a.rp === 'tanimli' && a.rpEsles ? ` — ${ESLES_ADI[a.rpEsles] || a.rpEsles}` : ''}
        {a.rpSorun?.includes('ORTAM_DISI') ? ` — uyarı: ${ortamDisiMetni(a)}` : ''} ·{' '}
        <b>RP isteği</b>: {RPI_ETIKET[a.rpIstek]?.t || a.rpIstek}
        {a.rpIstek === 'kismi' && a.rpIstekNeden?.length
          ? ` (${a.rpIstekNeden.map((n) => RPI_NEDEN_METNI[n] || n).join('; ')})`
          : ''}
        {a.rpIstek === 'uygulanamaz' && a.rp !== 'uygulanamaz'
          ? ` — ${rpIstekUygulanamazMetni(a)}`
          : ''}
        {a.rpReq7Disi != null && (
          <span style={{ color: '#d97706' }} data-testid="rp-ayrinti-disi-istek">
            {' '}
            — {disiIstekMetni(a)}
          </span>
        )}{' '}
        · <b>Uygulama isteği (Dynatrace)</b>: {a.istek}
      </div>
      {hata ? (
        <div style={{ color: DANGER }}>Ayrıntı okunamadı: {hata}</div>
      ) : d ? (
        <>
          {yalnizDisi && (
            <div style={{ color: WARN }} data-testid="rp-ayrinti-yalniz-disi">
              {ENV} RP'lerinde tanım yok — aşağıdaki tanımlar yalnız başka ortamın RP'sinde (ortam
              dışı) ve {ENV} kararına sayılmaz: Reverse proxy "{RP_ETIKET[a.rp]?.t || a.rp}", RP
              isteği sorulmaz; ortam dışı tanımların isteği yalnız bilgidir.
            </div>
          )}
          {karisik && (
            <div style={{ color: WARN }} data-testid="rp-ayrinti-karisik">
              "ortam dışı" işaretli tanımlar başka ortamın RP'sinde: {ENV} RP isteği kararına ve
              sayısına girmez (satırdaki RP isteği yalnız {ENV} RP tanımlarından), yalnız bilgi.
            </div>
          )}
          {tanimlar.length ? (
            <table className="w-full">
              <thead>
                <tr style={{ color: MUTED }}>
                  {[
                    'Sunucu',
                    'Servis',
                    'Vhost',
                    'Location / dizin',
                    'Yol',
                    'Durum',
                    'Hedef',
                    '24s / 7g',
                    'Son istek',
                    'Pencere'
                  ].map((h) => (
                    <th key={h} className="text-left pr-2 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tanimlar.map((t) => (
                  <tr
                    key={`${t.host}|${t.yol}|${t.vhost}|${t.location}`}
                    className="border-t align-top"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td className="pr-2 font-mono whitespace-nowrap">
                      {onOpen ? (
                        <button
                          type="button"
                          className="underline"
                          title="Konfigürasyon sekmesinde aç"
                          onClick={(e) => {
                            e.stopPropagation();
                            const [ns, app] = tanimYeri(t);
                            onOpen(t.host, ns, app);
                          }}
                        >
                          {t.host}
                        </button>
                      ) : (
                        t.host
                      )}{' '}
                      <span className="text-[10px]" style={{ color: MUTED }}>
                        {t.env} {t.rol}
                      </span>
                      {disiMi(t) && (
                        <span className="ml-1 text-[10px]" style={{ color: WARN }}>
                          ortam dışı
                        </span>
                      )}
                    </td>
                    <td
                      className="pr-2 whitespace-nowrap"
                      title={
                        t.servisKaynak === 'grup'
                          ? 'Servis adı tanımda yok; sunucu grubundan'
                          : t.servisKaynak === 'etiket'
                            ? `Sunucunun elle etiketi (Nginx Hub › Envanter)${t.servisOto ? ` · conf.d: ${t.servisOto}` : ''}`
                            : t.servisKaynak === 'conf'
                              ? `application-confs dosya adının servis önekinden (${t.conf || '?'})`
                              : undefined
                      }
                    >
                      {t.servis || (
                        <span style={{ color: WARN }} title="Servis adı tanımdan çözülemedi">
                          servis adı çözülemedi
                        </span>
                      )}
                      {t.servisKaynak === 'grup' && (
                        <span className="ml-1 text-[10px]" style={{ color: MUTED }}>
                          (grup)
                        </span>
                      )}
                      {t.servisKaynak === 'etiket' && (
                        <span className="ml-1 text-[10px]" style={{ color: MUTED }}>
                          (etiket)
                        </span>
                      )}
                    </td>
                    <td className="pr-2 font-mono">
                      {t.vhost || '—'}
                      {t.trafik?.ad && (
                        <div className="text-[10px]" style={{ color: MUTED }} title="server_name">
                          {t.trafik.ad}
                        </div>
                      )}
                    </td>
                    <td className="pr-2 font-mono break-all">{t.location}</td>
                    <td className="pr-2" title={YOL_ADI[t.yol]?.ipucu}>
                      {YOL_ADI[t.yol]?.t || t.yol}
                    </td>
                    <td className="pr-2 whitespace-nowrap">
                      <span style={{ color: t.status === 'OK' ? 'var(--text-secondary)' : DANGER }}>
                        {t.status}
                      </span>
                      {t.esles !== 'kesin' && (
                        <span className="ml-1 text-[10px]" style={{ color: WARN }}>
                          ({ESLES_ADI[t.esles] || t.esles})
                        </span>
                      )}
                    </td>
                    <td className="pr-2 font-mono break-all" title={t.hedefKaynak}>
                      {t.hedef || t.conf || '—'}
                    </td>
                    <td className="pr-2 whitespace-nowrap tabular-nums">
                      <TrafikHucre t={t.trafik} yol={t.yol} />
                    </td>
                    <td className="pr-2 whitespace-nowrap">
                      {t.trafik?.son ? zaman(t.trafik.son) : '—'}
                    </td>
                    <td className="pr-2 whitespace-nowrap">
                      {t.trafik && t.trafik.durum !== 'olculemedi'
                        ? pencere(t.trafik.pencereSa)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{ color: MUTED }}>
              Bu uygulamaya bağlanan internet RP tanımı yok
              {a.rp === 'tanimsiz' ? ' (ortamın tüm RP sunucuları tarandı).' : '.'}
            </div>
          )}
          {!!d.beklenen?.length && (
            <div style={{ color: MUTED }}>
              {String(a.env || '').toUpperCase()} internet RP sunucuları:{' '}
              {d.beklenen.map((h, i) => (
                <span key={h.host}>
                  {i > 0 && ' · '}
                  <span
                    className="font-mono"
                    style={{ color: h.taranan ? 'var(--text-secondary)' : WARN }}
                  >
                    {h.host}
                  </span>{' '}
                  {h.taranan ? 'tarandı' : 'TARANMADI'}, trafik {h.trafik}
                  {kovaToplam(h.kova) > 0 && (
                    <span title={kovaMetni(h.kova)} style={{ color: WARN }}>
                      {' '}
                      (atanamayan {nf(kovaToplam(h.kova))})
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
          {d.kapsam && (
            <div style={{ color: MUTED }}>
              Kaynak tarihleri: config {kaynakMetni(d.kapsam.tablolar?.cfg, d.kapsam.configTarih)} ·
              dizin {kaynakMetni(d.kapsam.tablolar?.dir, d.kapsam.dizinTarih)} · trafik{' '}
              {kaynakMetni(d.kapsam.tablolar?.trf, d.kapsam.trafikTarih)} · upstream{' '}
              {kaynakMetni(d.kapsam.tablolar?.ups, d.kapsam.upsTarih)}
              {d.hesaplandi ? ` · hesaplandı ${fmtDateTime(d.hesaplandi)}` : ''}
            </div>
          )}
        </>
      ) : (
        <div style={{ color: MUTED }}>Yükleniyor…</div>
      )}
    </div>
  );
}

/** Route envanteri kolonu: uygulamanın route'u Openshift route envanterinde kayıtlı mı. */
function EnvanterHucre({ a }: Readonly<{ a: NgSpaApp }>) {
  const title =
    "Bu uygulamanın route'u Openshift route envanterinde (dbo.BMW_Openshift_Route_Inventory) kayıtlı mı";
  if (a.inventory === 'olculemedi') {
    return (
      <Hucre ipucu="Route envanteri okunamadı — “kayıtlı değil” DEMEK DEĞİL.">
        <Rozet ton="uyari" olcum>
          ölçülemedi
        </Rozet>
      </Hucre>
    );
  }
  if (a.inventory === 'kayitli') {
    return (
      <Hucre ipucu={title}>
        <span style={{ color: 'var(--text-secondary)' }}>kayıtlı</span>
      </Hucre>
    );
  }
  if (a.inventory === 'kismen') {
    return (
      <Hucre ipucu={title}>
        <Rozet ton="uyari">
          kısmen ({a.invRoutes}/{a.routeCount})
        </Rozet>
      </Hucre>
    );
  }
  return (
    <Hucre ipucu={title}>
      {a.spa === 'evet' ? (
        <Rozet ton="uyari">kayıtlı değil</Rozet>
      ) : (
        <span style={{ color: SOLUK }}>kayıtlı değil</span>
      )}
    </Hucre>
  );
}

/**
 * Uygulama adını İKİYE böler: baş kısım kısalır, AYIRT EDEN SON kısım ("-app-v" /
 * "-app-emb-v"; kalıp dışı adda son "-parça") her zaman görünür. Sondan kesmek aynı
 * namespace'teki "<ad>-app-v" ile "<ad>-app-emb-v" kardeşlerini aynı gösteriyordu (doğrulama
 * bulgusu, 2026-10-03). Kısa adda iki parça yan yana: görünüm ve metin aynı.
 */
function adParcala(ad: string): [string, string] {
  const m = /-app(?:-emb)?-v$/.exec(ad);
  if (m && m.index > 0) {
    return [ad.slice(0, m.index), m[0]];
  }
  const i = ad.lastIndexOf('-');
  return i > 0 && ad.length - i <= 12 ? [ad.slice(0, i), ad.slice(i)] : [ad, ''];
}

/**
 * Uygulama hücresi (I34: pod adı değil uygulama adı). Ad bir düğme: satır klavyeyle de açılır (tıklama satırın
 * onClick'ine kabarır; düğmenin kendi işleyicisi YOK, çift tetiklenmez). SPA olup olmadığı ölçülemeyen satırda kesik
 * "SPA ölçülemedi" rozeti.
 */
function UygulamaHucre({ a, acik }: Readonly<{ a: NgSpaApp; acik: boolean }>) {
  const [bas, son] = adParcala(a.application);
  return (
    <span className="flex items-start gap-1">
      {acik ? (
        <ChevronDownIcon className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
      ) : (
        <ChevronRightIcon className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
      )}
      <span className="block min-w-0">
        {/* Erişilebilir ad = iki parçanın birleşimi = tam ad (aralarında boşluk yok). */}
        <button
          type="button"
          aria-expanded={acik}
          title={a.application}
          className="flex max-w-[14rem] text-left font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          <span className="truncate min-w-0" title={a.application}>
            {bas}
          </span>
          {son && <span className="shrink-0 ng-ad-son">{son}</span>}
        </button>
        {a.spa !== 'evet' && (
          <span className="block">
            <SpaDurumRozeti a={a} />
          </span>
        )}
      </span>
    </span>
  );
}

/** Namespace hücresi (yapışkan ilk kolon). ANLAM taşır: SOLUK (--text-secondary), MUTED değil (kontrast). */
function NamespaceHucre({ a }: Readonly<{ a: NgSpaApp }>) {
  return (
    <span className="block max-w-[12rem] truncate" title={a.namespace} style={{ color: SOLUK }}>
      {a.namespace}
    </span>
  );
}

/** Açılımda adreslerin (yoksa route adlarının) ve cluster'ların TAMAMI, SPA kanıtı ve keşif notları. */
function UygulamaAyrinti({ a }: Readonly<{ a: NgSpaApp }>) {
  const liste = a.hosts.length ? a.hosts : a.routes;
  return (
    <div
      className="grid gap-x-3 gap-y-0.5 text-[11px] p-2 mb-1.5 rounded-lg"
      style={{
        background: 'var(--bg-surface)',
        color: 'var(--text-secondary)',
        gridTemplateColumns: 'max-content minmax(0, 1fr)'
      }}
      data-testid="ayrinti-uygulama"
    >
      <b>
        {a.hosts.length ? 'Adresler' : "Route'lar"} ({nf(liste.length)})
      </b>
      <span className="font-mono break-all">{liste.join(' · ') || '—'}</span>
      <b>Cluster'lar ({nf(a.clusters.length)})</b>
      <span className="font-mono">
        {a.clusters.map((c, i) => (
          <Fragment key={c}>
            {i > 0 && ' · '}
            {c}
            {a.staleClusters.includes(c) && (
              <>
                {' '}
                <Rozet ton="uyari">önceki koşudan</Rozet>
              </>
            )}
          </Fragment>
        ))}
      </span>
      <b>SPA kanıtı</b>
      <span>
        {a.signals.join(', ') || '—'}
        {a.weakEvidence ? ' (zayıf kanıt: route servis yerine ad eşleşmesiyle bağlandı)' : ''}
      </span>
      {a.notes.length > 0 && (
        <>
          <b>Not</b>
          <span>{a.notes.join(' | ')}</span>
        </>
      )}
    </div>
  );
}

// ── SATIR AÇILIMI: ÖZET (2026-12-04) ───────────────────────────────────────────────────
// Satırdan açılıma taşınan sorular: route envanteri, Dynatrace isteği, reverse proxy tanımı ve isteği (hücreleri
// eskisiyle aynı: iki satırlı, kesik çerçeveli ölçülemedi), PROD tanımının non-PROD karşılığı (I13) ve SPA özetinin
// hükümlerinin neden cümleleri (eski Bulgular satır ayrıntısı). `data-alan` hücrenin kimliği.
const CIP_TONU: Record<CipTon, Ton> = {
  success: 'iyi',
  danger: 'kotu',
  warning: 'uyari',
  neutral: 'notr',
  info: 'bilgi'
};

function OzetAyrinti({
  a,
  oz,
  k,
  servis,
  npIndeks,
  baglar
}: Readonly<{
  a: NgSpaApp;
  oz: OzetBagi;
  k?: NgSpaRpKapsam | null;
  servis: ServisDurumu;
  npIndeks: ReadonlyMap<string, readonly NgSpaApp[]>;
  baglar: ReadonlyMap<string, OzetBagi>;
}>) {
  const np = npKarsiliklari(a, npIndeks);
  return (
    <div
      className="grid gap-x-3 gap-y-1 text-[11px] p-2 mb-1.5 rounded-lg items-start"
      style={{
        background: 'var(--bg-surface)',
        color: 'var(--text-secondary)',
        gridTemplateColumns: 'max-content minmax(0, 1fr)'
      }}
      data-testid="ayrinti-ozet"
    >
      <b>Route envanteri</b>
      <span className="block" data-alan="envanter">
        <EnvanterHucre a={a} />
      </span>
      <b>Uygulama isteği (Dynatrace)</b>
      <span className="block" data-alan="istek">
        <IstekHucre a={a} />
      </span>
      <b>Reverse proxy</b>
      <span className="block" data-alan="rp">
        <RpHucre a={a} k={k} />
      </span>
      <b>RP isteği</b>
      <span className="block" data-alan="rpIstek">
        <RpIstekHucre a={a} k={k} />
      </span>
      {np.durum !== 'uygulanamaz' && (
        <>
          <b>Non-PROD karşılığı</b>
          <span className="flex flex-wrap gap-x-3 gap-y-0.5" data-alan="np">
            {np.durum === 'eslenemedi' ? (
              <span
                style={{ color: SOLUK }}
                title="Namespace kökü ve uygulama adıyla non-PROD'da SPA bulunamadı. Ad farklı olabilir: non-PROD'da yok DENMEZ."
              >
                eşlenemedi
              </span>
            ) : (
              np.satirlar.map((x) => {
                const n = nginxKarari(
                  baglar.get(anahtar(x)) || SATIR_YOK,
                  x.env,
                  servis,
                  ozetAnahtari(x.namespace, x.application)
                );
                return (
                  <span key={anahtar(x)} data-np-ortam={x.env || ''} title={x.namespace}>
                    <b>{String(x.env || '?').toUpperCase()}</b>{' '}
                    {n.tek ? <KararMetni k={n.tek} /> : n.csv}
                  </span>
                );
              })
            )}
          </span>
        </>
      )}
      {oz.durum === 'satir' &&
        nedenler(oz.satir).map((x) => (
          <Fragment key={x.baslik}>
            <b>{x.baslik}</b>
            <span data-neden={x.baslik}>{x.cumle}</span>
          </Fragment>
        ))}
    </div>
  );
}

/**
 * İstek (7g): YALNIZ OpenShift router route metriği (Thanos / Prometheus; 2026-12-08 kullanıcı kararı). Dynatrace
 * yedeği yok, kaynak etiketi yazılmaz; route düzeyi karar veremezse ölçülemedi (spaIntranetEnvanterSaf
 * ocpIstekKarari yalnizOpenShift).
 */
function IstekYediHucre({ k }: Readonly<{ k: IstekKarari }>) {
  return (
    <Hucre ipucu={k.ipucu}>
      <span className="tabular-nums" data-testid="istek-7g">
        <KararMetni k={{ ...k, ipucu: '' }} />
      </span>
    </Hucre>
  );
}

/** Route envanteri trafik hücresi (Trafik Durumu / İstek / Bağlantı). */
function EnvTrafikHucre({ k, testId }: Readonly<{ k: Karar; testId: string }>) {
  return (
    <Hucre ipucu={k.ipucu}>
      <span className="tabular-nums" data-testid={testId}>
        <KararMetni k={{ ...k, ipucu: '' }} />
      </span>
    </Hucre>
  );
}

/** RVP location satırları: yol (ortamı farklı / bilinmiyorsa ortamıyla) + o location'ın isteği. */
function RvpYerler({ yerler }: Readonly<{ yerler: readonly RvpYer[] }>) {
  return (
    <>
      {yerler.map((y) => (
        <span
          key={`${y.yer}|${y.ortam}`}
          className="block pl-2 text-[11px]"
          data-testid="rvp-yer"
          title={y.istek.ipucu}
        >
          <code style={{ color: 'var(--text-secondary)' }}>{y.yer}</code>
          {y.ortamDisi ? ` (${y.ortamDisi})` : ''} <KararMetni k={{ ...y.istek, ipucu: '' }} />
        </span>
      ))}
    </>
  );
}

/**
 * RVP Durumu (2026-12-08): uygulamanın tanımlı olduğu her internet reverse proxy servisi (okunur adla) ve o
 * servisin isteği; tanımlı değil / ölçülemedi / kapsam dışı tek karar (spaUygulamaPaketSaf rvpDurumu).
 */
function RvpHucre({ a, k }: Readonly<{ a: NgSpaApp; k?: NgSpaRpKapsam | null }>) {
  const r = rvpDurumu(a, a.rp === 'olculemedi' || a.rp === 'kapsam-disi' ? rpNedenMetni(a, k) : '');
  return (
    <span className="flex flex-col gap-0.5" data-testid="rvp" data-rp={a.rp}>
      {r.servisler.map((x) => (
        <span
          key={x.anahtar}
          className="whitespace-nowrap"
          data-servis={x.anahtar}
          title={`${x.anahtar}
${x.istek.ipucu}`}
        >
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {x.ad}
          </span>{' '}
          <KararMetni k={{ ...x.istek, ipucu: '' }} />
          <RvpYerler yerler={x.yerler} />
        </span>
      ))}
      {r.adsiz > 0 && (
        <span className="whitespace-nowrap text-[10px]" style={{ color: SOLUK }}>
          + {r.adsiz} tanımın servis adı çözülemedi
        </span>
      )}
      {r.tek && <KararMetni k={r.tek} />}
      <RvpYerler yerler={r.adsizYerler} />
    </span>
  );
}

/**
 * Eşitle (2026-12-08, kullanıcı: "Eşitle butonuna bastığım an Nginx sunucularında paket OpenShift'tekiyle birebir aynı
 * olsun; uygulama OpenShift'tekinden farklıysa ya da sunucular kendi arasında farklıysa"). Düğme yalnız Admin'e ve yalnız
 * fark varken (spaUygulamaPaketSaf esitleDurumu: filoda birden çok sürüm / eksik sunucu / OpenShift farkı; taze ölçümle;
 * bayat döküm ya da okunamayan özet "ölçülemedi", fark yok DENMEZ). Plan + "PROD" onayı Nginx filoları ile aynı akış
 * (EsitleDugmesi). Admin olmayan "fark var" görür. Tıklama satırı açmaz.
 */
function EsitleHucre({ oz, ortam }: Readonly<{ oz: OzetBagi; ortam: string | null }>) {
  const yonetici = useYonetici();
  const d = esitleDurumu(oz, ortam);
  switch (d.tur) {
    case 'yukleniyor':
      return <span style={{ color: SOLUK }}>…</span>;
    case 'olculemedi':
      return (
        <Rozet ton="uyari" olcum testId="esitle-olculemedi" ipucu={d.ipucu}>
          ölçülemedi
        </Rozet>
      );
    case 'kapsam-disi':
      return (
        <span style={{ color: SOLUK }} title="Eşitleme yalnız PROD Nginx filolarında yapılır.">
          kapsam dışı
        </span>
      );
    case 'gerekmiyor':
      return (
        <span
          style={{ color: SOLUK }}
          data-testid="esitle-yok"
          title="Eşitleme gerekmiyor: Nginx sunucularındaki paket kendi arasında ve OpenShift ile farklı değil."
        >
          —
        </span>
      );
  }
  if (!yonetici) {
    return (
      <Rozet ton="uyari" testId="esitle-fark" ipucu="Eşitleme yalnız Admin tarafından başlatılır.">
        fark var
      </Rozet>
    );
  }
  return (
    // Düğme ve açtığı pencere satır tıklamasını tetiklemesin (pencere React ağacında satırın içinde).
    <span
      data-alan="esitle"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      role="presentation"
    >
      <EsitleDugmesi satir={oz.durum === 'satir' ? oz.satir : null} />
    </span>
  );
}

/**
 * Sürüm hücresi (P4a): Nginx sürümü / OpenShift sürümü yan yana ve açık hüküm rozeti (aynı / farklı /
 * karşılaştırılamadı); iki taraf aynı karar ise (kapsam dışı, ölçülemedi) bir kez yazılır.
 */
function SurumHucre({ s }: Readonly<{ s: SurumKarsilastirma }>) {
  return (
    <span
      className="flex flex-wrap items-center gap-1 whitespace-nowrap tabular-nums"
      data-testid="surum"
    >
      {s.nginx === s.ocp ? (
        <span data-testid="surum-ikisi" title={s.nginx.ipucu || undefined}>
          <KararMetni k={{ ...s.nginx, ipucu: '' }} />
        </span>
      ) : (
        <>
          <span data-testid="surum-nginx" title={s.nginx.ipucu || undefined}>
            <KararMetni k={{ ...s.nginx, ipucu: '' }} />
          </span>
          <span style={{ color: MUTED }}>/</span>
          <span data-testid="surum-ocp" title={s.ocp.ipucu || undefined}>
            <KararMetni k={{ ...s.ocp, ipucu: '' }} />
          </span>
        </>
      )}
      {s.hukum && <KararMetni k={s.hukum} testId="surum-hukum" />}
    </span>
  );
}

/** Ekip (Q4): grup adları kaynağıyla, "namespace sahibi" işaretli; okunamadı ile bilinmiyor ayrı. */
function EkipHucre({ oz }: Readonly<{ oz: OzetBagi }>) {
  if (oz.durum === 'yukleniyor') {
    return <span style={{ color: SOLUK }}>…</span>;
  }
  const e = oz.durum === 'satir' ? oz.satir.ekip : null;
  if (!e) {
    return (
      <Rozet
        ton="uyari"
        olcum
        ipucu={
          oz.durum === 'hata'
            ? `SPA özeti okunamadı: ${oz.sebep}`
            : 'Sorumlu ekip okunamadı (uygulama SPA özetinde yok ya da sunucu yanıtı eski).'
        }
      >
        ölçülemedi
      </Rozet>
    );
  }
  return (
    <span className="block max-w-[16rem]" data-testid="ekip" data-durum={e.durum}>
      <EkipListesi
        groups={e.gruplar}
        kaynaklar={e.kaynaklar}
        okunamadi={e.durum === 'okunamadi'}
        okunamadiIpucu={e.sebep ? `Sahiplik okunamadı: ${e.sebep}` : undefined}
      />
    </span>
  );
}

// ── KOLON DÜZENİ (2026-10-03; 2026-12-04 I34) ──────────────────────────────────────────
// Başlık VE satır AYNI listeden (görünür kolonlar) çizilir: sıra, colSpan ve hücre sayısı
// tek kaynaktan; gizlenen kolon ikisinden birlikte düşer.
// 2026-12-08 (kullanıcı: "Uygulamalar bölümündeki karmaşıklığa artık bir son verelim"): Namespace | Uygulama | Ortam |
// Ağ | İstek (7g) | Sürüm (Nginx / OpenShift) | Ekip | RVP Durumu | Eşitle. Route, Nginx ve Sorun kolonları kalktı
// (route envanteri, Nginx servis eşitliği ve sorun nedenleri satır açılımında; Sorun süzgeci yerinde). Eski kayıtlı
// görünümdeki bilinmeyen kolon atlanır (gorunumOku).
// 2026-12-08 (kullanıcı: route_inventory job'ının traffic_status / traffic_req_total / traffic_conn_total kolonları "ek
// kolon olarak"): İstek (7g)'den sonra Trafik Durumu | Trafik İstek | Trafik Bağlantı (gizlenebilir).
// 2026-12-08 (kullanıcı: "her bir uygulama satırında no_cache_js_files ve cors değişkenleri var mı"): RVP Durumu'ndan
// sonra CORS | NO_CACHE (gizlenebilir; Nginx filoları sekmeleriyle aynı ölçüm).
type KolonId =
  | 'namespace'
  | 'uygulama'
  | 'ortam'
  | 'ag'
  | 'istek'
  | 'trafikDurum'
  | 'trafikIstek'
  | 'trafikBaglanti'
  | 'surum'
  | 'ekip'
  | 'rvp'
  | 'cors'
  | 'noCache'
  | 'esitle';
interface KolonTanim {
  id: KolonId;
  baslik: string;
  /** Başlığın altındaki küçük satır (birleşik hücrenin ikinci bilgisi). */
  alt?: string;
  ipucu?: string;
  /** Sayısal: sağa yaslı, tabular rakam. */
  sag?: boolean;
  /** "Kolonlar" menüsünden gizlenebilir (varsayılan GÖRÜNÜR). */
  gizlenebilir?: boolean;
}
const KOLONLAR: readonly KolonTanim[] = [
  {
    id: 'namespace',
    baslik: 'Namespace',
    ipucu: "OpenShift namespace'i. Satıra tıklayınca ayrıntı açılır."
  },
  {
    id: 'uygulama',
    baslik: 'Uygulama',
    ipucu:
      "Uygulama adı (pod adı değil). Satıra tıklayınca adresler, cluster'lar, route envanteri, reverse proxy ayrıntısı, Dynatrace isteği, non-PROD karşılığı ve hükümlerin nedenleri açılır. Rozetlerde kesik çerçeve = ölçülemedi (yok / tanımsız değil)."
  },
  {
    id: 'ortam',
    baslik: 'Ortam',
    ipucu: 'Namespace ekinden (-dev / -test / -qa / -edu / -prod).'
  },
  {
    id: 'ag',
    baslik: 'Ağ',
    ipucu:
      'Internet ya da Intranet. networkDomain anahtarından; yoksa route TLS tipinden (passthrough → internet, reencrypt → intranet). Belirlenemeyen "—" (internet ya da intranet sayılmaz).'
  },
  {
    id: 'istek',
    baslik: 'İstek (7g)',
    sag: true,
    gizlenebilir: true,
    ipucu:
      'Son 7 gün, yalnız OpenShift router route metriği (Thanos / Prometheus; uygulamanın tüm uzun route’ları, PROD). Route düzeyi karar veremezse ölçülemedi; ölçülemedi "0" değildir.'
  },
  {
    id: 'trafikDurum',
    baslik: 'Trafik Durumu',
    alt: 'route envanteri',
    gizlenebilir: true,
    ipucu:
      "Route envanterinin traffic_status'u (route_inventory job'ı): uygulamanın route'larından biri ACTIVE ise ACTIVE, hepsi IDLE ise IDLE. Ölçülmeyen route varken \"IDLE\" denmez (IDLE kısmi). Pencere ipucunda."
  },
  {
    id: 'trafikIstek',
    baslik: 'Trafik İstek',
    alt: 'route envanteri',
    sag: true,
    gizlenebilir: true,
    ipucu:
      "Route envanterinin traffic_req_total'ı: uygulamanın route'larının toplamı (her route kendi cluster'ında). Ölçülmeyen route varken \"≥ N\" (alt sınır)."
  },
  {
    id: 'trafikBaglanti',
    baslik: 'Trafik Bağlantı',
    alt: 'route envanteri',
    sag: true,
    gizlenebilir: true,
    ipucu:
      "Route envanterinin traffic_conn_total'ı: uygulamanın route'larının toplamı. Passthrough route'ta yalnız bağlantı sayılır (HTTP isteği görülmez)."
  },
  {
    id: 'surum',
    baslik: 'Sürüm',
    alt: 'Nginx / OpenShift',
    ipucu:
      "Nginx'teki paket sürümü ile OpenShift'teki sürüm (PROD imaj etiketi) yan yana ve açık hüküm: aynı / farklı. Nginx dökümü bayatsa son bilinen sürüm \"(bayat)\" ekiyle, hüküm verilmez. Yalnız PROD'da okunur; PROD dışı kapsam dışı."
  },
  {
    id: 'ekip',
    baslik: 'Ekip',
    gizlenebilir: true,
    ipucu:
      'Sorumlu ekip: uygulamanın sahibi; bulunamazsa namespace sahibi (işaretli). Okunamadı ile bilinmiyor ayrı.'
  },
  {
    id: 'rvp',
    baslik: 'RVP Durumu',
    ipucu:
      'Uygulamanın tanımlı olduğu internet reverse proxy servis(ler)i ve her servisin son 7 gündeki isteği (RP access log). Yalnız internet SPA; intranet "—".'
  },
  {
    id: 'cors',
    baslik: 'CORS',
    gizlenebilir: true,
    ipucu:
      'Uygulamanın Nginx CORS map\'i: izinli origin sayısı, tüm originler (*) ya da yok. Yeni PROD Nginx filolarındaki tanımdan (Nginx filoları › Internet / Intranet ile aynı ölçüm); birden çok serviste farklıysa servis başına. Tanımı olmayan ya da PROD dışı "—" ("yok" demek değil).'
  },
  {
    id: 'noCache',
    baslik: 'NO_CACHE',
    alt: 'NO_CACHE_JS_FILES',
    gizlenebilir: true,
    ipucu:
      'Uygulamanın NO_CACHE_JS_FILES değişkeni: var (önbelleğe alınmayan JS dosyaları ipucunda) ya da yok. Yeni PROD Nginx filolarındaki tanımdan; birden çok serviste farklıysa servis başına. Tanımı olmayan ya da PROD dışı "—" ("yok" demek değil).'
  },
  {
    id: 'esitle',
    baslik: 'Eşitle',
    ipucu:
      "Nginx sunucularındaki paket kendi arasında ya da OpenShift'tekinden farklıysa (yalnız PROD, taze ölçüm): düğme paketi OpenShift'teki sürümle birebir aynı yapar (plan, ardından PROD onayı). Yalnız Admin başlatır."
  }
];
const KOLON = Object.fromEntries(KOLONLAR.map((k) => [k.id, k])) as Record<KolonId, KolonTanim>;
const GIZLENEBILIR: KolonId[] = KOLONLAR.filter((k) => k.gizlenebilir).map((k) => k.id);
/** İlk kolon (Namespace) yapışkan (yatay kaydırmada), sayısal kolonlar sağa yaslı. */
const kolonSinifi = (id: KolonId) =>
  [id === 'namespace' ? 'ng-yapiskan' : '', KOLON[id].sag ? 'ng-sag' : '']
    .filter(Boolean)
    .join(' ') || undefined;
/** Artan genişliği alan TEK kolon: son görünür kolon (Eşitle). Ötekiler içerik kadar. */
const esneyenKolon = (gorunur: readonly KolonId[]): KolonId | undefined =>
  gorunur[gorunur.length - 1];

/** Satırın hücrelerinin girdileri (memo'lu satır: hepsi SABİT referans). */
interface SatirGirdisi {
  a: NgSpaApp;
  acik: boolean;
  oz: OzetBagi;
  istek: IstekKarari;
  k?: NgSpaRpKapsam | null;
  /** CORS / NO_CACHE kararları (SABİT referans: servis envanteri gelene kadar aynı nesne). */
  ayar: NginxAyarlari;
}

/** Satırın CORS ve NO_CACHE_JS_FILES kararları. */
interface NginxAyarlari {
  cors: NginxKarari;
  noCache: NginxKarari;
}

/** CORS / NO_CACHE hücresi: tek karar ya da servis başına (servisler arasında farklıysa). */
function AyarHucre({ n, testId }: Readonly<{ n: NginxKarari; testId: string }>) {
  return (
    <span className="flex flex-col gap-0.5" data-testid={testId}>
      {n.servisler.map((x) => (
        <span
          key={x.ad}
          className="whitespace-nowrap"
          data-servis={x.ad}
          title={x.k.ipucu || undefined}
        >
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {x.ad}
          </span>{' '}
          <KararMetni k={{ ...x.k, ipucu: '' }} />
        </span>
      ))}
      {n.tek && <KararMetni k={n.tek} />}
    </span>
  );
}

function hucreIcerigi(id: KolonId, g: SatirGirdisi): ReactNode {
  const { a, oz } = g;
  switch (id) {
    case 'namespace':
      return <NamespaceHucre a={a} />;
    case 'uygulama':
      return <UygulamaHucre a={a} acik={g.acik} />;
    case 'ortam':
      return (
        <span
          className="text-[11px] uppercase"
          data-testid="ortam"
          title={a.env ? undefined : "Namespace'ten ortam çıkmıyor"}
          style={{ color: a.env ? 'var(--text-primary)' : SOLUK }}
        >
          {a.env || '—'}
        </span>
      );
    case 'ag':
      return <AgHucre a={a} />;
    case 'istek':
      return <IstekYediHucre k={g.istek} />;
    case 'trafikDurum':
      return <EnvTrafikHucre k={envTrafikKarari(oz).durum} testId="trafik-durum" />;
    case 'trafikIstek':
      return <EnvTrafikHucre k={envTrafikKarari(oz).istek} testId="trafik-istek" />;
    case 'trafikBaglanti':
      return <EnvTrafikHucre k={envTrafikKarari(oz).baglanti} testId="trafik-baglanti" />;
    case 'surum':
      return <SurumHucre s={surumKarsilastirmasi(oz, a.env)} />;
    case 'ekip':
      return <EkipHucre oz={oz} />;
    case 'rvp':
      return <RvpHucre a={a} k={g.k} />;
    case 'cors':
      return <AyarHucre n={g.ayar.cors} testId="cors" />;
    case 'noCache':
      return <AyarHucre n={g.ayar.noCache} testId="no-cache" />;
    case 'esitle':
      return <EsitleHucre oz={oz} ortam={a.env} />;
  }
}

// ── GÖRÜNÜM TERCİHİ: yoğunluk + gizli kolonlar ─────────────────────────────────────────
// Yalnız BU tarayıcının görünüm tercihi (paylaşılan durum değil). Okunamazsa ya da bozuksa
// VARSAYILAN: Sıkı, tüm kolonlar görünür. Erişim try/catch içinde: gizli pencere ya da
// engelli site verisinde localStorage hata atabilir; ekran yine çizilir. Eski kayıttaki
// bilinmeyen (kaldırılan) kolon kimlikleri atlanır.
type Yogunluk = 'siki' | 'rahat';
interface Gorunum {
  yogunluk: Yogunluk;
  gizli: KolonId[];
}
const GORUNUM_ANAHTARI = 'nginx-hub:spa-kesfi:gorunum';
/**
 * Kayıt sürümü. 2026-12-04 öncesi kayıtta (sürümsüz) `istek` Dynatrace "Uygulama isteği" kolonuydu; aynı kimlik artık
 * ana "İstek (7g)" kolonu. Eski kayıttaki `istek` ANLAMI DEĞİŞTİĞİ için atlanır (Dynatrace kolonunu gizleyen kullanıcı
 * yeni kolonu sessizce gizli görmesin); öteki bilinen kolonlar ve yoğunluk korunur.
 */
const GORUNUM_SURUMU = 2;
const ANLAMI_DEGISEN: readonly KolonId[] = ['istek'];
const VARSAYILAN_GORUNUM: Gorunum = { yogunluk: 'siki', gizli: [] };
function gorunumOku(): Gorunum {
  try {
    const ham = globalThis.localStorage.getItem(GORUNUM_ANAHTARI);
    if (!ham) {
      return VARSAYILAN_GORUNUM;
    }
    const o = JSON.parse(ham) as { yogunluk?: unknown; gizli?: unknown; surum?: unknown } | null;
    const gizli: unknown[] = Array.isArray(o?.gizli) ? o.gizli : [];
    const eski = o?.surum !== GORUNUM_SURUMU;
    return {
      yogunluk: o?.yogunluk === 'rahat' ? 'rahat' : 'siki',
      // Yalnız GİZLENEBİLİR kolonlar: bozuk/eski kayıt zorunlu kolonu gizleyemez.
      gizli: GIZLENEBILIR.filter(
        (id) => gizli.includes(id) && !(eski && ANLAMI_DEGISEN.includes(id))
      )
    };
  } catch {
    return VARSAYILAN_GORUNUM;
  }
}
function gorunumYaz(g: Gorunum) {
  try {
    globalThis.localStorage.setItem(
      GORUNUM_ANAHTARI,
      JSON.stringify({ ...g, surum: GORUNUM_SURUMU })
    );
  } catch {
    // Yazılamazsa tercih yalnız bu sayfa açıkken geçerli kalır.
  }
}

// ORTAM SUZGECI (kullanici, 2026-11-11: "Prod QA Test gibi sadece o ortamda olan uygulamalari
// goruntulemek istiyorum"). Ortam namespace ekinden (-dev/-test/-qa/-edu/-prod) gelir; eki olmayan
// satir 'belirsiz' kovasindadir, gizlenmez. Secim bu tarayicida hatirlanir (gorunum kurali).
// Diger suzgeclerin sayilari SECILI ORTAMA gore hesaplanir.
const ORTAM_SIRASI = ['prod', 'qa', 'test', 'dev', 'edu'] as const;
const ORTAM_ETIKET: Record<string, string> = {
  prod: 'Prod',
  qa: 'QA',
  test: 'Test',
  dev: 'Dev',
  edu: 'Edu',
  belirsiz: 'Belirsiz'
};
const ortamOf = (a: NgSpaApp) => {
  const e = String(a.env || '').toLowerCase();
  return e && e in ORTAM_ETIKET ? e : 'belirsiz';
};
const ORTAM_ANAHTARI = 'nginx-hub:spa-kesfi:ortam';
function ortamOku(): string {
  try {
    const v = globalThis.localStorage.getItem(ORTAM_ANAHTARI) || 'tumu';
    return v === 'tumu' || v in ORTAM_ETIKET ? v : 'tumu';
  } catch {
    return 'tumu';
  }
}
function ortamYaz(v: string) {
  try {
    globalThis.localStorage.setItem(ORTAM_ANAHTARI, v);
  } catch {
    // Yazilamazsa secim yalniz bu sayfa acikken gecerli kalir.
  }
}

/** Liste görünümü: SPA'lar (varsayılan) ya da SPA olup olmadığı ölçülemeyenler. SPA olmayan listelenmez. */
type SpaSecim = 'evet' | 'bilinmiyor';
type AgSecim = 'tumu' | AgSinif;
type AtilSecim = 'tumu' | 'sifir' | 'olculemedi';

const sayac = <K extends string>(apps: NgSpaApp[], f: (a: NgSpaApp) => K) =>
  apps.reduce<Record<string, number>>((m, a) => {
    const k = f(a);
    m[k] = (m[k] || 0) + 1;
    return m;
  }, {});

const anahtar = (a: NgSpaApp) => `${a.namespace}|${a.application}`;
/** İstek (7g) yalnız OpenShift route metriğinden (Dynatrace yedeği yok; 2026-12-08). */
const YALNIZ_OPENSHIFT = { yalnizOpenShift: true } as const;
/** Özette satırı olmayan uygulamanın bağlantısı (sabit nesne: memo'lu satır gereksiz çizilmez). */
const SATIR_YOK: OzetBagi = { durum: 'satir-yok' };

interface SpaSatirProps extends SatirGirdisi {
  /** SABIT referans (useCallback): degisirse memo her satiri yeniden cizer. */
  onSec: (key: string) => void;
  surum: number;
  tabloHesap?: string;
  onYenile: () => void;
  /** Zebra: tablodaki sıranın tek/çift oluşu (yalnız süzgeç değişince değişir). */
  cizgili: boolean;
  /** Görünür kolonlar — SABIT referans (useMemo); yalnız kolon menüsünde değişir. */
  gorunur: readonly KolonId[];
  /** Açılım için (SABİT referanslar): servis envanteri, non-PROD indeksi, özet bağları, sunucu açma. */
  servis: ServisDurumu;
  npIndeks: ReadonlyMap<string, readonly NgSpaApp[]>;
  baglar: ReadonlyMap<string, OzetBagi>;
  onOpen?: SunucuAc;
}

/**
 * TEK UYGULAMA SATIRI — React.memo (doğrulama bulgusu, 2026-10-01): seçili satır state'i üst
 * bileşende; satırlar memo'suzken her tıklama 10 bin satırın tüm hücrelerini (ipucu dizgeleri
 * dahil) yeniden hesaplıyordu (jsdom: tık başına 300-400 ms). Props'lar tıklamada yalnız
 * açılan/kapanan iki satır için değişir (acik); onSec/onYenile/gorunur sabit, a, k, oz, istek ve
 * nginx veri yüklenene kadar aynı nesne. Yoğunluk tablo özniteliğinde (CSS): satırlar yeniden çizilmez.
 */
const SpaSatir = memo(function SpaSatir({
  a,
  acik,
  oz,
  istek,
  k,
  ayar,
  onSec,
  surum,
  tabloHesap,
  onYenile,
  cizgili,
  gorunur,
  servis,
  npIndeks,
  baglar,
  onOpen
}: SpaSatirProps) {
  const g: SatirGirdisi = { a, acik, oz, istek, k, ayar };
  return (
    <Fragment>
      <tr
        className={`ng-satir cursor-pointer${cizgili ? ' ng-cizgili' : ''}${acik ? ' ng-secili' : ''}`}
        onClick={() => onSec(anahtar(a))}
      >
        {gorunur.map((id) => (
          <td key={id} data-kolon={id} className={kolonSinifi(id)}>
            {hucreIcerigi(id, g)}
          </td>
        ))}
      </tr>
      {acik && (
        <tr className="ng-ayrinti">
          <td colSpan={gorunur.length}>
            <div className="ng-ayrinti-ic">
              <OzetAyrinti
                a={a}
                oz={oz}
                k={k}
                servis={servis}
                npIndeks={npIndeks}
                baglar={baglar}
              />
              <UygulamaAyrinti a={a} />
              <RpAyrinti
                a={a}
                k={k}
                surum={surum}
                tabloHesap={tabloHesap}
                onYenile={onYenile}
                onOpen={onOpen}
              />
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
});

/** Tek satırlı başlık: her kolon kendi başlığı (gruplu üst başlık 2026-12-04'te reverse proxy ile kalktı). */
function TabloBasligi({ gorunur }: Readonly<{ gorunur: readonly KolonId[] }>) {
  return (
    <thead>
      <tr>
        {gorunur.map((id) => {
          const kol = KOLON[id];
          return (
            <th
              key={kol.id}
              scope="col"
              data-kolon={kol.id}
              title={kol.ipucu}
              className={kolonSinifi(kol.id)}
            >
              {kol.baslik}
              {kol.alt && <span className="ng-baslik-alt">{kol.alt}</span>}
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

/** Satır yoğunluğu: Sıkı (varsayılan) / Rahat. */
function YogunlukSecimi({
  deger,
  onDegis
}: Readonly<{ deger: Yogunluk; onDegis: (y: Yogunluk) => void }>) {
  return (
    <div
      role="group"
      aria-label="Satır yoğunluğu"
      className="flex rounded-lg border overflow-hidden text-xs"
      style={{ borderColor: 'var(--border)' }}
    >
      {(['siki', 'rahat'] as const).map((y) => (
        <button
          key={y}
          type="button"
          aria-pressed={deger === y}
          onClick={() => onDegis(y)}
          className="px-2.5 py-1.5"
          title={y === 'siki' ? 'Sıkı: ekrana daha çok satır sığar' : 'Rahat: hücreler daha geniş'}
          style={
            deger === y
              ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontWeight: 600 }
              : { color: SOLUK }
          }
        >
          {y === 'siki' ? 'Sıkı' : 'Rahat'}
        </button>
      ))}
    </div>
  );
}

/**
 * "Kolonlar" menüsü: İstek (7g) / Ekip gizlenebilir. Klavye: düğme Enter/Space ile açılır, Tab onay
 * kutularına geçer, Esc kapatıp odağı düğmeye döndürür; dışarı tıklamak kapatır.
 */
function KolonMenusu({
  gizli,
  onDegis
}: Readonly<{
  gizli: readonly KolonId[];
  onDegis: (gizli: KolonId[]) => void;
}>) {
  const [acik, setAcik] = useState(false);
  const kapRef = useRef<HTMLDivElement>(null);
  const dugmeRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!acik) {
      return;
    }
    const disari = (e: MouseEvent) => {
      if (kapRef.current && !kapRef.current.contains(e.target as Node)) {
        setAcik(false);
      }
    };
    const tus = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') {
        return;
      }
      setAcik(false);
      dugmeRef.current?.focus();
    };
    document.addEventListener('mousedown', disari);
    document.addEventListener('keydown', tus);
    return () => {
      document.removeEventListener('mousedown', disari);
      document.removeEventListener('keydown', tus);
    };
  }, [acik]);
  return (
    <div ref={kapRef} className="relative">
      <button
        ref={dugmeRef}
        type="button"
        aria-expanded={acik}
        aria-controls={panelId}
        onClick={() => setAcik((v) => !v)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg"
        style={{ borderColor: 'var(--border)' }}
        title="İstek (7g) ve Ekip kolonlarını gizle / göster"
      >
        <ViewColumnsIcon className="w-3.5 h-3.5" aria-hidden="true" /> Kolonlar
        {gizli.length ? ` (${gizli.length} gizli)` : ''}
      </button>
      {acik && (
        <div
          id={panelId}
          role="group"
          aria-label="Gösterilecek kolonlar"
          className="absolute right-0 z-20 mt-1 w-56 rounded-lg border p-2 space-y-1 text-xs shadow-md"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
        >
          {GIZLENEBILIR.map((id) => (
            <label key={id} className="flex items-center gap-2 px-1 py-0.5 cursor-pointer">
              <input
                type="checkbox"
                checked={!gizli.includes(id)}
                onChange={(e) =>
                  onDegis(
                    GIZLENEBILIR.filter((x) => (x === id ? !e.target.checked : gizli.includes(x)))
                  )
                }
              />
              {KOLON[id].baslik}
            </label>
          ))}
          <div className="pt-1 text-[10px]" style={{ color: SOLUK }}>
            Namespace, Uygulama, Ortam, Ağ, Sürüm, RVP Durumu ve Eşitle kolonları her zaman görünür.
          </div>
        </div>
      )}
    </div>
  );
}

// ── CSV (2026-12-04) ──────────────────────────────────────────────────────────────────────
// Önce tablonun sütunları (aynı sırada; 2026-12-08 düzeni), sonra satır açılımındaki ayrıntılar (eski CSV'nin sütunları). Ölçülemeyen
// hiçbir hücre düz 0 yazmaz: karar metni ya da kod ("ölçülemedi", "0 (3 gün)", "≥ N", "N bağlantı", "kapsam-disi").
const CSV_BASLIK = [
  'namespace',
  'uygulama',
  'ortam',
  'ag_sinifi',
  'istek_7g',
  'trafik_durumu',
  'trafik_istek',
  'trafik_baglanti',
  'nginx_surumu',
  'openshift_surumu',
  'surum_hukmu',
  'ekip',
  'rvp_durumu',
  'cors',
  'no_cache_js_files',
  'esitleme',
  'route_kapsami',
  'nginx',
  'sorunlar',
  'non_prod_karsiligi',
  'spa',
  'kanit',
  'ad_kalibi',
  'dynatrace_istegi',
  'olcum_penceresi_gun',
  'route_tls_agi',
  'ag_envanter',
  'reverse_proxy',
  'rp_servis',
  'rp_yol',
  'rp_host',
  'rp_neden',
  'rp_sorun',
  'rp_istegi',
  'rp_istegi_nedeni',
  'rp_istek_7g',
  'rp_istek_7g_ortam_disi',
  'rp_istek_24s',
  'rp_son_istek',
  'route_envanteri',
  'adresler',
  'clusterlar',
  'not'
] as const;

function csvSatiri(
  a: NgSpaApp,
  bagOf: (x: NgSpaApp) => OzetBagi,
  ist: IstekKarari,
  nginxOf: (x: NgSpaApp) => NginxKarari,
  npIndeks: ReadonlyMap<string, readonly NgSpaApp[]>,
  ayar: NginxAyarlari
): (string | number)[] {
  const oz = bagOf(a);
  const np = npKarsiliklari(a, npIndeks);
  let npMetin = '';
  if (np.durum === 'eslenemedi') {
    npMetin = 'eşlenemedi';
  } else if (np.durum === 'eslesti') {
    npMetin = np.satirlar
      .map((x) => `${String(x.env || '?').toUpperCase()}: ${nginxOf(x).csv}`)
      .join('; ');
  }
  let sorunMetni = 'ölçülemedi';
  let ekip = 'ölçülemedi';
  if (oz.durum === 'satir') {
    sorunMetni = sorunCipleri(oz.satir)
      .map((c) => c.metin)
      .join('; ');
    ekip = ekipMetni(oz.satir.ekip);
  } else if (oz.durum === 'yukleniyor') {
    sorunMetni = '';
    ekip = '';
  }
  let spa = 'bilinmiyor';
  if (a.spa === 'evet') {
    spa = 'evet';
  } else if (a.spa === 'hayir') {
    spa = 'hayır';
  }
  return [
    a.namespace,
    a.application,
    a.env || '',
    // Sinifi olculemeyen 'olculemedi' (internet / intranet DEGIL).
    a.agSinifi?.deger || 'olculemedi',
    // OLCULEMEYEN SATIRA DUZ 0 YAZILMAZ: karar metni ("ölçülemedi", "0 (3 gün)" = yalnız 3 gün ölçüldü, "≥ N").
    ist.metin === '…' ? '' : ist.metin,
    // Route envanteri trafiği: ölçülemeyen 'olculemedi', alt sınır '>=N' (0 uydurulmaz).
    ...envTrafikKarari(oz).csv,
    ...surumKarsilastirmasi(oz, a.env).csv,
    ekip,
    rvpDurumu(a).csv,
    // CORS / NO_CACHE: tanımı olmayan ya da PROD dışı '—' (yok DEGIL), ölçülemeyen 'ölçülemedi'.
    ayar.cors.csv === '…' ? '' : ayar.cors.csv,
    ayar.noCache.csv === '…' ? '' : ayar.noCache.csv,
    // Eşitle sütunu: fark olan filolar (taze ölçüm); fark yoksa boş; ölçülemeyen kod.
    esitleCsv(esitleDurumu(oz, a.env)),
    routeKapsami(a).metin,
    nginxOf(a).csv,
    sorunMetni,
    npMetin,
    spa,
    a.signals.join(' ') + (a.weakEvidence ? ' (zayıf kanıt)' : ''),
    a.patternMiss ? 'uymuyor (SPA)' : a.pattern,
    // Dynatrace: olculmeyen satira 0 yazilmaz (durum kodu).
    a.istek === 'var' || a.istek === 'yok' ? (a.reqShown ?? '') : a.istek,
    a.usage?.windowDays ?? '',
    a.ag,
    a.agEnvanter,
    a.rp,
    (a.rpServis || []).join(' + '),
    (a.rpYol || []).join(' '),
    a.rpHost || '',
    a.rpNeden || '',
    // ORTAM_DISI hangi ortam(lar)la birlikte: "tanimsiz" satirin baska ortamdaki tanimi.
    (a.rpSorun || [])
      .map((x) =>
        x === 'ORTAM_DISI' && a.rpOrtamDisi?.length ? `${x}(${a.rpOrtamDisi.join('+')})` : x
      )
      .join(' '),
    a.rpIstek,
    (a.rpIstekNeden || []).join(' '),
    // Ayni kural: olculmeyen RP istegine 0 yazilmaz (sayi yalniz olculen tanimlardan).
    // K3: rp_istek_7g YALNIZ kendi ortaminin RP tanimlari; baska ortamin RP tanimlarinda
    // gorulen istek AYRI kolonda (bilgi; toplanmaz, rp_istegi kararina girmez).
    a.rpReq7 ?? '',
    a.rpReq7Disi ?? '',
    a.rpReq24 ?? '',
    a.rpSon ? zaman(a.rpSon) : '',
    a.inventory === 'kismen' ? `kısmen (${a.invRoutes}/${a.routeCount})` : a.inventory,
    a.hosts.join(' '),
    a.clusters.join(' '),
    a.notes.join(' | ')
  ];
}

interface Props {
  /** Reverse proxy tanımındaki sunucu adı: Konfigürasyon sekmesinde o yeri açar (Nginx Hub verir). */
  onOpen?: SunucuAc;
}

/** Servis envanterinin ham yüklenme durumu (uygulamalara bağlanmadan önce). */
type ServisVeri =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'hazir'; d: NcServisEnvanter };

export default function NginxSpaDiscovery({ onOpen }: Props = {}) {
  const [data, setData] = useState<NgSpaDiscovery | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [q, setQ] = useState('');
  // SPA GORUNUMU (kullanici, 2026-12-02): liste yalniz SPA'lar; SPA olup olmadigi olculemeyenler ayri
  // sayi + baglantiyla (sessizce dusmez). SPA olmayan route'lu uygulama listelenmez (sayisi sayfa ustundeki
  // veri tazeligi uyarilarinda, SpaVeriTazeligi).
  const [spa, setSpa] = useState<SpaSecim>('evet');
  const [ag, setAg] = useState<AgSecim>('tumu');
  // SERVIS SUZGECI (kullanici, 2026-11-12; 2026-12-04: Nginx servis tanimlari + kendi ortaminin RP servisleri,
  // normalize ad). Birden cok servise tanimli uygulama her servisin altinda gorunur. 'yok' = servisi olmayan ya da
  // bilinmeyen.
  const [servis, setServis] = useState('tumu');
  // ATIL (I24): route istegi olculup 0 olan ile istek olculemeyen ayri.
  const [atil, setAtil] = useState<AtilSecim>('tumu');
  // SORUN (I53): adreste (?sorun=); eski Bulgular derin linkleri (?soru=, ?sorun=) buraya duser.
  const [searchParams, setSearchParams] = useSearchParams();
  const sorun = sorunOku(searchParams);
  const setSorun = (v: SorunSecim) =>
    setSearchParams(
      (p) => {
        const n = sorunYaz(p, v);
        n.set('tab', 'spadiscovery');
        n.set('bolum', 'kesif');
        return n;
      },
      { replace: true }
    );
  const [ortam, setOrtamHam] = useState<string>(ortamOku);
  const setOrtam = (v: string) => {
    setOrtamHam(v);
    ortamYaz(v);
  };
  // AYRINTI: tıklanan satırın altında ayrıntı paneli (tek satır açık). onSec SABİT
  // (useCallback, anahtarı parametre alır): memo'lu satırlar tıklamada yeniden çizilmez.
  const [secili, setSecili] = useState<string | null>(null);
  const onSec = useCallback((key: string) => setSecili((s) => (s === key ? null : key)), []);
  // SUNUCU ACMA: sayfanin islevi her cizimde yeni olabilir; satirlara SABIT bir sarmalayici gider.
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  const sunucuAc = useCallback<SunucuAc>((h, ns, app) => onOpenRef.current?.(h, ns, app), []);
  // TABLO SURUMU: her basarili yuklemede artar; acik ayrinti paneli buna bagli olarak
  // YENIDEN cekilir ("Yenile" sonrasi satir yeni, panel eski hesabi gostermesin).
  const [surum, setSurum] = useState(0);
  // GORUNUM (2026-10-03): yogunluk + gizli kolonlar; ilk deger tarayicidan (yoksa varsayilan),
  // degisiklik olay isleyicisinde yazilir (effect yok).
  const [gorunum, setGorunum] = useState<Gorunum>(gorunumOku);
  const gorunumDegis = (g: Gorunum) => {
    setGorunum(g);
    gorunumYaz(g);
  };
  // SABIT referans: memo'lu satirlar yalniz kolon menusu degisince yeniden cizilir.
  const gorunur = useMemo(
    () => KOLONLAR.map((kol) => kol.id).filter((id) => !gorunum.gizli.includes(id)),
    [gorunum.gizli]
  );

  // HATA GORUNUR: uc nokta 500 ya da ag hatasi verdiginde ekran "bu suzgeclerle satir yok"
  // DEMEZ (dusmanca dogrulama bulgusu - hata "yok" gibi sunuluyordu).
  const [hata, setHata] = useState('');
  // fresh: "Yenile" sunucudaki 60 sn yanit onbellegini atlar.
  const yukle = useCallback(async (fresh = false) => {
    setYukleniyor(true);
    setHata('');
    try {
      const d = await nginxConsoleApi.spaDiscovery(fresh);
      // requireVisible 'error', nginx-console router'i 'message' yazar: ikisi de okunur.
      if (d && d.ok === false) {
        setHata(d.message || (d as { error?: string }).error || 'SPA keşfi okunamadı.');
        setData(null);
      } else {
        setData(d);
        setSurum((n) => n + 1);
      }
    } catch (e: unknown) {
      setHata(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setYukleniyor(false);
    }
  }, []);
  // SPA OZETI (2026-12-02; 2026-12-04 tam satir): Istek (7g), Nginx, Surum, Ekip ve Sorun ayni satirdan. Ozet
  // okunamazsa listenin kendisi yine cizilir; bu sutunlar "olculemedi" + sebep yazar (esit / yok DENMEZ).
  const [ozet, setOzet] = useState<
    | { durum: 'hazir'; harita: Map<string, SpaOzetSatir> }
    | Exclude<OzetBagi, { durum: 'satir' | 'satir-yok' }>
  >({ durum: 'yukleniyor' });
  const ozetYukle = useCallback(async (fresh = false) => {
    setOzet({ durum: 'yukleniyor' });
    try {
      const y = await nginxConsoleApi.spaEnvanterOzeti(fresh);
      if (!y || y.ok === false) {
        setOzet({ durum: 'hata', sebep: y?.message || 'SPA özeti okunamadı.' });
      } else {
        setOzet({ durum: 'hazir', harita: ozetHaritasi(y.satirlar || []) });
      }
    } catch (e: unknown) {
      setOzet({ durum: 'hata', sebep: e instanceof Error ? e.message : String(e) });
    }
  }, []);
  // SERVIS ENVANTERI (P4b): yeni PROD Nginx filolarinda servis basina tanim ve esitlik (Nginx filolari ile ayni
  // uc ve hesap). Okunamazsa Nginx hucresi ozet satirinin hukmune duser ve bant sebebi yazar.
  const [servisVeri, setServisVeri] = useState<ServisVeri>({ durum: 'yukleniyor' });
  const servisYukle = useCallback(async (fresh = false) => {
    setServisVeri({ durum: 'yukleniyor' });
    try {
      const d = await nginxConsoleApi.servisEnvanteri(fresh);
      if (!d || d.ok === false) {
        setServisVeri({ durum: 'hata', sebep: d?.message || 'Servis envanteri okunamadı.' });
      } else {
        setServisVeri({ durum: 'hazir', d });
      }
    } catch (e: unknown) {
      setServisVeri({ durum: 'hata', sebep: e instanceof Error ? e.message : String(e) });
    }
  }, []);
  const yenile = useCallback(() => {
    void yukle(true);
    void ozetYukle(true);
    void servisYukle(true);
  }, [yukle, ozetYukle, servisYukle]);
  useAsyncEffect(async () => {
    await Promise.all([yukle(), ozetYukle(), servisYukle()]);
  }, [yukle, ozetYukle, servisYukle]);

  const tumApps = useMemo(() => data?.apps || [], [data]);
  /** Uygulama -> özet bağlantısı. SABİT nesneler: memo'lu satırlar yalnız özet gelince yeniden çizilir. */
  const baglar = useMemo(() => {
    const m = new Map<string, OzetBagi>();
    for (const a of tumApps) {
      if (ozet.durum !== 'hazir') {
        m.set(anahtar(a), ozet);
        continue;
      }
      const s = ozet.harita.get(ozetAnahtari(a.namespace, a.application));
      m.set(anahtar(a), s ? { durum: 'satir', satir: s } : SATIR_YOK);
    }
    return m;
  }, [tumApps, ozet]);
  const bagOf = useCallback((a: NgSpaApp) => baglar.get(anahtar(a)) || SATIR_YOK, [baglar]);
  /** Servis envanteri -> uygulama başına servis tanımları (yalnız listedeki uygulamalara bağlanır). */
  const servisDurumu = useMemo<ServisDurumu>(() => {
    if (servisVeri.durum !== 'hazir') {
      return servisVeri;
    }
    const anahtarlar = new Set(tumApps.map((a) => ozetAnahtari(a.namespace, a.application)));
    return { durum: 'hazir', harita: servisHaritasi(servisVeri.d, anahtarlar) };
  }, [servisVeri, tumApps]);
  const istekler = useMemo(() => {
    const m = new Map<string, IstekKarari>();
    for (const a of tumApps) {
      m.set(anahtar(a), ocpIstekKarari(bagOf(a), YALNIZ_OPENSHIFT));
    }
    return m;
  }, [tumApps, bagOf]);
  const istekOf = useCallback(
    (a: NgSpaApp) => istekler.get(anahtar(a)) || ocpIstekKarari(bagOf(a), YALNIZ_OPENSHIFT),
    [istekler, bagOf]
  );
  const nginxler = useMemo(() => {
    const m = new Map<string, NginxKarari>();
    for (const a of tumApps) {
      m.set(
        anahtar(a),
        nginxKarari(bagOf(a), a.env, servisDurumu, ozetAnahtari(a.namespace, a.application))
      );
    }
    return m;
  }, [tumApps, bagOf, servisDurumu]);
  const ayarlar = useMemo(() => {
    const m = new Map<string, NginxAyarlari>();
    for (const a of tumApps) {
      const oz = bagOf(a);
      const k = ozetAnahtari(a.namespace, a.application);
      m.set(anahtar(a), {
        cors: nginxAyarKarari('cors', oz, a.env, servisDurumu, k),
        noCache: nginxAyarKarari('noCache', oz, a.env, servisDurumu, k)
      });
    }
    return m;
  }, [tumApps, bagOf, servisDurumu]);
  const ayarOf = useCallback(
    (a: NgSpaApp): NginxAyarlari =>
      ayarlar.get(anahtar(a)) || {
        cors: nginxAyarKarari(
          'cors',
          bagOf(a),
          a.env,
          servisDurumu,
          ozetAnahtari(a.namespace, a.application)
        ),
        noCache: nginxAyarKarari(
          'noCache',
          bagOf(a),
          a.env,
          servisDurumu,
          ozetAnahtari(a.namespace, a.application)
        )
      },
    [ayarlar, bagOf, servisDurumu]
  );
  const nginxOf = useCallback(
    (a: NgSpaApp) =>
      nginxler.get(anahtar(a)) ||
      nginxKarari(bagOf(a), a.env, servisDurumu, ozetAnahtari(a.namespace, a.application)),
    [nginxler, bagOf, servisDurumu]
  );
  const servisleriOf = useCallback(
    (a: NgSpaApp) =>
      servisAdlari(
        a,
        servisDurumu.durum === 'hazir'
          ? servisDurumu.harita.get(ozetAnahtari(a.namespace, a.application)) || []
          : []
      ),
    [servisDurumu]
  );
  /** I13: non-PROD uygulamaların namespace kökü indeksi (PROD satırının açılımı). */
  const npIndeks = useMemo(() => npKarsilikIndeksi(tumApps), [tumApps]);
  /**
   * Seçili ortamın SPA dağılımı: "+N SPA olup olmadığı ölçülemedi" düğmesi ve boş sonuç metni listeyle AYNI
   * ortamı sayar (başka ortamın satırını vaat etmez).
   */
  const spaSay = useMemo(
    () =>
      sayac(ortam === 'tumu' ? tumApps : tumApps.filter((a) => ortamOf(a) === ortam), (a) => a.spa),
    [tumApps, ortam]
  );
  const apps = useMemo(() => tumApps.filter((a) => a.spa === spa), [tumApps, spa]);
  const ortamSay = useMemo(() => sayac(apps, ortamOf), [apps]);
  // Yalniz veride GORULEN ortamlar dugme olur (bos "Edu (0)" gurultu); secili ortam veride
  // yoksa (eski tercih) yine gosterilir ki secim gorunmez kalip listeyi bosaltmasin.
  const ortamlar = useMemo(
    () => [...ORTAM_SIRASI, 'belirsiz'].filter((e) => (ortamSay[e] || 0) > 0 || e === ortam),
    [ortamSay, ortam]
  );
  const ortamApps = useMemo(
    () => (ortam === 'tumu' ? apps : apps.filter((a) => ortamOf(a) === ortam)),
    [apps, ortam]
  );
  /** Ortam ya da SPA görünümü değişince o kümede olmayan servis seçimi düşer. */
  const kumedeTut = (yeni: NgSpaApp[]) => {
    if (
      servis !== 'tumu' &&
      servis !== 'yok' &&
      !yeni.some((a) => servisleriOf(a).includes(servis))
    ) {
      setServis('tumu');
    }
  };
  const ortamSec = (v: string) => {
    setOrtam(v);
    // Baska ortamin servis secimi kalirsa liste sessizce bosalirdi.
    if (v !== 'tumu') {
      kumedeTut(apps.filter((a) => ortamOf(a) === v));
    }
  };
  const spaSec = (v: SpaSecim) => {
    setSpa(v);
    kumedeTut(tumApps.filter((a) => a.spa === v));
  };
  const servisSay = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of ortamApps) {
      const l = servisleriOf(a);
      if (!l.length) {
        m[''] = (m[''] || 0) + 1;
      }
      for (const x of l) {
        m[x] = (m[x] || 0) + 1;
      }
    }
    return m;
  }, [ortamApps, servisleriOf]);
  const servisler = useMemo(
    () =>
      Object.keys(servisSay)
        .filter(Boolean)
        .sort((x, y) => x.localeCompare(y, 'tr')),
    [servisSay]
  );
  const say = useMemo(
    () => ({
      ag: sayac(ortamApps, agSinifOf),
      atil: sayac(ortamApps, (a) => atilDurumu(istekOf(a))),
      sorun: Object.fromEntries(
        [...SORUN_SECENEKLERI.map((o) => o.id), 'olculemedi' as const].map((id) => [
          id,
          ortamApps.filter((a) => sorunaUyar(bagOf(a), id)).length
        ])
      ) as Record<string, number>
    }),
    [ortamApps, istekOf, bagOf]
  );

  const satirlar = useMemo(() => {
    const ara = q.trim().toLowerCase();
    return ortamApps.filter((a) => {
      if (ag !== 'tumu' && agSinifOf(a) !== ag) {
        return false;
      }
      if (
        servis === 'yok'
          ? servisleriOf(a).length > 0
          : servis !== 'tumu' && !servisleriOf(a).includes(servis)
      ) {
        return false;
      }
      if (sorun !== 'tumu' && !sorunaUyar(bagOf(a), sorun)) {
        return false;
      }
      if (atil !== 'tumu' && atilDurumu(istekOf(a)) !== atil) {
        return false;
      }
      if (!ara) {
        return true;
      }
      const b = bagOf(a);
      return (
        a.application.toLowerCase().includes(ara) ||
        a.namespace.toLowerCase().includes(ara) ||
        a.hosts.some((h) => h.toLowerCase().includes(ara)) ||
        a.routes.some((r) => r.toLowerCase().includes(ara)) ||
        (b.durum === 'satir' && ekipMetni(b.satir.ekip).toLowerCase().includes(ara))
      );
    });
  }, [ortamApps, q, ag, servis, sorun, atil, servisleriOf, bagOf, istekOf]);

  const suzgecVar =
    !!q ||
    spa !== 'evet' ||
    ag !== 'tumu' ||
    servis !== 'tumu' ||
    sorun !== 'tumu' ||
    atil !== 'tumu' ||
    ortam !== 'tumu';
  const temizle = () => {
    setOrtam('tumu');
    setQ('');
    setSpa('evet');
    setAg('tumu');
    setServis('tumu');
    setAtil('tumu');
    if (sorun !== 'tumu') {
      setSorun('tumu');
    }
  };

  const csv = useCallback(() => {
    downloadCsv(
      ortam === 'tumu' ? 'spa_uygulamalari' : `spa_uygulamalari_${ortam}`,
      [...CSV_BASLIK],
      satirlar.map((a) => csvSatiri(a, bagOf, istekOf(a), nginxOf, npIndeks, ayarOf(a)))
    );
  }, [satirlar, ortam, bagOf, istekOf, nginxOf, npIndeks, ayarOf]);

  const rs = data?.summary;
  // HICBIR route ESLESMEDI: "SPA yok" DEGIL, "bakamadik". Ilk uretim kosusunda 4532 route'un
  // tamami eslesmesizdi (servis yetkisi) ve ekran yalnizca "0 SPA" diyordu.
  const hepsiEslesmesiz = !!rs && rs.routes > 0 && rs.unmatched === rs.routes;
  const kovalar = Object.entries(rs?.unmatchedReasons || {}).sort((a, b) => b[1] - a[1]);
  const spaOlculemedi = spaSay.bilinmiyor || 0;
  // max-w: kutu genisligi en uzun SECENEGE gore buyumesin; acilan listede secenek tam okunur.
  const SELECT = 'px-2 py-1.5 text-xs border rounded-lg max-w-[13rem]';
  const selStyle = { borderColor: 'var(--border)', background: 'var(--bg-surface)' };
  const sec = (n?: number) => (n == null ? '' : ` (${nf(n)})`);
  // Özetten sayılan seçenekler (Sorun, route isteği yok): özet gelmeden / okunamadan sayı "(0)" DEĞİL. Ölçülemedi
  // seçenekleri kendi sayısını yazar (özet okunamayınca hepsi oraya düşer).
  const ozetSec = (n?: number) =>
    ozet.durum === 'yukleniyor' ? ' (…)' : ozet.durum === 'hata' ? ' (ölçülemedi)' : sec(n || 0);
  const uyari = 'text-[12px] rounded-lg px-3 py-2 border';
  const uyariRenk = { color: 'var(--status-warning)', borderColor: 'var(--status-warning)' };
  const hataRenk = { color: 'var(--status-danger)', borderColor: 'var(--status-danger)' };

  return (
    <div className="space-y-3">
      {hata && (
        <div className={uyari} style={hataRenk}>
          SPA keşfi okunamadı: {hata}
        </div>
      )}

      {data?.tableMissing && (
        <div className={uyari} style={uyariRenk}>
          {data.message}
        </div>
      )}

      {hepsiEslesmesiz && (
        <div className={uyari} style={hataRenk}>
          <b>Hiçbir route bir iş yüküne eşlenemedi</b> — bu “SPA yok” demek DEĞİL, keşif route'ların
          arkasına bakamadı. Sebep: {kovalar.map(([k, v]) => `${k} (${nf(v)})`).join(' · ') || '—'}.
        </div>
      )}

      {/* AG SINIFI OKUNAMADI: sinif route yedegine / olculemedi'ye dustu; gizlenmez. */}
      {data?.agSinifiKaynak?.okunamadi && (
        <div className={uyari} style={uyariRenk} data-testid="ag-sinifi-okunamadi">
          networkDomain okunamadı ({data.agSinifiKaynak.okunamadi}) — Ağ sınıfı
          {data.agSinifiKaynak.kip === 'gecis'
            ? " route TLS tipinden (yedek); route'u olmayanlar ölçülemedi (Diğer)."
            : ' ölçülemedi (Diğer); internet ya da intranet sayılmadı.'}
        </div>
      )}

      {/* SPA OZETI okunamadi: ozetten gelen sutunlar olculemedi yazar; sebep burada da gorunur. */}
      {ozet.durum === 'hata' && (
        <div className={uyari} style={uyariRenk} data-testid="ozet-okunamadi">
          SPA özeti okunamadı: {ozet.sebep} — İstek, Sürüm, Ekip ve Eşitle sütunları ile Sorun ve
          atıl süzgeçlerinin sayıları "ölçülemedi" yazar.
        </div>
      )}
      {servisVeri.durum === 'hata' && (
        <div className={uyari} style={uyariRenk} data-testid="servis-okunamadi">
          Nginx servis envanteri okunamadı: {servisVeri.sebep} — Servis süzgeci ve CSV'nin nginx
          kolonu servis başına eşitlik yerine özetin kurulum hükmünü yazar.
        </div>
      )}

      <div
        role="radiogroup"
        aria-label="Ortam"
        className="flex flex-wrap items-center gap-1 p-1 rounded-lg w-fit"
        style={{ background: 'var(--bg-elevated)' }}
        data-testid="ortam-secimi"
      >
        {['tumu', ...ortamlar].map((e) => {
          const secili = ortam === e;
          const n = e === 'tumu' ? apps.length : ortamSay[e] || 0;
          return (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={secili}
              onClick={() => ortamSec(e)}
              title={
                e === 'belirsiz'
                  ? "Namespace'ten ortam çıkmayan uygulamalar (-dev/-test/-qa/-edu/-prod eki yok)"
                  : e === 'tumu'
                    ? 'Tüm ortamlar'
                    : `Yalnız ${ORTAM_ETIKET[e]} ortamındaki uygulamalar`
              }
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${secili ? 'shadow-sm' : ''}`}
              style={{
                background: secili ? 'var(--bg-surface)' : 'transparent',
                color: secili ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {e === 'tumu' ? 'Tüm ortamlar' : ORTAM_ETIKET[e]}
              <span className="ml-1.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {nf(n)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Uygulama, namespace, adres ya da ekip ara"
            placeholder="uygulama, namespace, adres, ekip"
            className="pl-8 pr-2.5 py-1.5 text-xs border rounded-lg w-56"
            style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <select
          value={ag}
          onChange={(e) => setAg(e.target.value as AgSecim)}
          className={SELECT}
          style={selStyle}
          title="Ağ (networkDomain sınıfı; Özet ile aynı)"
        >
          <option value="tumu">ağ: tümü</option>
          <option value="intranet">
            {AG_ADI.intranet}
            {sec(say.ag.intranet || 0)}
          </option>
          <option value="internet">
            {AG_ADI.internet}
            {sec(say.ag.internet || 0)}
          </option>
          <option value="diger" title="Ağ sınıfı ölçülemedi: internet ya da intranet sayılmaz">
            {AG_ADI.diger}
            {sec(say.ag.diger || 0)}
          </option>
        </select>
        <select
          value={servis}
          onChange={(e) => setServis(e.target.value)}
          className={SELECT}
          style={selStyle}
          title="Servis (Nginx servis tanımları ve kendi ortamının reverse proxy servisleri; ortam eki atılmış ad)"
        >
          <option value="tumu">tüm servisler</option>
          {servisler.map((x) => (
            <option key={x} value={x}>
              {x}
              {sec(servisSay[x])}
            </option>
          ))}
          {/* Secili servis bu ortamda yoksa da secenek kalir (secim gorunmez olup listeyi bosaltmasin). */}
          {servis !== 'tumu' && servis !== 'yok' && !servisler.includes(servis) && (
            <option value={servis}>{servis} (0)</option>
          )}
          <option value="yok">servisi yok ya da bilinmiyor{sec(servisSay[''] || 0)}</option>
        </select>
        <select
          value={sorun}
          onChange={(e) => setSorun(e.target.value as SorunSecim)}
          className={SELECT}
          style={selStyle}
          title="Sorun (SPA özeti; sayılar seçili ortamda)"
        >
          <option value="tumu">sorun: tümü</option>
          {SORUN_SECENEKLERI.map((o) => (
            <option key={o.id} value={o.id} title={o.ipucu}>
              {o.ad}
              {ozetSec(say.sorun[o.id])}
            </option>
          ))}
          {(say.sorun.olculemedi > 0 || sorun === 'olculemedi') && (
            <option value="olculemedi">
              {sorunAdi('olculemedi')}
              {sec(say.sorun.olculemedi)}
            </option>
          )}
          {/* Eski Bulgular bağlantısının kartı (404 riski ...): yalnız seçiliyken listede. */}
          {sorun in ESKI_SORUN_ADI && <option value={sorun}>{sorunAdi(sorun)}</option>}
        </select>
        <select
          value={atil}
          onChange={(e) => setAtil(e.target.value as AtilSecim)}
          className={SELECT}
          style={selStyle}
          title="Atıl (son 7 gün route isteği; ölçülemeyen 0 sayılmaz, Dynatrace servis çağrısı route isteği değildir)"
        >
          <option value="tumu">istek: tümü</option>
          <option value="sifir">route isteği yok (7g, ölçüldü){ozetSec(say.atil.sifir)}</option>
          <option value="olculemedi">
            route isteği ölçülemedi
            {ozet.durum === 'yukleniyor' ? ' (…)' : sec(say.atil.olculemedi || 0)}
          </option>
        </select>
        {suzgecVar && (
          <button
            onClick={temizle}
            className="px-2 py-1.5 text-xs border rounded-lg"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            süzgeçleri temizle
          </button>
        )}
        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {nf(satirlar.length)} {spa === 'evet' ? 'SPA' : 'uygulama'}
        </span>
        {/* SPA OLCULEMEDI AYRI SAYI (kullanici, 2026-12-02): sessizce dusmez; tek tikla listelenir. */}
        {(spaOlculemedi > 0 || spa === 'bilinmiyor') && (
          <button
            type="button"
            aria-pressed={spa === 'bilinmiyor'}
            onClick={() => spaSec(spa === 'evet' ? 'bilinmiyor' : 'evet')}
            className="px-2 py-1 text-[11px] border border-dashed rounded-lg"
            style={{ borderColor: 'var(--status-warning)', color: 'var(--text-secondary)' }}
            data-testid="spa-olculemedi"
            title="Route'u bir iş yüküne eşlenemediği için SPA olup olmadığı ölçülemeyen uygulamalar (SPA değil DEMEK DEĞİL)"
          >
            {spa === 'evet'
              ? `+${nf(spaOlculemedi)} uygulamanın SPA olup olmadığı ölçülemedi · göster`
              : `SPA olup olmadığı ölçülemeyen ${nf(spaOlculemedi)} uygulama · SPA'lara dön`}
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <YogunlukSecimi
            deger={gorunum.yogunluk}
            onDegis={(y) => gorunumDegis({ ...gorunum, yogunluk: y })}
          />
          <KolonMenusu
            gizli={gorunum.gizli}
            onDegis={(gizli) => gorunumDegis({ ...gorunum, gizli })}
          />
          <button
            onClick={csv}
            disabled={!satirlar.length}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg disabled:opacity-50"
            style={{ borderColor: 'var(--border)' }}
          >
            <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV ({nf(satirlar.length)})
          </button>
          <button
            onClick={yenile}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg"
            style={{ borderColor: 'var(--border)' }}
            title="Sunucudaki 60 sn önbelleği atlayıp yeniden hesaplar"
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 ${yukleniyor ? 'animate-spin' : ''}`} /> Yenile
          </button>
        </div>
      </div>

      {/* KAYDIRMA KABI SINIRLI YUKSEKLIKTE (2026-10-03): eskiden yuksekligi sinirsizdi; kap
          yatay kaydirma icin `overflow-auto` oldugundan yapiskan baslik ONA gore yapisiyor ve
          sayfa kayarken HIC yapismiyordu (tarayicida olculdu). Kap dikeyde de kayinca baslik
          ve ilk kolon (namespace) yerinde kalir. Yukseklik siniri ve klavye odagi icin
          scroll-padding index.css `.ng-spa-kap`ta (bekci: nginx-console.test.js GS28). */}
      <div
        className="ng-spa-kap overflow-auto rounded-xl border"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {/* GENISLIK: tablo icerigi kadar (w-max), en az kap kadar (min-w-full). Esneyen kolon
            (son gorunur kolon) disindakiler <col> ile icerige sikisir (1px = "icerik kadar"); kalan
            bosluk YALNIZ esneyen kolona gider, kolonlar arasina yayilip tabloyu seyreltmez. */}
        <table className="ng-spa-tablo w-max min-w-full" data-yogunluk={gorunum.yogunluk}>
          <caption className="sr-only">
            SPA uygulamaları: uygulama başına tek satır. Satırdaki düğme ayrıntıyı açar.
          </caption>
          <colgroup>
            {gorunur.map((id) => (
              <col key={id} style={id === esneyenKolon(gorunur) ? undefined : { width: '1px' }} />
            ))}
          </colgroup>
          <TabloBasligi gorunur={gorunur} />
          <tbody>
            {satirlar.map((a, i) => (
              <SpaSatir
                key={anahtar(a)}
                a={a}
                acik={secili === anahtar(a)}
                oz={bagOf(a)}
                istek={istekOf(a)}
                k={data?.rpKapsam}
                ayar={ayarOf(a)}
                onSec={onSec}
                surum={surum}
                tabloHesap={data?.hesaplandi}
                onYenile={yenile}
                cizgili={i % 2 === 1}
                gorunur={gorunur}
                servis={servisDurumu}
                npIndeks={npIndeks}
                baglar={baglar}
                onOpen={onOpen ? sunucuAc : undefined}
              />
            ))}
            {!satirlar.length && !yukleniyor && (
              <tr>
                <td
                  colSpan={gorunur.length}
                  style={{ color: SOLUK, whiteSpace: 'normal', padding: '12px 8px' }}
                  data-testid="bos-sonuc"
                >
                  {hata ? (
                    // HATA "SATIR YOK" DEGIL: ust bantta sebep yazar; burada da bos sonuc
                    // gibi konusulmaz.
                    <span style={{ color: 'var(--status-danger)' }}>
                      Veri okunamadı — sebep yukarıda.
                    </span>
                  ) : apps.length ? (
                    <>
                      {ortam !== 'tumu' && !ortamApps.length
                        ? `${ORTAM_ETIKET[ortam]} ortamında uygulama yok; `
                        : 'Bu süzgeçlerle uygulama yok; '}
                      toplam {nf(apps.length)} uygulama var.{' '}
                      <button
                        onClick={temizle}
                        className="ml-1 px-1.5 py-0.5 text-[11px] border rounded"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                      >
                        süzgeçleri temizle
                      </button>
                    </>
                  ) : tumApps.length ? (
                    // TARAMA VAR, SPA YOK: "veri yok" DENMEZ; SPA olmayan ve SPA'lığı ölçülemeyen ayrı yazar.
                    <span data-testid="spa-bulunamadi">
                      {spa === 'evet'
                        ? 'SPA bulunamadı'
                        : 'SPA olup olmadığı ölçülemeyen uygulama yok'}
                      {ortam === 'tumu' ? '' : ` (${ORTAM_ETIKET[ortam]})`}: {nf(spaSay.hayir || 0)}{' '}
                      uygulama SPA değil, {nf(spaSay.bilinmiyor || 0)} uygulamanın SPA olup olmadığı
                      ölçülemedi.
                    </span>
                  ) : (
                    'Keşif verisi yok.'
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
