// src/components/DenetimPage.tsx — "Middleware Ic Denetim" sayfasi.
// Alti sekme (2026-08-25'te adlar sadelestirildi; rota ve element_key "denetim"
// olarak KALDI - gorunurluk kayitlari ve yer imleri kirilmasin diye):
//   Openshift Audit             -> uygulama hangi ortamlarda var/eksik
//   Init Script Audit           -> sunucular arasi init script sha512 sapmasi
//   Deployment Scripts Audit    -> /vhosting[8]/HYSUXSCRIPTS altindaki .sh dosyalarinin sha512 sapmasi (ayni ekran)
//   Envanter Audit              -> Inventory/MWApps/WASApps dagilimlari
//   Jboss/WAS Applications Audit-> ad kuralindan ortam matrisi + sapmalar
//   Web-App Relations           -> uygulamayi servis eden web sunucusu/vhost
//   Veri Katalogu               -> Portal DB + TBMWANS tablolari: amac, yazan, okuyan, canli boyut
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import {
  ShieldCheckIcon,
  ArrowPathIcon,
  MagnifyingGlassIcon,
  ServerStackIcon,
  Squares2X2Icon,
  ArrowDownTrayIcon,
  DocumentDuplicateIcon,
  ChevronRightIcon,
  ChartBarSquareIcon,
  RectangleGroupIcon,
  LinkIcon,
  ClockIcon,
  SignalIcon,
  GlobeAltIcon,
  CircleStackIcon
} from '@heroicons/react/24/outline';
import {
  denetimApi,
  type OcpCoverageResult,
  type OcpCoverageRow,
  type InitScriptsResult,
  type InitScriptStat
} from '@/api/denetimApi';
import { Select } from '@/components/ui/Form';
import HelpModal, { type HelpSection } from '@/components/common/HelpModal';
import EnvanterMetrics from '@/components/denetim/EnvanterMetrics';
import EnvanterDegisim from '@/components/denetim/EnvanterDegisim';
import AppEnvs from '@/components/denetim/AppEnvs';
import WebApp from '@/components/denetim/WebApp';
import VeriKatalogu from '@/components/denetim/VeriKatalogu';
import OcpRouteProd from '@/components/denetim/OcpRouteProd';
import InitSunucuGeneli from '@/components/denetim/InitSunucuGeneli';
import { toast } from '@/hooks/useToast';
import { TableEmptyRow } from '@/components/common/EmptyState';
import CodeChip from '@/components/common/CodeChip';
import LoadError from '@/components/common/LoadError';
import { fmtNumber } from '@/utils/datetime';
import { downloadCsv as csvDownload } from '@/utils/csv';
import YardimDugmesi from '@/components/common/YardimDugmesi';
import { ogeyeKaydir } from '@/components/admin/tabs/sistem/kaydir';

// NGINX BOLUMLERI NGINX HUB'A TASINDI (kullanici, 2026-09-22): sekmeler ve yardim metinleri
// Nginx Hub'da; bilesenler yerinde. Bu dizi oradan import edilir.
export const NGINX_DENETIM_HELP: HelpSection[] = [
  {
    icon: ServerStackIcon,
    title: 'Nginx API Envanteri',
    body: "nginx_ratelimit_inventory job'ının günlük taramasını gösterir: hangi sunucuda, hangi konfigürasyon dosyasında kaç API (location) bloğu tanımlı ve bunların rate limit durumu. ÖNEMLİ: kaynak tablo ortam bilgisi TAŞIMAZ ve konfigürasyon dosya adları ortamdan bağımsız olarak AYNIDIR — aynı 'x.conf' hem DEV hem PROD sunucusunda bulunur. Bu yüzden ortam sunucu adından türetilir (…NGWD..=dev, …NGWT..=test, …NGWQ..=qa, …NGWP../…NGWAP..=prod); kalıba uymayan sunucu sessizce bir ortama atanmaz, 'BİLİNMİYOR' olarak görünür. 'Konfigürasyon Karşılaştırma' görünümü asıl bulguyu üretir: bir satır tek bir dosyanın tüm ortamlardaki hâlidir, hücredeki sayı o ortamdaki API bloğu sayısıdır ve '—' dosyanın o ortamda hiç bulunmadığı anlamına gelir. İki tür sürüklenme ayrı işaretlenir: 'ortam farkı' ortamların beklenen API sayısı birbirinden farklı, 'sunucu farkı' AYNI ortamdaki sunucular birbirinden farklı (hücrede aralık olarak gösterilir, örn. 17–20) — ikincisi genelde bir sunucuya dağıtımın ulaşmadığı anlamına gelir. 'Rate limit tanımı olmayan konfigürasyonlar' listesi ise hiçbir location'ında ne IP bazlı ne de sunucu bazlı limit bulunmayan dosyaları toplar."
  },
  {
    icon: ServerStackIcon,
    title: 'Nginx Audit',
    body: "TUM nginx sunucularinin konfigurasyon denetimi; veriyi bmw_nginx/nginx_audit isi uretir. Konfigurasyon 'nginx -T' ile okunur - yani include'lar dahil, nginx'in kendi gordugu haliyle; dosyalari tek tek okumak conf/ altindaki include'lari kacirirdi. Hostlar dbo.Inventory'den kesfedilir, sabit liste yoktur. Ortam once sunucu adi kalibindan, tutmazsa dbo.Inventory.env kaydindan gelir; ikisi de bilmiyorsa BILINMIYOR gorunur. Her satir bir SUNUCU; tiklayinca sunucunun KENDI SAYFASI acilir (/denetim/nginx-audit/<host>), bes bolum: (1) server bloklari - hangi ip:port dinleniyor, hangi sertifika sunuluyor; (2) location'lar dosya basina - kac tane, kaci proxy_pass tasiyor, kaci tanimli bir upstream'e gidiyor, kaci dogrudan DNS adina gidiyor (calisir ama resolve/keepalive/zone devre disi), kaci TANIMSIZ bir hedefe gidiyor (nginx BASLAMAZ); (3) upstream'ler - resolve/keepalive/zone var mi, en az bir location kullaniyor mu; (4) ayarlar - kurulum referansiyla (nginx_installation: bmw_defaults.conf, proxy_settings.conf, rate_limits.conf, nginx.conf) karsilastirma. AYAR MANTIGI: sunucudaki GLOBAL deger referanstan farkliysa bulgudur; bir location'in kendi icinde farkli deger vermesi (orn. 60s timeout) bulgu DEGIL yerel ayardir ve ayri listelenir. (5) kurulum dosyasi uyumu - nginx_installation/operations/files altindaki dosyalar (licences haric) sunucuya oldugu gibi kopyalanir; sunucudaki kopya referansla birebir mi, degilse hangi direktif eksik/degismis/fazla. Referans degerler koda gomulu degildir, her kosuda kurulum dosyalarindan okunur. Terimler icin sekmenin ustundeki Sozluk acilir. ISTISNA: yonetici bir sunucuyu not ile istisna yapabilir (en sagdaki sutun) - o satirda ayar sapmasi/atlayan/tanimsiz/dosya farki gosterilmez, toplam kartlarina girmez, siralamada sona duser; sunucu sayfasi ham veriyi gostermeye devam eder. Not zorunludur (neden istisna?). 'nginx -T' hata verdiyse sunucu HATA olarak isaretlenir: konfigurasyon reload edilemez. (Eski 'Nginx Legacy (PROD)' sekmesi 2026-09-17'de kaldirildi: burada gosterilenler onu kapsiyor.)"
  },
  {
    icon: ServerStackIcon,
    title: 'Nginx Envanteri',
    body: "nginx_metadata job'ının topladığı sunucu üst verisini gösterir (dbo.nginx_inventory). Her sunucuda bir .metadata dosyası üretilip toplanır. ÖNEMLİ: tablo her koşuda TRUNCATE edilip yeniden yazılır — yani GEÇMİŞ YOKTUR, gördüğünüz her zaman \"şu anki hâl\"dir; bu yüzden tarih seçici yerine en yeni source_last_update değeri gösterilir. NginxRateLimitInventory'den farklı olarak bu tabloda ORTAM KOLONU vardır, sunucu adından türetmeye gerek kalmaz. Beş görünüm var: 'Ortam' hangi ortamda kaç sunucu olduğunu ve bunların Pendik/Ankara dağılımını; 'Versiyonlar' nginx/OS/kernel/mimari dağılımını; 'Service'ler' bir service'i kaç sunucunun barındırdığını (services alanı tekil adlara bölünüp sayılır); 'Kaynaklar' cpu/bellek/disk/konfigürasyon dağılımını; 'Sunucular' ise tüm alanları arama ve CSV ile birlikte verir. Bellek ve disk toplamları yalnızca ÇÖZÜMLENEBİLEN değerlerden hesaplanır — çözümlenemeyen sunucu varsa sayı sarı renkle işaretlenir ve kaçının dışarıda kaldığı ipucunda yazar; uydurulmuş bir sayı toplamı sessizce bozardı."
  }
];

const HELP: HelpSection[] = [
  {
    icon: ChartBarSquareIcon,
    title: 'Envanter Audit',
    body: "Inventory, MWAppsInventory ve WASAppsInventory tablolarının dağılımları. Üstte özet sayaçlar; Sunucular kaynağında ayrıca ürün kapsamı (hangi üründen kaç sunucuda var, kaç ayrı sürümle). Dağılımlar bölümünde boyut seçerek (domain, subnet, OS, sürüm…) oransal kırılımı görürsünüz. En altta çapraz dağılım: satır ve sütunu kendiniz seçip örneğin JBoss sürümlerinin domain'lere göre yayılımını çıkarırsınız; hücre koyulaştıkça sayı büyür. Uygulama tablolarında sayımı 'uygulama' yerine 'sunucu' yapabilirsiniz — aynı sunucuda birden çok uygulama olabildiği için ikisi farklı sorulara cevap verir."
  },
  {
    icon: ClockIcon,
    title: 'Envanter Değişim',
    body: "Envanter Audit BUGÜNÜ gösterir; bu sekme ZAMANI gösterir. Üstte seçtiğiniz iki tarih arasında kaç satır gelmiş, gitmiş ve değişmiş; altında satır sayısının gün gün trendi. 'Gelen ve giden kayıtlar' hangi sunucunun/uygulamanın eklendiğini veya düştüğünü tek tek listeler. 'En çok değişen kolonlar' gürültü kaynağını gösterir — bir kolon sürekli başı çekiyorsa farkı kirletiyordur ve hesabın dışına alınması konuşulabilir. 'Tarama sağlığı' her tablonun son anlık görüntüsünü verir; 'Durduruldu' satır sayısının ani düştüğü ve güvenlik eşiği devreye girip geçmişe kitlesel silme YAZILMADIĞI anlamına gelir — yani envanter job'ı yarım kalmış olabilir. 'Sessiz tablolar' bir haftadır hiç değişmemiş olanları işaret eder: ya gerçekten sabittirler ya da taramaları kırılmıştır. ÖNEMLİ: geçmiş yalnızca Portal günlük anlık görüntü almaya başladıktan sonrasını kapsar; envanter tabloları her yenilemede sıfırdan yazıldığı için daha eski tarihler geriye dönük üretilemez."
  },
  {
    icon: LinkIcon,
    title: 'Web-App Relations',
    body: "Her uygulama satırının önünde onu servis eden web sunucusunu gösterir: host, IP, port, server_name. Kaynak MWAppsInventory/WASAppsInventory ile BMW_Certificates_Inventory'nin çarpıştırılmasıdır. 3-tier sunucularda web sunucusu, uygulama sunucusunun adındaki 5. karakter A→W çevrilerek bulunur (ODCRAAP01 → ODCRWAP01); 2-tier'de web sunucusu uygulamanın kendi sunucusudur. Doğru vhost'u seçmek için uygulama adı küçük harfle server_name içinde aranır — önce tam ad, tutmazsa ortam son eki atılmış taban ad. Eşleşmenin hangi yolla kurulduğu her satırda yazar; kural tahmine dayalı olduğu için bu bilgi gizlenmez. Hiçbir yol tutmazsa satır 'eşleşmedi' der ve uydurma bir sunucu yazılmaz, yalnızca kurala göre beklenen aday gösterilir."
  },
  {
    icon: RectangleGroupIcon,
    title: 'Jboss/WAS Applications Audit',
    body: "MWAppsInventory / WASAppsInventory üzerinden, bir uygulamanın hangi ortamlara dağıtıldığını gösterir. Ortam uygulama adının son ekinden türer: -D geliştirme, -T test, -Q QA, eksiz ad production; satırlar son ek atılmış taban ada göre gruplanır. 'Ad kuralı dışı' sekmesinde bu kalıba uymayan adlar (küçük harfli son ek, tanınmayan tek harf, -DEV/-PROD gibi ortam sözcüğü) sebebiyle birlikte listelenir. 'Çelişki' sekmesinde ise adın söylediği ortam ile envanterdeki env sütunu uyuşmayanlar çıkar — env sütunu sunucu adından türetildiği için bu, uygulamanın başka bir ortamın sunucusunda çalıştığına işaret eder. Sunucu adı geliştirme ile testi ayırt edemediğinden -D uygulamaları bu listeye alınmaz."
  },
  {
    icon: DocumentDuplicateIcon,
    title: 'Init Script Audit',
    body: "check_initialize job'ının topladığı sha512 değerlerini karşılaştırır: bir script sunucular arasında kaç ayrı sürümle duruyor, hangi sunucular çoğunluktan ayrılmış, hangilerinde dosya hiç yok. Referans olarak en kalabalık hash alınır — tabloda kanonik sürümü işaretleyen bir alan yok, initialize.yaml da şablonu tüm sunuculara aynı dağıttığı için en kalabalık sürüm pratikte şablonun kendisidir. startCustom.sh bunun bilinen istisnasıdır: sunucuya özel olması tasarım gereğidir (initialize.yaml yeniden kurulumda onu yedekten geri kopyalar), o yüzden sapma sayılmaz, ayrıca listelenir."
  },
  {
    icon: DocumentDuplicateIcon,
    title: 'Deployment Scripts Audit',
    body: "check_deployment_scripts job'ının topladığı sha512 değerlerini karşılaştırır: /vhosting/HYSUXSCRIPTS ve /vhosting8/HYSUXSCRIPTS altındaki deployment script'leri (was_startstop.sh, was_fulldeploy_rsync.sh, was_fulldeploy_unzip.sh, was_setenvironment.sh, was_checkapp.sh …) sunucular arasında kaç ayrı sürümle duruyor, hangi sunucular çoğunluktan ayrılmış, hangilerinde dosya hiç yok. Init Script ile aynı mantık; script listesi sabit değil, sunucuda ne varsa o gelir (vhosting8'de ek script'ler var)."
  },
  {
    icon: SignalIcon,
    title: 'Route Trafiği',
    body: "route_traffic job'ının her cluster'ın Thanos'undan çektiği route başına HTTP istek sayıları (OCP router/HAProxy sayacı, günde bir). Soru: bu uygulama yaşıyor mu? 'aktif' = son 30 günde istek var; 'atıl aday' = 30 gündür istek yok ama 90 gün içinde vardı; 'emekli aday' = 90 gündür (ya da verinin tamamında) hiç istek yok; 'veri yok' = route envanterde var ama router sayacında hiç görünmedi. Job yeni koşmaya başladıysa üstteki not kaç günün kapsandığını yazar — 'emekli' hükmü 90 gün dolunca kesinleşir. 4xx/5xx yüzdeleri son 90 günün toplamına göre; %100 4xx = trafik geliyor ama uygulama cevap vermiyor. Dikkat: …NGX'e taşınan internet SPA'larında paket doğrudan nginx'ten sunulur, OCP route sayacı düşer — bu atıl demek değildir."
  },
  {
    icon: Squares2X2Icon,
    title: 'Openshift Audit',
    body: "Bir uygulamanın bir platformun hangi ortamlarında var, hangilerinde eksik olduğunu gösterir. Ortam bilgisi cluster'dan DEĞİL, namespace son ekinden (-dev/-test/-qa/-prod) gelir — çünkü ark_dev ile ark_test aynı cluster'ları paylaşır, cluster tek başına ortam bilgisi taşımaz. Hücredeki k/n, uygulamanın o ortamın kaç cluster'ında bulunduğunu söyler: yeşil hepsinde, SARI ise bir kısmında (kısmi kapsam), kırmızı hiçbirinde. Önceden hücre yalnızca VAR/YOK gösteriyordu ve 5 cluster'ın 1'inde olan uygulama 5'inde olanla ayırt edilemiyordu. ARK'ta n, ortamın resmi cluster listesinden gelir (dev: test1+test2+test4 · test: test1+test2+test4 · qa: qa1+qa2+ankqa2 · prod: prod1+prod2+prod4+ankprod2+drcprod1); bir ortamın namespace'i listede olmayan bir cluster'da görülürse 'beklenmeyen' olarak ayrıca işaretlenir. Diğer platformlarda n veriden çıkarılır — o ortamda gerçekten namespace barındıran cluster'lar sayılır. 'Ortam başına cluster'lar' paneli hangileri olduğunu ve her birindeki uygulama sayısını gösterir. KISMİ KAPSAM BİR HÜKÜM DEĞİL GÖZLEMDİR: bazı uygulamaların bazı cluster'larda (örneğin DR) bulunmaması meşru olabilir, o yüzden 'eksik' damgası vurulmaz — yalnızca görünür kılınır. Üstteki 'Sadece kısmi kapsam' filtresiyle bunları ayıklayabilirsiniz."
  },
  {
    icon: GlobeAltIcon,
    title: 'Openshift Route Audit',
    body: "Yalnız production: route envanterindeki (dbo.BMW_Openshift_Route_Inventory, route_inventory job'ı; tablo her koşuda baştan yazılır) -prod namespace'lerindeki route'lar, prod cluster'larının hangisinde var. Dev/test/qa karşılaştırması bu ekranda yapılmaz — dev'deki bir route'un prod'da olması beklenmez. Satır = namespace tabanı (-prod eki atılmış) + route adı; her prod cluster bir sütundur. ARK'ta sütunlar resmi prod listesidir (prod1, prod2, prod4, ankprod2, drcprod1); listede olmayan bir cluster'da prod route'u görülürse o cluster 'beklenmeyen' sütunu olarak eklenir. Kapsam = route'un resmi prod cluster'larının kaçında olduğu (k/n): tam, kısmi ya da yalnız beklenmeyen cluster'da. Hiç kaydı gelmeyen cluster (job o cluster'a giriş yapamadıysa) 'veri yok' diye işaretlenir ve n'ye katılmaz — ölçülemedi, yok demek değildir. Her sütunun altındaki kutularla süzülür: route / namespace metniyle, her cluster için var / yok, kapsam türüyle."
  },
  {
    icon: CircleStackIcon,
    title: 'Veri Kataloğu',
    body: "Portal DB ve TBMWANS'taki her tablonun ne için tutulduğunu, hangi Portal işinin ya da AWX playbook'unun yazdığını (nasıl, ne zaman, hangi dosya), kimin okuduğunu ve saklama kuralını gösterir. Açıklamalar server/katalog/tablolar.json kataloğundan gelir; satır sayısı ve ayrılmış boyut veritabanından canlı okunur (10 dk önbellek, Yenile atlar). Üstteki fark paneli iki yönlüdür: 'Katalogda yok' = veritabanında var ama kataloğa yazılmamış (yeni bir iş tablo açmış olabilir); 'Veritabanında yok' = katalogda var ama canlı veritabanında bulunamadı (kaldırılmış ya da henüz oluşturulmamış). Bir veritabanı okunamazsa o veritabanının tabloları 'bilinmiyor' görünür ve fark hesaplanmaz — 'yok' sayılmaz. 'Kullanılmıyor' rozeti okuyanı olmayan tabloları işaretler; silmeden önce gözden geçirilmeli. Satırın solundaki ok ayrıntıyı açar. Alan sütununa göre sıralıyken tablolar alan başlıkları altında gruplanır."
  }
];

type DenetimTab =
  | 'ocp'
  | 'ocproute'
  | 'init'
  | 'deploy'
  | 'envanter'
  | 'degisim'
  | 'appenvs'
  | 'webapp'
  | 'katalog';
// nginx sekmeleri (nginx, nginxapi, nginxenv, nginxaudit) 2026-09-22'de Nginx Hub'a tasindi.
const DENETIM_TABS: DenetimTab[] = [
  'ocp',
  'ocproute',
  'init',
  'deploy',
  'envanter',
  'degisim',
  'appenvs',
  'webapp',
  'katalog'
];

export default function DenetimPage() {
  // ?tab=<id>: dis baglantidan dogru sekmeye gelsin. Tanınmayan deger sessizce ilk sekmeye duser.
  const [searchParams] = useSearchParams();
  const initialTab = ((): DenetimTab => {
    const v = searchParams.get('tab') as DenetimTab | null;
    return v && DENETIM_TABS.includes(v) ? v : 'ocp';
  })();
  const [tab, setTab] = useState<DenetimTab>(initialTab);
  const [showHelp, setShowHelp] = useState(false);
  // SEKME BAZLI erisim (2026-09-17): Admin > "Denetim Erisimi" ile acilan sekmeler; Admin
  // hepsini gorur. Gorunmeyen sekme URL'den istense de acilmaz (sunucu ucu zaten 403).
  const { canSee } = useAuth();
  const visibleTabs = DENETIM_TABS.filter((id) => canSee(`tab:denetim:${id}`));
  // TUREVDIR, DURUM DEGIL. Onceden bir `useEffect` icinde `setTab(visibleTabs[0])`
  // cagriliyordu; bu hem fazladan bir render turu uretiyor (o arada ekran BOS
  // kaliyor: `tabAllowed` false oldugu icin hicbir sekme cizilmiyordu) hem de
  // `react-hooks/set-state-in-effect` uyarisi veriyordu. Gorunur sekmeler yalnizca
  // `canSee`den turuyor — yani zaten bir TUREV; durum olarak tutmaya gerek yok.
  const tabAllowed = visibleTabs.includes(tab);
  const activeTab: DenetimTab = tabAllowed ? tab : (visibleTabs[0] ?? tab);

  if (visibleTabs.length === 0) {
    return (
      <div
        className="rounded-xl border px-6 py-10 text-center"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          Bu sayfada size açılmış bir bölüm yok
        </div>
        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
          Middleware İç Denetim yalnız yöneticilere açıktır; bir bölüme erişim gerekiyorsa
          yöneticinizden isteyin (Admin › Denetim Erişimi).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* BASLIK — sayfa kimligi tek bir yuzeyde toplanir. Onceden baslik, aciklama ve
          yardim dugmesi serbestce diziliydi; sekme cubugu da hemen altinda basliyordu
          ve ikisi arasinda gorsel bir sinir yoktu. */}
      <header
        className="rounded-xl border overflow-hidden"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <div className="flex items-start justify-between gap-4 flex-wrap px-5 pt-4 pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="grid place-items-center w-8 h-8 rounded-lg flex-shrink-0"
                style={{ background: 'var(--accent-bg)' }}
              >
                <ShieldCheckIcon className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              </span>
              <h1
                className="text-lg font-bold leading-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                Middleware İç Denetim
              </h1>
            </div>
            <p
              className="text-[13px] mt-1.5 max-w-2xl leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              Nginx, OpenShift, init script'leri, envanter dağılımları, JBoss/WAS uygulamaları ve
              web-uygulama ilişkilerinin iç denetimi; veritabanı tablolarının kataloğu.
            </p>
          </div>
          <YardimDugmesi onClick={() => setShowHelp(true)} />
        </div>

        {/* SEKMELER — yedi sekme dolgulu bir hap seridinde sikisiyordu. Alt-cizgi
            secimi daha az gurultu uretir ve dar ekranda yatay kaydirilir; kaydirma
            KENDI icinde olur, sayfa govdesi yana kaymaz. */}
        <nav
          className="flex gap-0.5 px-3 overflow-x-auto border-t"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
          aria-label="Denetim bölümleri"
        >
          {(
            [
              { id: 'ocp', label: 'OpenShift', icon: Squares2X2Icon },
              { id: 'ocproute', label: 'OpenShift Route', icon: GlobeAltIcon },
              { id: 'init', label: 'Init Script', icon: DocumentDuplicateIcon },
              { id: 'deploy', label: 'Deployment Scripts', icon: DocumentDuplicateIcon },
              { id: 'envanter', label: 'Envanter', icon: ChartBarSquareIcon },
              { id: 'degisim', label: 'Envanter Değişim', icon: ClockIcon },
              { id: 'appenvs', label: 'JBoss/WAS', icon: RectangleGroupIcon },
              { id: 'webapp', label: 'Web-App', icon: LinkIcon },
              { id: 'katalog', label: 'Veri Kataloğu', icon: CircleStackIcon }
            ] as const
          )
            // SEKME BAZLI erisim (2026-09-17): Admin > Denetim Erisimi ile acilan sekmeler.
            // Admin hepsini gorur (motor); sunucu uclari da ayni anahtarla kapali.
            .filter((t) => canSee(`tab:denetim:${t.id}`))
            .map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  aria-current={active ? 'page' : undefined}
                  className="flex items-center gap-1.5 px-3 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors border-b-2"
                  style={{
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    borderColor: active ? 'var(--accent)' : 'transparent'
                  }}
                >
                  <t.icon className="w-4 h-4 flex-shrink-0" /> {t.label}
                </button>
              );
            })}
        </nav>
      </header>

      {activeTab === 'ocp' && <OcpCoverage />}
      {activeTab === 'ocproute' && <OcpRouteProd />}
      {activeTab === 'init' && <ScriptsAudit kind="init" />}
      {activeTab === 'deploy' && <ScriptsAudit kind="deploy" />}
      {activeTab === 'envanter' && <EnvanterMetrics />}
      {activeTab === 'degisim' && <EnvanterDegisim />}
      {activeTab === 'appenvs' && <AppEnvs />}
      {activeTab === 'webapp' && <WebApp />}
      {activeTab === 'katalog' && <VeriKatalogu />}

      <HelpModal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Middleware İç Denetim — Nasıl Kullanılır?"
        sections={HELP}
      />
    </div>
  );
}

// ── 2) OPENSHIFT KAPSAM ───────────────────────────────────────────────────────────────
function OcpCoverage() {
  const [platform, setPlatform] = useState('ark');
  const [data, setData] = useState<OcpCoverageResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(true);
  // Kismi kapsam: uygulama o ortamin cluster'larinin BIR KISMINDA var. Bu bir HUKUM
  // degil GOZLEMDIR - bazi uygulamalarin bazi cluster'larda (or. DR) olmamasi mesru
  // olabilir; amac gorunur kilmak.
  const [onlyPartial, setOnlyPartial] = useState(false);
  // ORTAM SUTUNU SUZGECI (kullanici, 2026-10-14: "production'da 5/5 olmayanlari nasil hizlica
  // gorebilirim? ... cluster sayilari arasindaki farkin ne oldugunu nasil anlayabilirim?").
  // Deger: '' | 'tam' | 'kismi' | 'var' | 'yok' | 'yok:<cluster>' (ortamda var, o cluster'da yok)
  // | 'var:<cluster>' (o cluster'da var). Cluster cipine tiklamak 'yok:<cluster>' kurar.
  const [envFiltre, setEnvFiltre] = useState<Record<string, string>>({});
  const tabloRef = useRef<HTMLDivElement | null>(null);
  // Sutun suzgeci secilince "Sadece eksigi olanlar" KAPANIR: o kutu tum ortamlarda bulunan
  // uygulamalari gizler; "prod 5/5 degil" sorusunun cevabinin cogu tam o uygulamalardir.
  const envFiltreKur = (env: string, v: string) => {
    setEnvFiltre((m) => ({ ...m, [env]: v }));
    if (v) {
      setOnlyMissing(false);
    }
  };

  const load = useCallback(async (p: string) => {
    setLoading(true);
    try {
      const r = await denetimApi.ocpCoverage(p);
      // BİÇİM DENETİMİ (2026-10-23): `ok: true` ama listeler yoksa sayfa çökmesin, okunamadı desin.
      const bicimTamam =
        Array.isArray(r.rows) && Array.isArray(r.clusters) && Array.isArray(r.patterns);
      if (r.ok && bicimTamam) {
        setData(r);
        setErr('');
      } else if (r.ok) {
        setErr('Veri okunamadı: sunucu yanıtında beklenen alanlar yok.');
      } else {
        setErr(r.message || 'Veri alınamadı.');
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useAsyncEffect(async () => {
    await load(platform);
  }, [platform, load]);

  const envs = data?.envs || ['dev', 'test', 'qa', 'prod'];
  /** Bir uygulamanin bir ortamdaki cluster kapsami: kacinda var / o ortamda kac cluster. */
  const coverageOf = useCallback(
    (row: OcpCoverageRow, env: string) => {
      // RESMI KUME (2026-10-14): n = ortamin resmi cluster sayisi; k = bunlardan kacinda var.
      // Listede olmayan bir cluster'da bulunmasi ayrica "beklenmeyen" olarak doner (k'ya katilmaz).
      const liste = data?.envClusters?.[env] ?? [];
      // VERI YOK: hic kaydi gelmeyen resmi cluster olculemedi demektir (job o cluster'a giremedi);
      // n'ye katilmaz, yoksa her satir o cluster yuzunden "kismi" gorunurdu.
      const all = liste.filter((c) => !c.beklenmeyen && !c.veriYok).map((c) => c.cluster);
      const veriYok = liste.filter((c) => c.veriYok).map((c) => c.cluster);
      const allSet = new Set(all);
      const resmiSet = new Set([...all, ...veriYok]);
      const hepsi = new Set((row.envs[env] ?? []).map((h) => h.cluster));
      const on = new Set([...hepsi].filter((c) => allSet.has(c)));
      const beklenmeyen = [...hepsi].filter((c) => !resmiSet.has(c));
      return { k: on.size, n: all.length, on, all, beklenmeyen, veriYok };
    },
    [data]
  );

  const isPartial = useCallback(
    (row: OcpCoverageRow) =>
      (data?.envs ?? []).some((e) => {
        const { k, n } = coverageOf(row, e);
        return k > 0 && n > 0 && k < n;
      }),
    [data, coverageOf]
  );

  /** Bir satir, bir ortam sutununun suzgecine uyuyor mu. */
  const envFiltreUyar = useCallback(
    (row: OcpCoverageRow, env: string, f: string) => {
      if (!f) {
        return true;
      }
      const ortamda = (row.envs[env] ?? []).length > 0;
      const { k, n, on } = coverageOf(row, env);
      const hepsi = new Set((row.envs[env] ?? []).map((h) => h.cluster));
      if (f === 'tam') {
        return k > 0 && n > 0 && k === n;
      }
      if (f === 'kismi') {
        return k > 0 && n > 0 && k < n;
      }
      if (f === 'var') {
        return ortamda;
      }
      if (f === 'yok') {
        return !ortamda;
      }
      if (f.startsWith('yok:')) {
        return ortamda && !on.has(f.slice(4)) && !hepsi.has(f.slice(4));
      }
      if (f.startsWith('var:')) {
        return hepsi.has(f.slice(4));
      }
      return true;
    },
    [coverageOf]
  );

  const rows = useMemo(() => {
    if (!data) {
      return [];
    }
    const needle = q.trim().toLowerCase();
    const aktif = Object.entries(envFiltre).filter(([, v]) => v);
    return data.rows.filter((r) => {
      if (onlyMissing && r.missingCount === 0) {
        return false;
      }
      if (onlyPartial && !isPartial(r)) {
        return false;
      }
      if (needle && !r.application.toLowerCase().includes(needle)) {
        return false;
      }
      for (const [e, f] of aktif) {
        if (!envFiltreUyar(r, e, f)) {
          return false;
        }
      }
      return true;
    });
  }, [data, q, onlyMissing, onlyPartial, isPartial, envFiltre, envFiltreUyar]);

  /** Ortamda en az bir namespace'i olan uygulama sayisi (filtreden bagimsiz, TUM satirlar). */
  const ortamdaSayi = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of data?.envs ?? []) {
      m[e] = (data?.rows ?? []).filter((r) => (r.envs[e] ?? []).length > 0).length;
    }
    return m;
  }, [data]);
  const filtreVar = Object.values(envFiltre).some(Boolean);

  const partialCount = useMemo(
    () => (data ? data.rows.filter(isPartial).length : 0),
    [data, isPartial]
  );

  if (loading && !data) {
    return <LoadingLogo />;
  }
  if (err) {
    return (
      <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
        {err}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          sizeVariant="sm"
          aria-label="Platform"
          value={platform}
          onChange={(e) => {
            setEnvFiltre({});
            setPlatform(e.target.value);
          }}
        >
          {(data?.platforms || ['ark']).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
        <div className="relative">
          <MagnifyingGlassIcon className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="uygulama ara"
            aria-label="Uygulama ara"
            className="pl-8 pr-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg w-56"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyMissing}
            onChange={(e) => setOnlyMissing(e.target.checked)}
          />
          <span>Sadece eksiği olanlar</span>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={onlyPartial}
            onChange={(e) => setOnlyPartial(e.target.checked)}
          />
          <span>Sadece kısmi kapsam</span>
        </label>
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          {rows.length} uygulama
        </span>
        {filtreVar && (
          <button
            onClick={() => setEnvFiltre({})}
            className="px-2 py-1 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
          >
            Sütun süzgeçlerini temizle
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() =>
              csvDownload(
                `ocp_kapsam_${platform}`,
                ['application', ...envs, 'eksik'],
                rows.map((r) => [
                  r.application,
                  ...envs.map((e) => {
                    const { k, n } = coverageOf(r, e);
                    return k ? `${k}/${n}` : 'YOK';
                  }),
                  r.missing.join(' ')
                ])
              )
            }
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
          >
            <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            onClick={() => load(platform)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
          </button>
        </div>
      </div>

      {data && (
        // Bes kutu `md:grid-cols-4` ile diziliyordu: besincisi alt satirda tek basina kaliyordu.
        // Sutun sayisi kutu genisliginden: 1440 px'te tek satir, dar alanda (Taleplerim acik) sarar.
        <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
          <Stat n={data.totalApplications} l="toplam uygulama" />
          <Stat n={data.completeCount} l="tüm ortamlarda var" tone="ok" />
          <Stat
            n={data.totalApplications - data.completeCount}
            l="en az bir ortamda eksik"
            tone="warn"
          />
          <Stat n={data.clusters.length} l="cluster" />
          <Stat
            n={partialCount}
            l="kısmi cluster kapsamı"
            tone={partialCount ? 'warn' : undefined}
          />
        </div>
      )}

      {/* Kullanici istegi: cluster secimi tek basina yeterli degil - hangi ORTAMDA kac
          uygulama var? Sayilar data.rows (TAMAMI) uzerinden hesaplanir, ekrandaki
          filtrelenmis `rows` uzerinden DEGIL: "sadece eksigi olanlar" varsayilan olarak
          acik oldugu icin filtreli sayim ortam toplamlarini oldugundan KUCUK gosterirdi. */}
      {data && data.rows.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Ortama göre uygulama sayısı
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                <span className="font-mono">{platform}</span> cluster’ında bir uygulamanın o ortamda
                en az bir namespace’i varsa sayılır. <b>Yüzde</b> = o ortamda bulunan uygulama ÷
                platformda herhangi bir ortamda görülen <b>tüm</b> uygulamalar (
                {fmtNumber(data.rows.length)}); yani “uygulamaların yüzde kaçı bu ortamda da var”.
                Ekrandaki filtrelerden etkilenmez.
              </p>
            </div>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              toplam {fmtNumber(data.rows.length)} uygulama
            </span>
          </div>
          <div className="space-y-1.5">
            {envs.map((e) => {
              const apps = data.rows.filter((r) => (r.envs[e] || []).length > 0);
              const nsCount = data.rows.reduce((a, r) => a + (r.envs[e] || []).length, 0);
              const pct = data.rows.length ? (apps.length / data.rows.length) * 100 : 0;
              return (
                <div key={e} className="flex items-center gap-3">
                  <span className="w-14 shrink-0 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                    {e}
                  </span>
                  <span className="flex-1 h-5 rounded bg-[var(--bg-elevated)] overflow-hidden">
                    <span
                      className="block h-full bg-[var(--accent)]/70"
                      style={{ width: `${pct}%` }}
                    />
                  </span>
                  <span className="w-32 shrink-0 text-right text-xs tabular-nums text-[var(--text-secondary)]">
                    {fmtNumber(apps.length)} uygulama
                  </span>
                  <span className="w-28 shrink-0 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
                    {fmtNumber(nsCount)} namespace
                  </span>
                  <span
                    className="w-14 shrink-0 text-right text-xs tabular-nums font-semibold text-[var(--text-secondary)]"
                    title={`${fmtNumber(apps.length)} / ${fmtNumber(data.rows.length)} uygulama`}
                  >
                    %{pct.toFixed(0)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* "k/n" ifadesindeki n BURADA aciklanir. Kume sabit DEGIL, veriden cikarilir:
          platformun cluster listesi ortam ayrimi tasimaz (bkz. ocp-platforms.cjs).
          Uygulama sayilari DR gibi bilerek az kullanilan cluster'lari gorunur kilar -
          oralarda "eksik" gorunmesi cogu zaman NORMALDIR. */}
      {data && Object.values(data.envClusters || {}).some((c) => c.length > 0) && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            Ortam başına cluster'lar
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5 mb-2">
            Tablodaki <span className="font-mono">k/n</span> ifadesindeki <b>n</b> budur.
            {Object.values(data.envClusterKaynagi || {}).includes('resmi') ? (
              <>
                {' '}
                “resmi” işaretli ortamlarda n, ortamın <b>resmi cluster listesinden</b> gelir;
                uygulaması 0 olan cluster da sayılır. Listede olmayan bir cluster’da o ortamın
                namespace’i görülürse <b>beklenmeyen</b> olarak ayrıca gösterilir ve sayıya
                katılmaz. Hiç kaydı gelmeyen resmi cluster <b>veri yok</b> olarak gösterilir ve n’ye
                katılmaz — ölçülemedi, yok demek değil.
              </>
            ) : (
              <> o ortamda gerçekten namespace barındıran cluster sayısıdır.</>
            )}{' '}
            Parantez içindeki sayı o cluster'daki uygulama sayısıdır — az uygulamalı bir cluster
            (örn. DR) için "eksik" görünmesi çoğu zaman normaldir. <b>−N</b>: o ortamda bulunan ama
            bu cluster'da olmayan uygulama sayısı (ortamdaki toplam − cluster'daki). Çipe tıklayınca
            aşağıdaki tablo bu uygulamalara süzülür.
          </p>
          <div className="space-y-1.5">
            {envs.map((e) => {
              const list = data.envClusters?.[e] ?? [];
              if (!list.length) {
                return null;
              }
              return (
                <div key={e} className="flex flex-wrap items-baseline gap-1.5">
                  <span className="w-12 shrink-0 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                    {e}
                  </span>
                  {data.envClusterKaynagi?.[e] === 'resmi' && (
                    <span
                      className="text-[9px] px-1 rounded border border-sky-200 bg-sky-50 text-sky-700"
                      title="n bu ortamın resmi cluster listesinden geliyor"
                    >
                      resmi
                    </span>
                  )}
                  {list.map((c) => {
                    // FARK: ortamda olup bu cluster'da OLMAYAN uygulama sayisi. Beklenmeyen cluster
                    // icin fark anlamsiz (orada olmasi beklenmiyor); tiklayinca oradakiler suzulur.
                    const fark = c.veriYok || c.beklenmeyen ? 0 : (ortamdaSayi[e] ?? 0) - c.apps;
                    const hedef = c.veriYok
                      ? ''
                      : c.beklenmeyen
                        ? `var:${c.cluster}`
                        : fark > 0
                          ? `yok:${c.cluster}`
                          : '';
                    const secili = !!hedef && envFiltre[e] === hedef;
                    return (
                      <button
                        type="button"
                        key={c.cluster}
                        disabled={!hedef}
                        aria-pressed={secili}
                        onClick={() => {
                          envFiltreKur(e, secili ? '' : hedef);
                          if (!secili) {
                            setOnlyPartial(false);
                          }
                          // scrollIntoView DEGIL: AppLayout kok kabini da kaydirip ust cubugu ekrandan cikariyordu.
                          if (!secili && tabloRef.current) {
                            ogeyeKaydir(tabloRef.current, null, false);
                          }
                        }}
                        className={`text-[11px] px-2 py-0.5 rounded-lg border font-mono ${hedef ? 'cursor-pointer hover:underline' : 'cursor-default'} ${secili ? 'ring-2 ring-[var(--accent)]' : ''} ${c.beklenmeyen ? 'bg-amber-50 text-amber-800 border-amber-300' : ''} ${c.veriYok ? 'border-dashed' : ''}`}
                        style={
                          c.beklenmeyen
                            ? undefined
                            : {
                                borderColor: c.veriYok ? 'var(--border)' : 'var(--border-subtle)',
                                background: 'var(--bg-elevated)',
                                color: c.apps ? 'var(--text-secondary)' : 'var(--text-muted)'
                              }
                        }
                        title={
                          c.beklenmeyen
                            ? `Beklenmeyen: ${e} ortamının resmi listesinde yok ama ${c.apps} uygulamanın ${e} namespace'i burada`
                            : c.veriYok
                              ? `Veri yok: bu cluster'dan hiç kayıt gelmedi (job giriş yapamamış olabilir). Ölçülemedi — n'ye katılmadı.`
                              : `${c.apps} uygulama`
                        }
                      >
                        {c.cluster}
                        {!c.veriYok && (
                          <span className="ml-1 tabular-nums text-[var(--text-muted)]">
                            ({c.apps})
                          </span>
                        )}
                        {fark > 0 && (
                          <span
                            className="ml-1 tabular-nums font-sans font-semibold"
                            style={{ color: 'var(--status-warning-text)' }}
                          >
                            −{fmtNumber(fark)}
                          </span>
                        )}
                        {c.beklenmeyen && (
                          <span className="ml-1 text-[9px] font-sans font-semibold">
                            beklenmeyen
                          </span>
                        )}
                        {c.veriYok && (
                          <span className="ml-1 text-[9px] font-sans font-semibold">veri yok</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data && data.patterns.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-4 py-3">
          <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            En sık eksik ortam desenleri
          </div>
          <div className="flex flex-wrap gap-2">
            {data.patterns.map((p) => (
              <span
                key={p.missing.join(',')}
                className="text-[11px] px-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)]"
              >
                eksik: <b className="font-mono">{p.missing.join(', ')}</b> · {p.count} uygulama
              </span>
            ))}
          </div>
        </div>
      )}

      <div
        ref={tabloRef}
        className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] scroll-mt-4"
      >
        <table className="w-full text-sm pf-table-sticky">
          <thead>
            <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-left">
              <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">Uygulama</th>
              {envs.map((e) => (
                <th
                  key={e}
                  className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)] uppercase"
                >
                  {e}
                </th>
              ))}
            </tr>
            <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-left">
              <th className="px-3 pb-2 text-[10px] font-normal text-[var(--text-muted)]">süzgeç</th>
              {envs.map((e) => {
                const kumeler = (data?.envClusters?.[e] ?? []).filter((c) => !c.veriYok);
                return (
                  <th key={e} className="px-3 pb-2">
                    <select
                      value={envFiltre[e] ?? ''}
                      onChange={(ev) => envFiltreKur(e, ev.target.value)}
                      aria-label={`${e} sütununa göre süz`}
                      className="w-full max-w-[11rem] px-1.5 py-1 text-[11px] font-normal border border-[var(--border)] rounded-md bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      <option value="">Hepsi</option>
                      <option value="tam">Tam (n/n)</option>
                      <option value="kismi">Kısmi (tam değil)</option>
                      <option value="var">Bu ortamda var</option>
                      <option value="yok">Bu ortamda YOK</option>
                      {kumeler.map((c) =>
                        c.beklenmeyen ? (
                          <option key={c.cluster} value={`var:${c.cluster}`}>
                            {c.cluster}’de var (beklenmeyen)
                          </option>
                        ) : (
                          <option key={c.cluster} value={`yok:${c.cluster}`}>
                            {c.cluster}’de yok
                          </option>
                        )
                      )}
                    </select>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.length === 0 && <TableEmptyRow colSpan={envs.length + 1} />}
            {rows.slice(0, 500).map((r) => (
              <tr key={r.application} className="hover:bg-[var(--bg-elevated)]/60">
                <td className="px-3 py-2 font-mono text-xs text-[var(--text-primary)]">
                  {r.application}
                </td>
                {envs.map((e) => {
                  const hit = r.envs[e];
                  // Onceden hucre yalnizca VAR/YOK gosteriyordu: 5 cluster'in 1'inde
                  // olan uygulama, 5'inde olanla AYNI gorunuyordu (2026-09-10 bulgusu).
                  // Artik kac cluster'da oldugu yazili; kismi kapsam sari.
                  const { k, n, on, all, beklenmeyen, veriYok } = coverageOf(r, e);
                  const partial = k > 0 && n > 0 && k < n;
                  const cls = (() => {
                    if (!k) {
                      return 'bg-red-50 text-red-600 border-red-200';
                    }
                    if (partial) {
                      return 'bg-amber-50 text-amber-700 border-amber-200';
                    }
                    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
                  })();
                  const eksik = all.filter((c) => !on.has(c));
                  return (
                    <td key={e} className="px-3 py-2">
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-lg border tabular-nums ${cls}`}
                        title={
                          (k
                            ? `VAR: ${[...on].sort((a, b) => a.localeCompare(b)).join(', ')}` +
                              (eksik.length
                                ? `\nYOK: ${[...eksik].sort((a, b) => a.localeCompare(b)).join(', ')}`
                                : '') +
                              `\n\n${hit?.map((h) => `${h.cluster} / ${h.namespace}`).join('\n')}`
                            : `Bu ortamda hiç yok (${n} cluster tarandı)`) +
                          (veriYok.length
                            ? `\n\nVeri yok (ölçülemedi, n'ye katılmadı): ${veriYok.join(', ')}`
                            : '')
                        }
                      >
                        {k ? `${k}/${n}` : 'YOK'}
                      </span>
                      {beklenmeyen.length > 0 && (
                        <span
                          className="ml-1 text-[10px] px-1 rounded border bg-amber-50 text-amber-800 border-amber-300"
                          title={`${e} ortamının resmi cluster listesinde olmayan cluster'da da var: ${beklenmeyen.join(', ')}`}
                        >
                          +{beklenmeyen.length} beklenmeyen
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 500 && (
        <p className="text-xs text-[var(--text-muted)]">
          İlk 500 satır gösteriliyor — daraltmak için arama kutusunu kullanın ya da CSV indirin.
        </p>
      )}
    </div>
  );
}

// ── 3) INIT / DEPLOYMENT SCRIPT SAPMASI ───────────────────────────────────────────────
// Iki bakis acisi: SCRIPT bazli (bir dosya kac ayri surumle duruyor) ve SUNUCU bazli
// (bir host cogunluktan kac dosyada ayriliyor). Ikisi de ayni veriden turer.
// kind='deploy' (2026-09-18): /vhosting[8]/HYSUXSCRIPTS/*.sh - ayni ekran, ayni yanit sekli;
// tek fark veri ucu, CSV adi ve sunucuya ozel (startCustom.sh) sutununun olmamasi.
const SCRIPTS_AUDIT_META = {
  init: {
    api: (root: string) => denetimApi.initScripts(root),
    csv: 'init',
    job: 'check_initialize',
    intro:
      "İnit script'leri (/vhosting[8]/scripts/initialize) — sha512 referanstan (ekip sürümü ya da çoğunluk) sapanlar."
  },
  deploy: {
    api: (root: string) => denetimApi.deployScripts(root),
    csv: 'deployment',
    job: 'check_deployment_scripts',
    intro:
      "Deployment script'leri (/vhosting[8]/HYSUXSCRIPTS/*.sh: was_startstop.sh, was_fulldeploy_*.sh …) — sha512 çoğunluktan sapanlar."
  }
} as const;
function ScriptsAudit({ kind }: { kind: keyof typeof SCRIPTS_AUDIT_META }) {
  const meta = SCRIPTS_AUDIT_META[kind];
  const [root, setRoot] = useState('vhosting');
  const [data, setData] = useState<InitScriptsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'script' | 'host'>('script');
  const [q, setQ] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // "dosya yok" satirindaki SUNUCU LISTESI varsayilan GIZLI (kullanici talebi):
  // bu liste yuzlerce host icerebiliyor ve asil bilgi olan surum dagilimini
  // ekrandan itiyordu. Sayi hep gorunur; adlar istenince aciliyor.
  const [openMissing, setOpenMissing] = useState<string | null>(null);

  const load = useCallback(
    async (r: string) => {
      setLoading(true);
      try {
        const res = await meta.api(r);
        if (res.ok) {
          setData(res);
          setErr('');
        } else {
          setErr(res.message || 'Veri alınamadı.');
        }
      } catch (e: unknown) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [meta]
  );

  useAsyncEffect(async () => {
    await load(root);
  }, [root, load]);

  // OREVM* / ORPRV* genel envanterden AYRI (kullanici, 2026-09-24; ayni ayrim Server Hub'da).
  // Cogunluk sunucuda GENEL envanterden hesaplanir; bu sunucular AYNI cogunluga gore olculur,
  // yalnizca ayri listelenir. Ucta `special` yoksa (eski yanit / hic ozel sunucu yok) secim
  // gorunmez ve ekran eskisi gibi calisir.
  const [cls, setCls] = useState<'genel' | 'ozel'>('genel');
  const shown = useMemo(
    () =>
      cls === 'ozel' && data?.special ? ({ ...data, ...data.special } as InitScriptsResult) : data,
    [data, cls]
  );

  // startCustom.sh (sunucuya ozel) sutunu yalniz Init'te var
  const hasCustomCol = !!shown?.scripts.some((sc) => sc.perServer);
  // Ekip surumu devredeyse "Referans" + kaynak cipi; degilse (eski veri, Deployment) eski
  // "Cogunluk" basligi aynen kalir.
  const ekipVar = shown?.referenceSource === 'ekip' || shown?.referenceSource === 'karma';

  const scripts = useMemo(() => {
    if (!shown) {
      return [];
    }
    const needle = q.trim().toLowerCase();
    return shown.scripts.filter((sc) => {
      if (
        onlyDiff &&
        !sc.perServer &&
        sc.variantCount <= 1 &&
        sc.deviatingCount === 0 &&
        sc.missing === 0 &&
        !sc.unreadable &&
        !sc.crlfCount
      ) {
        return false;
      }
      if (needle && !sc.label.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [shown, q, onlyDiff]);

  const hostRows = useMemo(() => {
    if (!shown) {
      return [];
    }
    const needle = q.trim().toLowerCase();
    return shown.hostRows
      .filter((h) => {
        if (
          onlyDiff &&
          h.deviationCount === 0 &&
          h.missingCount === 0 &&
          !h.unreadableCount &&
          !h.crlfCount
        ) {
          return false;
        }
        if (needle && !h.host.toLowerCase().includes(needle)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.deviationCount - a.deviationCount || a.host.localeCompare(b.host));
  }, [shown, q, onlyDiff]);

  // OKUNAMADI (2026-11-27): hata eskiden TUM ekrani tek bir kutuyla degistiriyordu; kok secimi ve
  // Yenile de kayboluyor, okunamayan bir koke gecen kullanici sayfayi yenilemeden geri donemiyordu.
  // Arac cubugu kalir; ozet ve tablolar yerine LoadError (onceki kokun verisi yeni kokun altinda
  // gosterilmez).
  if (loading && !data && !err) {
    return <LoadingLogo />;
  }

  // Sunucu geneli dosya (appdomain.service, 2026-11-16): kokten BAGIMSIZ bolum, kok seciminin
  // USTUNDE. Sunucu her kok icin ayni icerigi doner; kok degisince bolum ayni kalir.
  // Okunamadi durumunda (err) onceki verinin bolumu de gizlenir.
  const sunucuGeneli =
    !err &&
    kind === 'init' &&
    data?.sunucuGeneli &&
    (data.sunucuGeneli.files.length > 0 ||
      !!data.sunucuGeneli.error ||
      (data.sunucuGeneli.missingColumns || []).length > 0)
      ? data.sunucuGeneli
      : null;

  return (
    <div className="space-y-3">
      {sunucuGeneli && <InitSunucuGeneli data={sunucuGeneli} />}
      <div className="flex flex-wrap items-center gap-2">
        <Select sizeVariant="sm" value={root} onChange={(e) => setRoot(e.target.value)}>
          {(data?.roots || ['vhosting']).map((r) => (
            <option key={r} value={r}>
              /{r}
            </option>
          ))}
        </Select>

        {data?.special && (
          <div className="flex gap-1 rounded-lg p-0.5 bg-[var(--bg-elevated)]">
            {(
              [
                { id: 'genel', label: 'Genel envanter', n: data.hosts },
                { id: 'ozel', label: '…EVM / …PRV', n: data.special.hosts }
              ] as const
            ).map((c) => (
              <button
                key={c.id}
                onClick={() => setCls(c.id)}
                title={
                  c.id === 'ozel'
                    ? 'Genel envanterden ayrı tutulur: çoğunluk bu sunuculardan hesaplanmaz, ama aynı çoğunluğa göre ölçülürler'
                    : 'Çoğunluk yalnızca bu sunuculardan hesaplanır'
                }
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  cls === c.id
                    ? 'bg-[var(--bg-surface)] shadow-sm text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {c.label} · {c.n}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-1 rounded-lg p-0.5 bg-[var(--bg-elevated)]">
          {(
            [
              { id: 'script', label: 'Script bazlı' },
              { id: 'host', label: 'Sunucu bazlı' }
            ] as const
          ).map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                view === v.id
                  ? 'bg-[var(--bg-surface)] shadow-sm text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <MagnifyingGlassIcon className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={view === 'script' ? 'script ara' : 'sunucu ara'}
            className="pl-8 pr-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg w-56"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyDiff}
            onChange={(e) => setOnlyDiff(e.target.checked)}
          />
          <span>Sadece farkı olanlar</span>
        </label>
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          {view === 'script' ? `${scripts.length} script` : `${hostRows.length} sunucu`}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() =>
              view === 'script'
                ? csvDownload(
                    `${meta.csv}_script_sapma_${root}`,
                    [
                      'script',
                      'sunucuya_ozel',
                      'surum_sayisi',
                      'cogunluk_hash',
                      'cogunluk_adet',
                      'sapan_adet',
                      'eksik_adet',
                      ...(kind === 'init'
                        ? [
                            'referans_kaynak',
                            'referans_hash',
                            'bicim_farki_adet',
                            'crlf_adet',
                            'okunamayan_adet'
                          ]
                        : [])
                    ],
                    scripts.map((sc) => [
                      sc.label,
                      sc.perServer ? 'EVET' : 'HAYIR',
                      sc.variantCount,
                      sc.majorityHash ? sc.majorityHash.slice(0, 16) : '',
                      sc.majorityCount,
                      sc.deviatingCount,
                      sc.missing,
                      ...(kind === 'init'
                        ? [
                            sc.referenceSource || '',
                            refHashOf(sc).slice(0, 16),
                            sc.formatOnlyCount || 0,
                            sc.crlfCount || 0,
                            sc.unreadable || 0
                          ]
                        : [])
                    ])
                  )
                : csvDownload(
                    `${meta.csv}_sunucu_sapma_${root}`,
                    [
                      'host',
                      'sapma_adedi',
                      'sapan_scriptler',
                      'eksik_adedi',
                      'eksik_scriptler',
                      'startCustom_var',
                      ...(kind === 'init' ? ['bicim_farki', 'crlf', 'okunamayan'] : [])
                    ],
                    hostRows.map((h) => [
                      h.host,
                      h.deviationCount,
                      h.deviations.join(' '),
                      h.missingCount,
                      h.missing.join(' '),
                      h.hasCustom ? 'EVET' : 'HAYIR',
                      ...(kind === 'init'
                        ? [
                            (h.formatOnly || []).join(' '),
                            (h.crlf || []).join(' '),
                            (h.unreadable || []).join(' ')
                          ]
                        : [])
                    ])
                  )
            }
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
          >
            <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            onClick={() => load(root)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
          </button>
        </div>
      </div>

      {err ? (
        <LoadError
          compact
          title="Script verisi okunamadı"
          message={err}
          onRetry={() => void load(root)}
          retrying={loading}
          testId="script-sapma-hata"
        />
      ) : (
        <>
          <div className="text-xs text-[var(--text-muted)]">
            {meta.intro} Kaynak job: <code>{meta.job}</code>
            {data?.scanDate ? ` · son tarama ${data.scanDate.split('-').reverse().join('.')}` : ''}.
            {data?.message && data.hosts === 0 && (
              <span className="ml-1 text-amber-700">{data.message}</span>
            )}
            {sunucuGeneli && sunucuGeneli.files.length > 0 && (
              <span className="ml-1">
                {sunucuGeneli.files.map((f) => f.label).join(', ')} sunucu başına tek dosya olduğu
                için bu kökün tablosunda yok; yukarıdaki “Sunucu geneli” bölümüne taşındı.
              </span>
            )}
          </div>

          {data && data.ageSource !== undefined && <InitDataAge data={data} job={meta.job} />}

          {data && (
            <div className="grid gap-3 md:grid-cols-4">
              <Stat n={shown!.hosts} l="sunucu" />
              <Stat
                n={shown!.identicalHosts}
                l={
                  shown!.referenceSource === 'ekip'
                    ? 'ekip sürümüyle uyumlu'
                    : shown!.referenceSource === 'karma'
                      ? 'referansla uyumlu'
                      : 'çoğunlukla birebir aynı'
                }
                tone="ok"
              />
              <Stat
                n={shown!.hosts - shown!.identicalHosts}
                l="en az bir script'te farklı"
                tone="warn"
              />
              <Stat n={shown!.totalVariants} l="toplam farklı sürüm" />
            </div>
          )}

          {shown && ((shown.formatOnlyHosts || 0) > 0 || (shown.crlfHosts || 0) > 0) && (
            <div className="flex flex-wrap gap-2 text-xs">
              {(shown.formatOnlyHosts || 0) > 0 && (
                <span
                  className="px-2 py-1 rounded-lg border bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border)]"
                  title="İçerik referansla aynı; yalnız satır sonu (CRLF), satır sonu boşluğu ya da son boş satır farkı var. Sapma sayılmaz."
                >
                  {fmtNumber(shown.formatOnlyHosts || 0)} sunucuda yalnız biçim farkı (sapma
                  sayılmaz)
                </span>
              )}
              {(shown.crlfHosts || 0) > 0 && (
                <span
                  className="px-2 py-1 rounded-lg border bg-amber-50 text-amber-700 border-amber-200"
                  title=".sh/.jy dosyasında CR (Windows satır sonu) var: betik #!/bin/bash\r ile çalışmayabilir."
                >
                  {fmtNumber(shown.crlfHosts || 0)} sunucuda CRLF'li betik
                </span>
              )}
            </div>
          )}

          {data && data.missingColumns.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
              Şu dosyalar için veritabanında henüz sütun yok:{' '}
              <b>{data.missingColumns.join(', ')}</b>. check_initialize job'ı yeni haliyle bir kez
              çalıştığında sütun otomatik açılır ve buraya düşer.
            </div>
          )}

          {view === 'script' ? (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full text-sm pf-table-sticky">
                <thead>
                  <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-left">
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      Script
                    </th>
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      Farklı sürüm
                    </th>
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      {ekipVar ? 'Referans' : 'Çoğunluk'}
                    </th>
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      Sapan
                    </th>
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      Yok
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {scripts.length === 0 && <TableEmptyRow colSpan={5} />}
                  {scripts.map((sc) => (
                    <React.Fragment key={sc.key}>
                      <tr
                        className="hover:bg-[var(--bg-elevated)]/60 cursor-pointer"
                        onClick={() => setOpen(open === sc.key ? null : sc.key)}
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <ChevronRightIcon
                              className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${open === sc.key ? 'rotate-90' : ''}`}
                            />
                            <span className="font-mono text-xs text-[var(--text-primary)]">
                              {sc.label}
                            </span>
                            {sc.perServer && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded border bg-violet-50 text-violet-700 border-violet-200">
                                sunucuya özel
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <VariantBadge sc={sc} />
                        </td>
                        <td className="px-3 py-2 text-xs text-[var(--text-secondary)] tabular-nums">
                          {refHashOf(sc) ? (
                            // Kirpilmis hash okunabiliyordu ama KOPYALANAMIYORDU; oysa
                            // bu degerin tek isi baska bir yerdeki hash ile karsilastirilmak.
                            // CodeChip tam degeri `title`da tutar ve tiklayinca panoya yazar.
                            <span className="inline-flex items-center gap-1 min-w-0">
                              {ekipVar && sc.referenceSource && !sc.perServer && (
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded border flex-shrink-0 ${
                                    sc.referenceSource === 'ekip'
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border)]'
                                  }`}
                                  title={
                                    sc.referenceSource === 'ekip'
                                      ? "Ekip sürümü: depodaki dosyanın (bmw_wds_scripts/initialize/files) normalleştirilmiş hash'i"
                                      : 'Ekip sürümü bilinmiyor; en yaygın sürüm referans alındı'
                                  }
                                >
                                  {sc.referenceSource === 'ekip'
                                    ? 'ekip sürümü (depo)'
                                    : 'çoğunluk'}
                                </span>
                              )}
                              <CodeChip
                                value={refHashOf(sc)}
                                label={`${refHashOf(sc).slice(0, 10)}…`}
                                wrap="truncate"
                                copyable
                              />
                              <span className="tabular-nums flex-shrink-0">
                                ·{' '}
                                {sc.referenceHash || sc.referenceNorm
                                  ? (sc.referenceCount ?? sc.majorityCount)
                                  : sc.majorityCount}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs tabular-nums">
                          {sc.perServer ? (
                            <span className="text-[var(--text-muted)]">—</span>
                          ) : sc.deviatingCount > 0 ? (
                            <span className="text-amber-700 font-semibold">
                              {sc.deviatingCount}
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">0</span>
                          )}
                          {!sc.perServer && (sc.formatOnlyCount || 0) > 0 && (
                            <span
                              className="ml-1.5 text-[var(--text-muted)]"
                              title="Yalnız boşluk/satır sonu farkı: içerik aynı, sapma sayılmaz"
                            >
                              +{sc.formatOnlyCount} biçim
                            </span>
                          )}
                          {(sc.crlfCount || 0) > 0 && (
                            <span
                              className="ml-1.5 text-amber-700"
                              title="Betikte CR var: çalışmayabilir"
                            >
                              {sc.crlfCount} CRLF
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs tabular-nums">
                          {sc.missing > 0 ? (
                            <span className="text-[var(--text-secondary)]">{sc.missing}</span>
                          ) : (
                            <span className="text-[var(--text-muted)]">0</span>
                          )}
                          {(sc.unreadable || 0) > 0 && (
                            <span
                              className="ml-1.5 text-amber-700"
                              title="Dosya var ama tarama kullanıcısı okuyamıyor (ya da hash alınamadı)"
                            >
                              +{sc.unreadable} okunamıyor
                            </span>
                          )}
                        </td>
                      </tr>
                      {open === sc.key && (
                        <tr className="bg-[var(--bg-elevated)]/60">
                          <td colSpan={5} className="px-3 py-3">
                            <div className="space-y-2">
                              {sc.variants.map((v, i) => {
                                // isReference yoksa (eski yanit / Deployment) ilk surum cogunluktur.
                                const isRef = v.isReference ?? i === 0;
                                const refIdx = sc.variants.filter(
                                  (x, j) => x.isReference ?? j === 0
                                ).length;
                                return (
                                  <div
                                    key={v.hash}
                                    className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2"
                                  >
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                          sc.perServer
                                            ? 'bg-violet-50 text-violet-700 border-violet-200'
                                            : isRef
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : 'bg-amber-50 text-amber-700 border-amber-200'
                                        }`}
                                      >
                                        {sc.perServer
                                          ? `sürüm ${i + 1}`
                                          : isRef
                                            ? sc.referenceSource === 'ekip'
                                              ? 'ekip sürümü'
                                              : 'çoğunluk'
                                            : `farklı sürüm ${i + 1 - refIdx}`}
                                      </span>
                                      <span className="font-mono text-[11px] text-[var(--text-muted)] break-all">
                                        {v.hash.slice(0, 32)}…
                                      </span>
                                      <span className="text-xs text-[var(--text-muted)] tabular-nums ml-auto">
                                        {v.count} sunucu
                                      </span>
                                    </div>
                                    <div className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono break-words">
                                      {v.hosts.slice(0, 40).join(', ')}
                                      {v.hosts.length > 40 && ` … (+${v.hosts.length - 40})`}
                                    </div>
                                    {(v.rawVariants || []).length > 1 && (
                                      <div className="mt-2 space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
                                        <div className="text-[10px] text-[var(--text-muted)]">
                                          Aynı içerik, {v.rawVariants!.length} farklı bayt biçimi
                                          (satır sonu / boşluk)
                                          {!sc.perServer && isRef
                                            ? ' — referansla aynı içerik, sapma sayılmaz:'
                                            : sc.perServer
                                              ? ':'
                                              : ' — içerik referanstan farklı, bu sunucular sapan sayılır:'}
                                        </div>
                                        {v.rawVariants!.map((rv) => (
                                          <div
                                            key={rv.hash}
                                            className="flex items-start gap-2 text-[11px]"
                                          >
                                            <span className="font-mono text-[var(--text-muted)] flex-shrink-0">
                                              {rv.hash.slice(0, 16)}…
                                            </span>
                                            <span className="tabular-nums text-[var(--text-muted)] flex-shrink-0">
                                              {rv.count} sunucu
                                            </span>
                                            <span className="font-mono text-[var(--text-secondary)] break-words">
                                              {rv.hosts.slice(0, 12).join(', ')}
                                              {rv.hosts.length > 12 &&
                                                ` … (+${rv.hosts.length - 12})`}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                              {(sc.crlfHosts || []).length > 0 && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                                  <b>CRLF:</b> {sc.crlfHosts!.slice(0, 40).join(', ')}
                                  {sc.crlfHosts!.length > 40 &&
                                    ` … (+${sc.crlfHosts!.length - 40})`}
                                  <span className="ml-1">
                                    — betikte Windows satır sonu var, #!/bin/bash\r ile
                                    çalışmayabilir.
                                  </span>
                                </div>
                              )}
                              {(sc.unreadableHosts || []).length > 0 && (
                                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2 text-[11px]">
                                  <span className="text-[10px] px-1.5 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200 mr-2">
                                    okunamıyor
                                  </span>
                                  <span className="font-mono text-[var(--text-secondary)] break-words">
                                    {sc.unreadableHosts!.slice(0, 40).join(', ')}
                                    {sc.unreadableHosts!.length > 40 &&
                                      ` … (+${sc.unreadableHosts!.length - 40})`}
                                  </span>
                                </div>
                              )}
                              {sc.missing > 0 && (
                                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] px-1.5 py-0.5 rounded border bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border)]">
                                      dosya yok
                                    </span>
                                    <span className="text-xs text-[var(--text-muted)] tabular-nums ml-auto">
                                      {sc.missing} sunucu
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        // Bu blok ACILMIS satirin ICINDE; tiklama yukari
                                        // yayilirsa ust satir kapanir ve liste hic gorunmez.
                                        e.stopPropagation();
                                        setOpenMissing(openMissing === sc.key ? null : sc.key);
                                      }}
                                      className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                                    >
                                      {openMissing === sc.key
                                        ? 'sunucuları gizle'
                                        : 'sunucuları göster'}
                                    </button>
                                  </div>
                                  {openMissing === sc.key && (
                                    <div className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono break-words">
                                      {sc.missingHosts.slice(0, 40).join(', ')}
                                      {sc.missingHosts.length > 40 &&
                                        ` … (+${sc.missingHosts.length - 40})`}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full text-sm pf-table-sticky">
                <thead>
                  <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-left">
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      Sunucu
                    </th>
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      {data?.referenceSource && data.referenceSource !== 'cogunluk'
                        ? 'Referanstan sapan'
                        : 'Çoğunluktan sapan'}
                    </th>
                    <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                      Eksik
                    </th>
                    {hasCustomCol && (
                      <th className="px-3 py-2 text-xs font-semibold text-[var(--text-muted)]">
                        startCustom.sh
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {hostRows.length === 0 && <TableEmptyRow colSpan={hasCustomCol ? 4 : 3} />}
                  {hostRows.slice(0, 500).map((h) => (
                    <tr key={h.host} className="hover:bg-[var(--bg-elevated)]/60 align-top">
                      <td className="px-3 py-2 font-mono text-xs text-[var(--text-primary)] whitespace-nowrap">
                        {h.host}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {h.deviationCount === 0 && !h.crlfCount && (
                            <span className="text-[11px] px-2 py-0.5 rounded-lg border bg-emerald-50 text-emerald-700 border-emerald-200">
                              aynı
                            </span>
                          )}
                          {h.deviations.map((d) => (
                            <span
                              key={d}
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200"
                            >
                              {d}
                            </span>
                          ))}
                          {(h.crlf || []).map((d) => (
                            <span
                              key={`crlf-${d}`}
                              title="Betikte CR (Windows satır sonu) var: çalışmayabilir"
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-red-50 text-red-700 border-red-200"
                            >
                              {d} · CRLF
                            </span>
                          ))}
                          {(h.formatOnly || []).map((d) => (
                            <span
                              key={`fmt-${d}`}
                              title="Yalnız boşluk/satır sonu farkı: içerik referansla aynı, sapma sayılmaz"
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border)]"
                            >
                              {d} · biçim
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {h.missingCount === 0 && !h.unreadableCount ? (
                          <span className="text-xs text-[var(--text-muted)]">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {h.missing.map((d) => (
                              <span
                                key={d}
                                className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border)]"
                              >
                                {d}
                              </span>
                            ))}
                            {(h.unreadable || []).map((d) => (
                              <span
                                key={`ur-${d}`}
                                title="Dosya var ama tarama kullanıcısı okuyamıyor"
                                className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200"
                              >
                                {d} · okunamıyor
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      {hasCustomCol && (
                        <td className="px-3 py-2">
                          {h.hasCustom ? (
                            <span
                              className="text-[11px] font-mono text-violet-700"
                              title={h.customHash || ''}
                            >
                              {(h.customHash || '').slice(0, 10)}…
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">yok</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {view === 'host' && hostRows.length > 500 && (
            <p className="text-xs text-[var(--text-muted)]">
              İlk 500 satır gösteriliyor — daraltmak için arama kutusunu kullanın ya da CSV indirin.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Referans hash'i: ekip surumu (ham, yoksa norm) > cogunluk. Eski yanitta yalniz cogunluk. */
function refHashOf(sc: InitScriptStat): string {
  return sc.referenceHash || sc.referenceNorm || sc.majorityHash || '';
}

// Verinin yasi (2026-11-14): AWX job 13418 /sw'ye yazamadigi icin tablolar haftalarca
// yenilenmedi ve ekran eski hash'leri guncel gibi gosterdi ("ayni surum ama farkli gorunuyor").
// Yas her zaman gorunur; 2 gunden (48 saat) eski ya da bilinmiyorsa uyari tonunda.
const INIT_STALE_DAYS = 2;
function InitDataAge({ data, job }: { data: InitScriptsResult; job: string }) {
  const days = data.ageDays;
  const minutes = data.ageMinutes;
  const known = !!data.loadedAt && days !== null && days !== undefined;
  const old = known && (minutes ?? (days as number) * 1440) > INIT_STALE_DAYS * 1440;
  const stale = !known || old;
  const ne = !known
    ? ''
    : (days as number) >= 1
      ? `${days} gün önce`
      : minutes !== null && minutes !== undefined && minutes >= 60
        ? `${Math.floor(minutes / 60)} saat önce`
        : 'az önce';
  const kaynak =
    data.referenceSource === 'ekip'
      ? 'ekip sürümü (depo)'
      : data.referenceSource === 'karma'
        ? 'ekip sürümü (depoda olan dosyalar), diğerlerinde çoğunluk'
        : 'çoğunluk (ekip sürümü henüz yüklenmedi)';
  return (
    <div
      className={`rounded-xl border px-4 py-2.5 text-xs space-y-1 ${
        stale
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
      }`}
    >
      <div>
        {known ? (
          <>
            {old ? (
              <>
                <b>
                  Veri {days} gün önce yüklendi — <code>{job}</code> işi çalışmıyor olabilir.
                </b>{' '}
                Son yükleme: {data.loadedAt}. Sonuçlar güncel olmayabilir; AWX'te son koşunun
                durumuna bakın.
              </>
            ) : (
              <>
                Veri <b>{ne}</b> yüklendi ({data.loadedAt}).
              </>
            )}
          </>
        ) : (
          <>
            Verinin yaşı bilinmiyor (eski yükleyici); sonuçlar güncel olmayabilir.{' '}
            <code>{job}</code> job'ı yeni haliyle bir kez çalışınca yükleme zamanı burada görünür.
          </>
        )}
      </div>
      {data.referenceSource && (
        <div className={stale ? '' : 'text-[var(--text-muted)]'}>
          Referans: {kaynak}.{' '}
          {data.detailAvailable
            ? 'Yalnız boşluk/satır sonu farkı olan kopyalar sapma sayılmaz.'
            : 'Ayrıntı tablosu yok: ham sha512 karşılaştırılıyor, boşluk/satır sonu farkı da ayrı sürüm sayılır.'}
        </div>
      )}
      {data.extrasError && (
        <div>
          Ayrıntı tabloları okunamadı ({data.extrasError}); ham hash ve çoğunlukla gösteriliyor.
        </div>
      )}
    </div>
  );
}

function VariantBadge({ sc }: { sc: InitScriptStat }) {
  const n = sc.variantCount;
  // Tek surum ama referans (ekip surumu) o degil: tum filo sapiyor - yesil gosterilmez.
  const tumuSapiyor = !sc.perServer && n <= 1 && sc.deviatingCount > 0;
  const cls = sc.perServer
    ? 'bg-violet-50 text-violet-700 border-violet-200'
    : tumuSapiyor
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : n <= 1
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : n <= 3
          ? 'bg-amber-50 text-amber-700 border-amber-200'
          : 'bg-red-50 text-red-700 border-red-200';
  return (
    <span className={`text-[11px] px-2 py-0.5 rounded-lg border tabular-nums ${cls}`}>
      {n === 0 ? 'hiç yok' : `${n} sürüm`}
      {tumuSapiyor && ' · referans değil'}
    </span>
  );
}

// `hint`: sayinin NE OLDUGUNU tek cumlede soyler. Etiketler kisa olmak zorunda
// (kutuya sigmali) ama kisa etiket cogu zaman belirsiz kaliyordu - "Toplam" neyin
// toplami? Aciklama etiketin ALTINDA duruyor, fare ipucunda gizli degil.
function Stat({ n, l, tone, hint }: { n: number; l: string; tone?: 'ok' | 'warn'; hint?: string }) {
  const color =
    tone === 'ok'
      ? 'text-emerald-600'
      : tone === 'warn'
        ? 'text-amber-600'
        : 'text-[var(--text-primary)]';
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
      <div className={`text-2xl font-bold tabular-nums ${color}`}>{fmtNumber(n)}</div>
      <div className="text-xs text-[var(--text-secondary)] mt-0.5">{l}</div>
      {hint && <div className="text-[10px] text-[var(--text-muted)] mt-1 leading-snug">{hint}</div>}
    </div>
  );
}
