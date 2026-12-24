// src/components/crypto_hub/nodeOrtak.ts — Crypto Hub > "Indexer / Node" ortak, SAF yardımcılar.
//
// Ekran metinleri BİREBİR sözleşmeden (cryptohub/sozlesme.md 9.2): sunucu ret metinleri ve
// ekran metinleri ayrı yerlerde yazılırsa zamanla ayrışır; ekran metni burada TEK yerde durur.
// Bu dosyada React yok — bileşenler ve testler aynı fonksiyonları kullanır. Değer doğrulama ve
// maskeleme sunucuyla AYNI modülden (shared/cryptoHubNodes.cjs): ekran "geçerli" deyip sunucu
// reddetmesin.
import {
  degerDogrula,
  maskele,
  ocoPencereKarari,
  DEGER_EN_COK,
  OCO_SON_PAY_DK,
  OCO_UFUK_GUN
} from '../../../shared/cryptoHubNodes.cjs';
import type {
  NodeBekleyen,
  NodeDep,
  NodeGrup,
  NodeRol,
  NodeSonuc,
  NodeTalepDurumu,
  NodeTalepOzet
} from '@/api/cryptoHubApi';
import type { OcoWindowInfo } from '@/api/ansibleApi';
import { fmtDateTime } from '@/utils/datetime';

export const BILESENLER = ['adapter', 'api', 'indexer', 'processor'] as const;
export const GEREKCE_EN_AZ = 10;
export const GEREKCE_EN_COK = 500;
/** Ankara önerisi yalnız bu kiracının talebinden sonra (D4). */
export const ISTANBUL_PROD = 'metaco_das_prod';
export const ACIK_DURUMLAR: readonly NodeTalepDurumu[] = ['ACILIYOR', 'BEKLIYOR', 'CALISIYOR'];

export const METIN = {
  sekme: 'Indexer / Node',
  islemKart: {
    baslik: 'Indexer / Node değişimi',
    ipucu: "Indexer'ların bağlı olduğu node'u değiştirir; production'da Smart onayı zorunludur"
  },
  baslik: 'Indexer / Node bağlantıları',
  etiket: {
    kiraci: 'Kiracı',
    lokasyon: 'Lokasyon',
    cluster: 'Cluster',
    namespace: 'Namespace',
    tarama: 'Bileşen taraması',
    sonOkuma: 'Son okuma'
  },
  okumaYok: 'Henüz okunmadı',
  okunuyor: 'Mevcut değerler okunuyor (~1 dk)…',
  okuDugme: "Mevcut node'ları oku",
  okumaBayat: '10 dakikadan eski — değişiklik öncesi yeniden okunur',
  taramaEski: (zaman: string) =>
    `Bileşen listesi 24 saatten eski (tarama: ${zaman}). Yeni kurulan bileşen listede olmayabilir.`,
  okumaEksik: 'Okumanın bazı aşamaları tamamlanamadı; ölçülemeyen gruplar değiştirilemez.',
  prodKapali: 'Bu ortamda node değişikliği şimdilik kapalı (ilk aşamada yalnız test ortamları).',
  prodSaltOkunur:
    'Production salt görüntüleme: değerler maskeli gösterilir ("Değerleri göster" ile açılır, denetime yazılır); bu ortamda değişiklik talebi açılamaz.',
  /** Tıkla-göster (2026-12-10) */
  goster: {
    dugme: 'Değerleri göster',
    gizle: 'Gizle',
    yukleniyor: 'Açılıyor…',
    not: (sn: number) => `Görüntüleme denetime yazıldı · ${sn} sn sonra gizlenir`,
    hata: 'Değerler açılamadı.',
    durum: {
      yok: 'gösterilemez (betik şifreli değer basmadı)',
      hata: 'açılamadı (şifreli değer bozuk)',
      tutarsiz: 'açılamadı (okunan değerle uyuşmuyor)',
      cok_uzun: 'gösterilemez (4 KB üstü)'
    } as Record<string, string>,
    kapali: {
      yok: "Değer gösterimi bu okumada kapalı: AWX'teki Crypto Hub betiği güncel değil ya da bastion'da openssl yok.",
      anahtar_gecersiz: 'Değer gösterimi bu okumada kapalı: Portal anahtarı betikte doğrulanamadı.',
      yeniden_oku:
        "Değerleri görmek için mevcut node'ları yeniden okuyun (Portal yeniden başladı ya da okuma Portal dışından).",
      bayat: "Değerleri görmek için mevcut node'ları yeniden okuyun (okuma 10 dakikadan eski)."
    } as Record<string, string>
  },
  yetkiYok: 'Talep açma yetkiniz yok — yalnız görüntüleyebilirsiniz.',
  bolumUis: "Yeni tip indexer'lar (uis)",
  bolumEski: "Eski tip indexer'lar",
  eskiOkumaYok: "Eski tip grupları görmek için mevcut node'ları okuyun.",
  bilesenYok: 'bu ağda yok',
  baglantiYok: 'node bağlantısı yok',
  /** Yeni tip (uis) kart tablosu */
  uisBasliklar: ['Bileşen', 'Deployment', 'Durum', 'Node değişkeni', 'Şu anki değer'] as const,
  uisAyniNode: (m: string) => `Tüm bileşenler aynı node'a bağlı: ${m}`,
  rozet: {
    tutarsiz: "Tutarsız: bileşenler farklı node'a bağlı",
    degiskenYok: 'Değiştirilemez: node değişkeni bulunamadı',
    olculemedi: 'Ölçülemedi',
    referans: 'Secret/ConfigMap referansı — Portal bu sürümde değiştirmez',
    gitops: 'GitOps sahipli — Portal değiştirmez',
    durdurulmus: 'Durdurulmuş (replika 0)',
    helm: "Helm values'ta da var",
    yeniTip: 'Yeni tip',
    eskiTip: 'Eski tip'
  },
  /** `no` = smartNo(...) ("Smart #SM-1" ya da "Portal #12") — sunucunun metniyle aynı (PS7) */
  bekleyen: (no: string, kullanici: string, zaman: string) =>
    `Onay bekleyen değişiklik: ${no} — ${kullanici}, ${zaman}`,
  /** Bileti olmayan koşan talep (Smart kapalı test yolu): beklenen bir onay yok. */
  uygulanan: (no: string, kullanici: string, zaman: string) =>
    `Uygulanan değişiklik: ${no} — ${kullanici}, ${zaman}`,
  envFromVar: 'envFrom var (node değişkeni tanımlamıyor)',
  envFromOlculemedi: 'envFrom kaynağı okunamadı',
  secimBaslik: 'Değişecek bileşenler',
  secimAciklama:
    'Varsayılan: node taşıyan bileşenlerin hepsi birlikte değişir. Yalnız bir kısmını değiştirmek için işareti kaldırın; seçilenler arasında hepsi ya da hiçbiri uygulanır.',
  secimFarkli: "Bileşenler farklı node'lara bağlı.",
  secimBos: 'En az bir bileşen seçin.',
  secimMevcut: (m: string) => `şu an: ${m}`,
  secilemez: 'node değeri yok — seçilemez',
  secimAyniNode: 'Girilen değer seçilen bileşenlerde zaten kullanımda — değişiklik yok.',
  degistir: 'Değiştir',
  smartOnizle: 'Smart önizleme',

  sihirbazBaslik: (grupBaslik: string) => `Node değişikliği — ${grupBaslik}`,
  adimlar: ['Mevcut', 'Yeni node', 'Etki', 'Gerekçe', 'Onay'] as const,
  /** Kullanıcı kararı 2026-11-03: mevcut değer yalnız maskeli; liste eşleşmesi gösterilmez. */
  mevcutBasliklar: ['Bileşen', 'Kap', 'Env değişkeni', 'Şu anki değer (maskeli)'] as const,
  /** Onay adımı ve özet satırı etiketi */
  yeniNodeEtiket: 'Yeni değer (maskeli)',
  /** Yeni değer adımı (kullanıcı kararı 2026-11-03: değer serbest metin, iş birimi onaylı) */
  yeniBaslik: 'Yeni node değerleri',
  yeniAciklama:
    "Her rol için yeni değeri yazın. Değer Portal'da şifreli tutulur; ekranda, Smart'ta ve denetimde yalnız maskeli görünür; onaydan sonra AWX işine iletilir.",
  yeniAciklamaOnaysiz:
    "Her rol için yeni değeri yazın. Değer Portal'da şifreli tutulur; ekranda ve denetimde yalnız maskeli görünür; iş başlarken AWX'e iletilir.",
  bicimEtiketi: {
    url: 'URL (http, https, ws, wss)',
    hostport: 'host:port',
    sir: 'gizli değer'
  } as Record<string, string>,
  rolEtiket: (rol: string, bicimAd: string) => `${rol} — ${bicimAd}`,
  rolEnvler: (envler: string) => `Env: ${envler}`,
  yerTutucu: {
    url: 'https://ornek-node.invalid:8545/…',
    hostport: 'ornek-node.invalid:8333',
    sir: ''
  } as Record<string, string>,
  /** Anahtarlar sunucunun neden kodlarıyla (degerDogrula) BİREBİR — bekçi denetler. */
  degerHata: {
    bicim: 'Bu rolün biçimi tanınmadı.',
    tip: 'Değer metin olmalı.',
    karakter:
      'Yalnız yazdırılabilir ASCII karakterler kullanılabilir (Türkçe harf, sekme, satır sonu yok).',
    uzun: `En çok ${DEGER_EN_COK} karakter.`,
    yasak: '`;`, `$(` ve ters tırnak (`) kullanılamaz.',
    url: 'URL http://, https://, ws:// ya da wss:// (küçük harf) ile başlamalı; boşluk, tırnak, $, <, > ve ters eğik çizgi içeremez.',
    hostport: 'host:port biçiminde olmalı (port 1–65535).',
    sir: 'Başta ve sonda boşluk olamaz.'
  } as Record<string, string>,
  smartGorunum: (m: string) => `Smart'ta böyle görünecek: ${m}`,
  bosRolNotu: 'Boş — env değişkeni boş değere yazılır.',
  bosUyari: (roller: string) =>
    `${roller} boş bırakıldı: env değişkeni BOŞ değere yazılır, uygulama node'suz kalabilir.`,
  bosOnayKutusu: 'Boş değerle yazılmasını onaylıyorum (iş birimi onaylı).',
  talepAcilamadi: 'Talep açılamadı.',
  talepBaglantiHatasi: 'Talep açılamadı (bağlantı hatası).',
  etkiListe: "Şu deployment'lar yeniden başlatılacak (her biri tek rollout):",
  etkiDurustluk:
    "İş başarılı sayılırsa env yazılmış ve pod'lar hazır demektir; node'a gerçekten bağlandığını uygulama loglarından doğrulayın.",
  etkiHelm:
    "Bu değişiklik canlı deployment'a yazılır; sonraki helm upgrade eski değeri geri getirebilir. Values dosyasındaki karşılığını ayrıca güncelleyin.",
  tutarsizOnay:
    "Seçilen bileşenler şu an farklı node'lara bağlı; hepsini seçilen node'a getirmeyi onaylıyorum.",
  ankaraUyari: (esKiraci: string) =>
    `Ankara (${esKiraci}) bu talepte değiştirilmez; talep açıldıktan sonra ayrıca önerilir.`,
  gerekceEtiket: 'Gerekçe (10–500 karakter)',
  sayac: (n: number) => `${n}/${GEREKCE_EN_COK}`,
  onayBilgi:
    'Smart talebi açılır; onaylanınca değişiklik otomatik uygulanır. Onay beklerken mevcut node ya da gruptaki bileşenler değişirse iş hiçbir şey yazmadan durur.',
  onayTest:
    'Smart talebi açılacağını ve onaydan sonra değişikliğin otomatik uygulanacağını anlıyorum.',
  onayProd: (grupId: string) => `Onaylamak için grup adını yazın: ${grupId}`,
  /** Smart'ın kapalı olduğu test kiracısı: bilet açılmaz, iş hemen başlar. */
  onaysiz: {
    bant: 'Smart onayı bu test ortamında kapalı: node değişiklikleri onaysız başlar ve denetime yazılır.',
    onayBilgi:
      'Smart onayı bu test ortamında kapalı: talep açılmaz, iş onaysız ve hemen başlar. İşlem denetime yazılır. Mevcut node ya da gruptaki bileşenler bu arada değiştiyse iş hiçbir şey yazmadan durur.',
    onayKutusu: 'Smart onayı olmadan işin hemen başlayacağını anlıyorum.',
    dugme: 'İşi onaysız başlat',
    gonderiliyor: 'İş başlatılıyor…',
    basladi: (job: number | string) =>
      `İş onaysız başlatıldı (AWX #${job}). Sonuç bu ekrana düşer.`,
    gorunum: (m: string) => `Ekranda ve denetimde böyle görünecek: ${m}`
  },
  dugme: {
    iptal: 'İptal',
    geri: 'Geri',
    ileri: 'İleri',
    talepAc: 'Talep aç',
    gonderiliyor: 'Talep açılıyor…',
    kapat: 'Kapat'
  },

  takipBaslik: 'Talep takibi',
  talepAcildi: (no: string) =>
    `Smart talebi açıldı (kayıt no: ${no}). Onay 24 saat içinde gelirse değişiklik otomatik uygulanır; bu ekranda beklemeniz gerekmez.`,
  talepAcildiOco: (no: string, son: string) =>
    `Smart talebi açıldı (kayıt no: ${no}). Onay gelirse iş OCO penceresinde otomatik başlar; en geç ${son}. Bu ekranda beklemeniz gerekmez.`,
  onayBekliyor: (statusName: string) => `Onay bekliyor (${statusName})`,
  sonTarih: (kalan: string) => `Son tarih: ${kalan}`,
  uygulaniyor: 'Uygulanıyor…',
  aciliyor: 'Talep açılıyor…',
  sonucBasliklar: [
    'Bileşen',
    'Kap',
    'Env',
    'Eski',
    'Yeni',
    'Yazıldı',
    'Rollout',
    'Geri okuma',
    'Durum'
  ] as const,
  ankaraDegismedi: (esKiraci: string) => `Ankara (${esKiraci}) bu talepte değiştirilmedi.`,
  ankaraDugme: 'Ankara için de talep aç',
  ankaraKapali: 'Bu ortamda node değişikliği şimdilik kapalı.',
  gecmisBaslik: 'Son talepler',
  taleplerOkunamadi: 'Talepler okunamadı',
  taleplerOkunamadiAciklama:
    'Sonuçlanmamış bir talep olabileceği için okunana kadar yeni talep açılamaz.',
  gecmisBasliklar: [
    'Zaman',
    'Grup',
    'Yeni değer (maskeli)',
    'Talep eden',
    'Smart',
    'Durum'
  ] as const,

  /** OCO penceresi (D8) */
  oco: {
    etiket: 'OCO numarası',
    zorunluNot: 'Bu talep OCO penceresinde çalışır. Numarayı yazıp doğrulayın.',
    dogrula: 'Doğrula',
    dogrulaniyor: 'Doğrulanıyor…',
    dogrulanamadi: 'OCO doğrulanamadı.',
    baglantiHatasi: 'OCO doğrulanamadı (bağlantı hatası).',
    pencere: (bas: string, son: string) => `Pencere: ${bas} – ${son}`,
    sonBaslama: (son: string) => `Son başlama: ${son}`,
    bekleSmart: 'Onay gelse de pencere açılınca başlar',
    acikSmart: 'Pencere açık: onay son başlama saatine kadar gelirse iş hemen başlar.',
    acikOnaysiz: 'Pencere açık: iş hemen başlar.',
    engel: {
      gecersiz: 'OCO penceresi okunamadı; talep açılamaz.',
      gecti: 'OCO penceresi kapandı. Yeni bir OCO kaydı ile deneyin.',
      kisa: `OCO penceresi ${OCO_SON_PAY_DK} dakikadan kısa; iş pencere içinde tamamlanamaz. Yeni bir OCO kaydı ile deneyin.`,
      son_pay:
        'Son başlama saati geçti; iş pencere bitmeden tamamlanamaz. Yeni bir OCO kaydı ile deneyin.',
      ufuk: `OCO penceresi ${OCO_UFUK_GUN} günden ileride. Pencereye en çok ${OCO_UFUK_GUN} gün kala talep açın.`,
      bekle_kapali:
        'OCO penceresi henüz açılmadı. Smart onayı kapalıyken iş bekletilemez; pencere açılınca tekrar açın.'
    } as Record<string, string>,
    onayliBekliyor: 'Onaylandı, pencere bekleniyor',
    bekleyen: (no: string, kullanici: string, zaman: string) =>
      `Onaylandı, pencere bekleniyor: ${no} — ${kullanici}, ${zaman}`,
    takip: (no: string, bas: string, son: string) => `OCO ${no} · Pencere: ${bas} – ${son}`,
    zamanAsimi:
      "Son başlama saatine kadar Portal Smart onayı görmedi; iş başlamadı. Onay bu sırada verilmiş olabilir, Smart'taki kaydı kontrol edin. Kayıt açık kalabilir, sonradan onaylansa da iş başlamaz. Yeni talep açın.",
    zamanAsimiOnayli:
      'Smart onayı alınmıştı ancak iş son başlama saatine kadar başlatılamadı; iş başlamadı. Yeni talep açın.'
  },

  adminKapatDugme: 'Talebi kapat (yönetici)',
  adminKapatBilgi:
    "Talep kapatılır ve grup kilidi açılır. Smart'ta onay bekleyen kayıt Portal'da iptal edilir (sonradan onaylansa da iş başlamaz). İşlem denetime yazılır.",
  adminKapatGerekce: 'Kapatma gerekçesi (10–500 karakter)',
  adminKapatOnay: 'Kapat',
  adminKapatiliyor: 'Kapatılıyor…',

  /** Node değişikliği Smart penceresi (yalnız yönetici) */
  smartAyar: {
    dugme: 'Smart Onayı',
    dugmeIpucu: 'Crypto Hub Smart onayı yapılandırması (yalnızca yöneticiler)',
    baslik: 'Crypto Hub · Smart Onayı Yapılandırması',
    altBaslik:
      "Yalnızca yöneticiler. Indexer / Node değişikliği talepleri bu ayarla Smart'a düşer.",
    yukleniyor: 'Yükleniyor…',
    okunamadi: 'Yapılandırma okunamadı.',
    kaydet: 'Kaydet',
    kaydediliyor: 'Kaydediliyor…',
    kaydedildi: 'Smart onay yapılandırması kaydedildi.',
    kaydedilemedi: 'Kaydedilemedi.',
    durum: {
      kendi: 'Durum: Crypto Hub kendi Smart ayarıyla çalışıyor.',
      opsx: 'Durum: OpsX OpenShift ayarıyla çalışıyor.',
      testte_kapali: 'Durum: test ortamlarında Smart kapalı.',
      eksik: 'Durum: eksik — talep açılamaz.',
      token_cozulemedi:
        "Durum: kayıtlı entegrasyon anahtarı çözülemedi — talep açılamaz. Anahtarı yeniden girin ya da Flow Key'i silin."
    },
    kaynakKendi: 'Şu an Crypto Hub kendi ayarı kullanılıyor.',
    kaynakOpsx: 'Şu an OpsX OpenShift ayarı kullanılıyor',
    kaynakYok: 'Kullanılabilir bir Smart ayarı yok.',
    blokKurali:
      'Flow Key ile metadata şablonu birlikte dolu ya da birlikte boş olmalı. İkisi de boşsa OpsX OpenShift ayarının tamamı kullanılır; alan alan karıştırılmaz.',
    acKapa: 'Smart onayı istensin',
    acKapaNot: "Yalnız test ortamlarında geçerli; production'da Smart zorunludur.",
    kapaliUyari:
      "KAPALI. Test ortamlarında node değişiklikleri onaysız ve Smart'ta kayıtsız çalışır; her çalıştırma denetime yazılır.",
    kapatOnay: 'Test ortamlarında node değişikliklerinin onaysız çalışacağını anlıyorum.',
    ocoTest: 'Test ortamlarında OCO iste',
    ocoNot: "Production'da OCO zorunludur.",
    flowKey: 'Smart Flow Key',
    flowYerTutucu: 'ör. CRYPTO_HUB_NODE_FLOW',
    alanlariGetir: 'Alanları Getir',
    sorgulaniyor: 'Sorgulanıyor…',
    alanHata: 'Smart alanları okunamadı.',
    alanNot:
      'Alanları Getir sistem anahtarıyla sorgular; flow kendi anahtarıyla yayınlandıysa sonuç gelmeyebilir.',
    sablon: 'Metadata Şablonu',
    otomatikDoldur: 'Otomatik Doldur',
    sablonNot:
      'Her satıra bir tane, ElementName: değer. Değerler {{opsx.*}} ve {{extraVars.*}} ile yazılır. # ile başlayan satırlar yok sayılır; yalnız yorum içeren şablon boş sayılır.',
    onizle: 'Önizle',
    onizleniyor: 'Render ediliyor…',
    onizlemeHata: 'Önizleme yapılamadı.',
    onizlemeNot:
      "Örnek bir talep gerçek şablon yoluyla render edilir; Smart'a gönderilmez, kaydedilmez.",
    token: 'Entegrasyon Anahtarı (opsiyonel)',
    tokenTanimli: 'Tanımlı — değiştirmek için yeni değeri yazın',
    tokenBos: 'Boşsa sistem geneli varsayılan kullanılır',
    tokenNot:
      "Şifreli saklanır, ekrana getirilmez. Boş bırakırsanız değişmez; Flow Key silinir ya da değişirse anahtar da silinir. OpsX'in anahtarı kullanılmaz.",
    tokenSilinir:
      'Flow Key değişti: kayıtlı anahtar bu kayıtla silinir. Yeni flow kendi anahtarıyla çalışıyorsa buraya girin; boş kalırsa sistem geneli anahtar kullanılır.',
    tokenSifrelemeYok: 'Değer şifreleme anahtarı tanımlı değil; entegrasyon anahtarı kaydedilemez.'
  }
} as const;

// ── Sonuç metinleri (9.2 "Takip") ────────────────────────────────────────────────────
const GERI_ALINDI_NEDEN: Record<string, string> = {
  ROLLOUT: 'rollout zamanında bitmedi',
  VERIFY: 'geri okuma tutmadı',
  YAZMA: 'yazma başarısız',
  BETIK: 'betikte beklenmeyen bir hata oluştu'
};
const BAYAT_NEDEN: Record<string, string> = {
  BAYAT_ESKI_DEGER: 'onay beklerken mevcut node değişmiş',
  BAYAT_KAPSAM: 'gruba bileşen eklenmiş/silinmiş'
};

/** Durum kısa etiketi (geçmiş tablosu). */
export const DURUM_ETIKETI: Record<NodeTalepDurumu, string> = {
  ACILIYOR: 'Açılıyor',
  BEKLIYOR: 'Onay bekliyor',
  CALISIYOR: 'Uygulanıyor',
  BASARILI: 'Tamamlandı',
  GERI_ALINDI: 'Geri alındı',
  BAYAT: 'Durdu (bayat)',
  BASARISIZ: 'Başarısız',
  OLCULEMEDI: 'Durum bilinmiyor',
  REDDEDILDI: 'Reddedildi',
  ZAMAN_ASIMI: 'Zaman aşımı',
  IPTAL: 'İptal edildi',
  HATA: 'Hata'
};

export type Ton = 'ok' | 'warn' | 'danger' | 'muted' | 'accent';

export function durumTonu(d: NodeTalepDurumu): Ton {
  if (d === 'BASARILI') {
    return 'ok';
  }
  if (d === 'BEKLIYOR' || d === 'ACILIYOR' || d === 'CALISIYOR') {
    return 'accent';
  }
  if (d === 'GERI_ALINDI' || d === 'BAYAT' || d === 'ZAMAN_ASIMI' || d === 'OLCULEMEDI') {
    return 'warn';
  }
  if (d === 'IPTAL') {
    return 'muted';
  }
  return 'danger';
}

export function acikMi(d: NodeTalepDurumu): boolean {
  return ACIK_DURUMLAR.includes(d);
}

/**
 * Geri alma da düştüğünde yedeğin yolu: yol biçimli (/ ile başlayan) SON `ERR geri_alma`
 * satırı, yoksa ilk NODEYEDEK. Betik önce hedef başına `<deployment>: <neden>` satırları,
 * en sonda yedek yolunu basar; ilk satırı almak yol yerine hata nedenini gösterirdi.
 */
export function yedekYolu(sonuc: NodeSonuc | null | undefined): string {
  const yollar = (sonuc?.hatalar ?? [])
    .filter((h) => h.stage === 'geri_alma' && String(h.message || '').startsWith('/'))
    .map((h) => h.message);
  return yollar.at(-1) || sonuc?.yedek?.[0] || '—';
}

/** Kapanmış talebin sonuç cümlesi. Açık talepte null. */
export function sonucMetni(
  durum: NodeTalepDurumu,
  kod: string | null | undefined,
  sonuc?: NodeSonuc | null,
  ocoPencereli = false
): string | null {
  const k = (kod || '').trim();
  switch (durum) {
    case 'BASARILI':
      return "Tamamlandı — env yazıldı, pod'lar hazır.";
    case 'GERI_ALINDI':
      return `Geri alındı — ${GERI_ALINDI_NEDEN[k] || k || 'neden bildirilmedi'}. Eski node'a dönüldü.`;
    case 'BAYAT':
      return `Durdu, hiçbir şey yazılmadı — ${BAYAT_NEDEN[k] || k || 'neden bildirilmedi'}. Yeniden okuyup yeni talep açın.`;
    case 'BASARISIZ':
      if (k === 'GERI_ALMA') {
        return `Geri alma da başarısız oldu; yedek: ${yedekYolu(sonuc)}. Middleware ekibine haber verin.`;
      }
      return `Başarısız — ${k || 'kod yok'}.`;
    case 'OLCULEMEDI':
      if (k === 'TAKILDI') {
        return "Durum bilinmiyor — talep belirlenen sürede sonuçlanmadı ve iş sonucu okunamadı. Mevcut node'ları okuyun.";
      }
      return "Durum bilinmiyor — sonuç satırı gelmedi. Mevcut node'ları okuyun.";
    case 'REDDEDILDI':
      return "Smart'ta reddedildi.";
    case 'ZAMAN_ASIMI':
      if (ocoPencereli) {
        return sonuc?.smart?.onayGeldi ? METIN.oco.zamanAsimiOnayli : METIN.oco.zamanAsimi;
      }
      return 'Onay 24 saat içinde gelmedi; talep kapandı.';
    case 'IPTAL':
      if (k === 'ADMIN_KAPATTI') {
        return "Yönetici tarafından kapatıldı. Mevcut node'ları okuyun.";
      }
      return 'İptal edildi.';
    case 'HATA':
      return `Talep hatayla kapandı: ${k || 'kod yok'}.`;
    default:
      return null;
  }
}

// ── Sihirbaz yardımcıları ────────────────────────────────────────────────────────────
export function gerekceGecerli(s: string): boolean {
  const n = s.trim().length;
  return n >= GEREKCE_EN_AZ && n <= GEREKCE_EN_COK;
}

/** Production onayı: grup kimliği AYNEN yazılmalı (parça eşleşmesi yetmez). */
export function onayMetniEslesir(yazilan: string, grupId: string): boolean {
  return !!grupId && yazilan.trim() === grupId;
}

// ── Yeni değer (serbest metin, kullanıcı kararı 2026-11-03) ──────────────────────────
/** Ekran hata metni ya da null (geçerli; boş değer de geçerli). Kural sunucuyla aynı. */
export function degerHatasi(deger: string, bicim: string): string | null {
  const kod = degerDogrula(deger, bicim);
  return kod ? METIN.degerHata[kod] || kod : null;
}

/** Rol başına maskeli gösterim (Smart'ta ve onay adımında görünecek olan). */
export function yeniMaskeli(g: NodeGrup, yeni: Record<string, string>): Record<string, string> {
  return Object.fromEntries(g.roller.map((r) => [r.rol, maskele(yeni[r.rol] ?? '', r.bicim)]));
}

/** Boş bırakılan roller (rol sırası grubun tanımından). */
export function bosRoller(g: NodeGrup, yeni: Record<string, string>): string[] {
  return g.roller.filter((r) => (yeni[r.rol] ?? '') === '').map((r) => r.rol);
}

/** "Yeni değer" adımı geçilebilir mi: her rol geçerli ve boş rol varsa ayrıca onaylanmış. */
export function yeniGecerli(g: NodeGrup, yeni: Record<string, string>, bosOnay: boolean): boolean {
  if (g.roller.length === 0) {
    return false;
  }
  if (g.roller.some((r) => degerHatasi(yeni[r.rol] ?? '', r.bicim))) {
    return false;
  }
  return bosRoller(g, yeni).length === 0 || bosOnay;
}

async function sha256Hex(s: string): Promise<string> {
  const veri = new TextEncoder().encode(s);
  const ozet = await globalThis.crypto.subtle.digest('SHA-256', veri);
  return Array.from(new Uint8Array(ozet))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Girilen değerler seçilen bileşenlerde zaten kullanımda mı (sunucu 409 node_ayni_node der)?
 * `crypto.subtle` yoksa (güvenli olmayan bağlam) null: bilinmiyor, uyarı gösterilmez, sunucunun
 * yanıtı gösterilir. İstemcide saf-JS sha yazılmaz (tek kaynak sunucu).
 */
export async function ayniDegerMi(
  g: NodeGrup,
  secim: readonly string[],
  yeni: Record<string, string>
): Promise<boolean | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    return null;
  }
  const sat = g.envler.filter((e) => e.kaynak === 'literal' && secim.includes(e.deployment));
  if (sat.length === 0) {
    return false;
  }
  const sha: Record<string, string> = {};
  for (const r of g.roller) {
    sha[r.rol] = await sha256Hex(yeni[r.rol] ?? '');
  }
  return sat.every((e) => !!e.sha && e.sha === sha[e.rol]);
}

/** Grubun "yeniden başlatılacak" deployment'ları: seçim verildiyse yalnız seçilenler,
 *  yoksa node'a bağlı olanların hepsi. */
export function etkilenenDeploymentlar(g: NodeGrup, secim?: readonly string[] | null): string[] {
  if (secim?.length) {
    return g.deploymentlar.filter((d) => secim.includes(d.ad)).map((d) => d.ad);
  }
  const bagli = g.deploymentlar.filter((d) => d.nodeBagli).map((d) => d.ad);
  if (bagli.length) {
    return bagli;
  }
  return Array.from(new Set(g.envler.map((e) => e.deployment)));
}

// ── Bileşen seçimi (kullanıcı kararı 2026-11-02) ─────────────────────────────────────
/** Seçilebilir bileşenler: literal node değeri olan deployment'lar (eski sunucu: nodeBagli). */
export function secilebilirler(g: NodeGrup): NodeDep[] {
  return g.deploymentlar.filter((d) => (d.secilebilir === undefined ? d.nodeBagli : d.secilebilir));
}

/** Sihirbaz bileşen seçimini gösterir mi: birden çok seçilebilir bileşen varsa. */
export function secimGoster(g: NodeGrup): boolean {
  return secilebilirler(g).length > 1;
}

export function bilesenAdi(d: Pick<NodeDep, 'ad' | 'bilesen'>): string {
  return d.bilesen || d.ad;
}

/** "rol: maskeli; rol: maskeli" (rol sırası grubun tanımından). Kart ve sihirbaz ortak biçimi. */
export function rolMaskeliListesi(maskeli: Record<string, string>, roller: NodeRol[]): string {
  const sira = roller.map((r) => r.rol);
  const anahtarlar = [
    ...sira.filter((r) => r in maskeli),
    ...Object.keys(maskeli).filter((r) => !sira.includes(r))
  ];
  return anahtarlar.map((r) => `${r}: ${maskeli[r]}`).join('; ');
}

/** Bileşenin şu anki node'u: YALNIZ maskeli değer(ler) (kullanıcı kararı 2026-11-03: node
 *  listesi eşleşmesi/adı ekranda gösterilmez). */
export function mevcutNodeMetni(d: NodeDep, roller: NodeRol[]): string {
  const m = d.mevcutNode;
  if (!m) {
    return '—';
  }
  return rolMaskeliListesi(m.maskeli || {}, roller) || '—';
}

/** Yeni tip kart tablosu "Node değişkeni": bu deployment'ın env adları (benzersiz). */
export function depEnvAdlari(g: NodeGrup, deployment: string): string {
  const adlar = Array.from(
    new Set(g.envler.filter((e) => e.deployment === deployment).map((e) => e.env))
  );
  return adlar.length ? adlar.join(', ') : '—';
}

/** Yeni tip kart özet satırı: tüm bileşenler aynı node'daysa rol: maskeli listesi (ad yok).
 *  Okunmamış, tutarsız, referanslı / ölçülemeyen grupta, bir rolün değeri yoksa ya da node'a
 *  bağlı bir bileşenin literal değeri yoksa null (özet "tümü" diyemez; rozet zaten görünür). */
export function uisOzetMetni(g: NodeGrup): string | null {
  const m = g.mevcutNode;
  if (!m || g.tutarsiz || g.referans || g.olculemedi || g.envler.length === 0) {
    return null;
  }
  const maskeli = m.maskeli || {};
  if (!g.roller.length || g.roller.some((r) => !maskeli[r.rol])) {
    return null;
  }
  // mevcutNode === null: sunucu "bu bileşende literal değer yok" dedi (alan yoksa eski yanıt).
  if (g.deploymentlar.some((d) => d.nodeBagli && d.mevcutNode === null)) {
    return null;
  }
  return METIN.uisAyniNode(rolMaskeliListesi(maskeli, g.roller));
}

/** Seçilen bileşenler şu an farklı node'larda mı (rol başına birden çok sha)? */
export function secimTutarsiz(g: NodeGrup, secim: readonly string[]): boolean {
  const roller = new Map<string, Set<string>>();
  for (const e of g.envler) {
    if (e.kaynak !== 'literal' || !secim.includes(e.deployment)) {
      continue;
    }
    if (!roller.has(e.rol)) {
      roller.set(e.rol, new Set());
    }
    roller.get(e.rol)!.add(e.sha || e.maskeli);
  }
  return [...roller.values()].some((s) => s.size > 1);
}

export interface Rozet {
  metin: string;
  ton: Ton;
}

export function grupRozetleri(g: NodeGrup): Rozet[] {
  const r: Rozet[] = [];
  if (g.tutarsiz) {
    r.push({ metin: METIN.rozet.tutarsiz, ton: 'warn' });
  }
  if (g.degiskenYok) {
    r.push({ metin: METIN.rozet.degiskenYok, ton: 'warn' });
  }
  if (g.olculemedi) {
    r.push({ metin: METIN.rozet.olculemedi, ton: 'muted' });
  }
  if (g.referans) {
    r.push({ metin: METIN.rozet.referans, ton: 'warn' });
  }
  if (g.gitops) {
    r.push({ metin: METIN.rozet.gitops, ton: 'warn' });
  }
  if (g.durdurulmus.length > 0) {
    r.push({ metin: METIN.rozet.durdurulmus, ton: 'muted' });
  }
  if (g.envler.some((e) => e.helm === 'evet')) {
    r.push({ metin: METIN.rozet.helm, ton: 'accent' });
  }
  return r;
}

/** Talep numarası metni — sunucudaki shared/cryptoHubNodes.cjs `talepNoMetni` ile AYNI (PS7). */
export function smartNo(externalTicketId: string | null | undefined, talepId?: number): string {
  const dis = String(externalTicketId ?? '').trim();
  if (dis) {
    return `Smart #${dis}`;
  }
  return talepId == null ? '—' : `Portal #${talepId}`;
}

export function bekleyenMetni(b: NodeBekleyen): string {
  const no = smartNo(b.externalTicketId, b.talepId);
  const biletsizKosuyor = b.durum === 'CALISIYOR' && !String(b.externalTicketId ?? '').trim();
  const metin = b.pencereBekliyor
    ? METIN.oco.bekleyen
    : biletsizKosuyor
      ? METIN.uygulanan
      : METIN.bekleyen;
  return metin(no, b.username, fmtDateTime(b.createdAt));
}

/** OCO doğrulama yanıtının ekran kararı: kural sunucuyla aynı fonksiyon. Sunucu talep anında yeniden karar verir. */
export function ocoDurumu(
  o: Pick<OcoWindowInfo, 'windowStartIso' | 'windowEndIso'>,
  smartKapali: boolean,
  simdiMs: number
): { gecerli: boolean; bekleyecek: boolean; engel: string | null; sonBaslama: string } {
  const { kod, sonBaslamaMs } = ocoPencereKarari({
    basMs: Date.parse(o.windowStartIso ?? ''),
    sonMs: Date.parse(o.windowEndIso ?? ''),
    simdiMs,
    smartKapali
  });
  const gecerli = kod === 'bekle' || kod === 'acik';
  return {
    gecerli,
    bekleyecek: kod === 'bekle',
    engel: gecerli ? null : METIN.oco.engel[kod] || METIN.oco.engel.gecersiz,
    sonBaslama: Number.isFinite(sonBaslamaMs) ? fmtDateTime(sonBaslamaMs) : '—'
  };
}

/** Ankara önerisi yalnız İstanbul DAS prod talebinden sonra (D4); GAR'da Ankara yok. */
export function esOneriGoster(tenantKey: string, oneri: unknown): boolean {
  return tenantKey === ISTANBUL_PROD && !!oneri;
}

// ── Sayaç ────────────────────────────────────────────────────────────────────────────
/** Onay son tarihine kalan süre. Saat kayması: sunucu saati + yanıttan bu yana geçen yerel süre. */
export function kalanSure(
  deadline: string | null | undefined,
  serverNow: string | null | undefined,
  alindiMs: number | null | undefined,
  simdiMs: number
): string | null {
  if (!deadline) {
    return null;
  }
  const son = Date.parse(deadline);
  if (!Number.isFinite(son)) {
    return null;
  }
  const sunucu = serverNow ? Date.parse(serverNow) : Number.NaN;
  const simdi =
    Number.isFinite(sunucu) && alindiMs != null ? sunucu + (simdiMs - alindiMs) : simdiMs;
  const ms = son - simdi;
  if (ms <= 0) {
    return 'süresi doldu';
  }
  const dk = Math.floor(ms / 60000);
  const sa = Math.floor(dk / 60);
  return sa > 0 ? `${sa} sa ${dk % 60} dk` : `${dk} dk`;
}

// ── Sekmeler (CryptoHubPage) ─────────────────────────────────────────────────────────
export type CryptoSekme = 'durum' | 'podlar' | 'surumler' | 'configmap' | 'node';

/** Hangi görünümler açılabilir: node yalnız Metaco'da; node-only kullanıcıda YALNIZ o. */
export function sekmeListesi(app: string, nodeOnly: boolean): [CryptoSekme, string][] {
  const temel: [CryptoSekme, string][] = [
    ['durum', 'Durum'],
    ['podlar', 'Podlar'],
    ['surumler', 'Sürümler'],
    ['configmap', 'Config Map']
  ];
  if (app !== 'metaco') {
    return temel;
  }
  if (nodeOnly) {
    return [['node', METIN.sekme]];
  }
  return [...temel, ['node', METIN.sekme]];
}

/** Sekme çubuğu: node görünümü çubukta değil, İşlemler bölümündeki karttan açılır. */
export function navSekmeleri(liste: [CryptoSekme, string][]): [CryptoSekme, string][] {
  return liste.filter(([id]) => id !== 'node');
}

/** URL'deki `s` ile başlangıç sekmesi: listede yoksa ilk sekme. */
export function baslangicSekmesi(s: string | null, liste: [CryptoSekme, string][]): CryptoSekme {
  const var_ = liste.find(([id]) => id === s);
  return var_ ? var_[0] : liste[0][0];
}

/** "Değiştir" düğmesi açık mı, kapalıysa neden (title). Okuma bayat / yoksa düğme AÇIK kalır:
 *  sihirbaz önce okumayı kendisi başlatır, okuma sonrası engel çıkarsa kapanır (9.2). */
export function degistirDurumu(
  g: NodeGrup,
  o: { talep: boolean; nodeAcik: boolean; okumaTaze: boolean }
): { acik: boolean; neden: string | null } {
  if (!o.nodeAcik) {
    return { acik: false, neden: METIN.ankaraKapali };
  }
  if (!o.talep) {
    return { acik: false, neden: METIN.yetkiYok };
  }
  if (g.bekleyen) {
    return { acik: false, neden: bekleyenMetni(g.bekleyen) };
  }
  if (g.degistirilebilir) {
    return { acik: true, neden: null };
  }
  if (!o.okumaTaze) {
    return { acik: true, neden: null };
  }
  return { acik: false, neden: g.engel || METIN.rozet.olculemedi };
}

export interface SonucSatiri {
  deployment: string;
  container: string;
  env: string;
  eski: string;
  yeni: string;
  yazildi: string;
  rollout: string;
  geriOkuma: string;
  durum: string;
}

const CHG_DURUM: Record<string, string> = {
  yazildi: 'yazıldı',
  geri_alindi: 'geri alındı',
  BAYAT: 'bayat — yazılmadı'
};

/** NODECHG satırlarına ROLLOUT / VERIFY / ROLLBACK bilgisini ekler (sonuç tablosu). */
export function sonucSatirlari(s: NodeSonuc | null | undefined): SonucSatiri[] {
  if (!s) {
    return [];
  }
  return (s.degisiklikler || []).map((d) => {
    const r = (s.rollout || []).find((x) => x.deployment === d.deployment);
    const v = (s.verify || []).find(
      (x) => x.deployment === d.deployment && x.container === d.container && x.env === d.env
    );
    const rb = (s.rollback || []).find((x) => x.deployment === d.deployment);
    return {
      deployment: d.deployment,
      container: d.container,
      env: d.env,
      eski: d.eski,
      yeni: d.yeni,
      yazildi: d.durum === 'BAYAT' ? 'hayır' : 'evet',
      rollout: r ? `${r.durum}${r.sureSn == null ? '' : ` (${r.sureSn} sn)`}` : '—',
      geriOkuma: v ? v.durum : '—',
      durum: rb ? `geri alma: ${rb.durum}` : CHG_DURUM[d.durum] || d.durum
    };
  });
}

/** Geçmiş satırının grup başlığı (sunucu vermediyse grup kimliği). */
export function talepGrupBasligi(t: NodeTalepOzet): string {
  return t.grupBaslik || t.grup;
}
