# Değişiklik Günlüğü (`CHANGELOG.md`)

Format [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) esas alınarak hazırlanmıştır.

## [Unreleased]

### Security (Uç–yetki matrisi ve fail-closed kimlik kapısı, 2026-12-22)

- **Yeni bekçi `uc-yetki-matrisi.test.js`:** sunucu DB'siz, tüm modülleriyle gerçek bir alt süreçte açılır. Express yığınındaki her uç (bugün 655) oturumsuz çağrılır.
  - Ret dışında yanıt veren her uç gerekçeli izin listesinde olmalı (bugün 11: yoklama, giriş/çıkış, giriş ekranı markası).
  - Bayat izin girdisi, atlanan modül ve boş uç listesi de kırmızı.
  - `route-auth-order.test.js` kaynak metnine bakıyordu; bu bekçi davranışı ölçer.
- **Fail-open kimlik kapısı kapandı:** dynatrace, instana, splunk, kibana ve ai-analyst, auth modülü yüklenemezse `requireAuth`'u geçir işlevine düşürüyordu.
  - `/health` uçları görünürlükten muaf, kibana'da görünürlük kapısı yok; bu uçlar o durumda oturumsuz açılırdı.
  - Kapı artık doğrudan yükleniyor; yüklenemezse modül açılmaz. Bugün auth zorunlu modül olduğu için durum tetiklenmiyordu.
  - Yeni AZ3 (`authz-fail-closed.test.js`) bir kapı değişkenine geçir işlevi atanmasını yasaklar.
- **Kullanıcı yazma yetkisi daraltıldı** (görünürlük kapalı uç matrisi, admin olmayan kullanıcı boyutu):
  - Nöbet listesi yazma uçları (`/api/duty-roster/upsert`, `/import`, `DELETE /:id`) yalnız Admin. Liste Dashboard nöbetçi kartının yedek kaynağı; Nöbet sayfasını gören her kullanıcı oradaki adı ve telefonu değiştirebiliyordu. Arayüz bu uçları çağırmıyor.
  - Dynatrace ve Instana önbellek silme uçları yalnız Admin (kodda "admin" yazıyordu, kapı `requireAuth`'tu).

### Added (Admin › Ansible: AWX sunucusu için şifreli token, 2026-12-21)

- Her AWX sunucusuna token alanı: token AWX'te doğrulanır (sahibi, yazma izni), `ansible_awx_servers` tablosuna şifreli yazılır. Şifreleme anahtarı yoksa kayıt reddedilir.
- Şifreyi tablodan silme: token kaydederken tek adımda ya da sonradan ayrı düğmeyle; yalnız kayıtlı token yeniden okunup doğrulanırsa siler. Token başka hesaba aitse ya da yazma izni ölçülemezse onay ister.
- Portal açılırken veritabanına ulaşılamazsa AWX sunucu listesi 30 saniyede bir yeniden denenir.
- AWX kayıtlı token'ı reddederse (401) sunucu satırında uyarı çıkar. `.env`'den ilk kurulum artık tabloya düz metin sır yazmaz.

### Security (Sızıntı temizliği ve yeni bekçiler, 2026-12-21)

- **İstek:** public repoda her dosya, satır ve karakter taransın; iç bilgi kalmasın.
- **Ağaçta kalan gerçek değerler kurgusallaştırıldı** (değerler burada yazılmaz):
  - Üretim uygulama adları: 12 dosya, beşi üretim kodu / playbook yorumu ve örnek metni. Yapıyı koruyan takma adlar kullanıldı (`-v0`, `-prod`, `-ch` ekleri aynı), örüntü testleri aynı davranıyor.
  - Bir ekip üyesinin kurumsal kullanıcı adı ve adı: testlerde kurgusal kullanıcı; yorumlarda ve belgelerde kişi adı yerine rol ("proje sahibi").
- **K17 yerel sözlük:** gerçek kurum ayarının değerleri ve git dışındaki ek sözlük (ekip kullanıcı adları) aranır.
  - Sözlük repoya yazılmaz, özeti bile.
  - Ana çalışma ağacının `.ai-workspace/ic-ad/` dizininden (worktree'den de) okunur. Yoksa bekçi "yerel sözlük yok" der.
- **K18 ek desenler:** ortam ekli sır adları (`…TOKEN_PROD`, `…API_KEY_2`) ve adreste `?auth=` / `?apikey=` belirteci.
- **K21 (yeni):** CI'da ikinci, bağımsız sır tarayıcısı. gitleaks, sürüm ve digest sabit; ağ kapalı; değer gizli.
- **K22 (yeni):** PR başlığı ve gövdesi K17 + K18 ile taranır (`--metin` kipi; `#` başlık satırları dahil). Gövde sonradan düzenlenirse `pr-metni.yml` yeniden tarar.
- **`.gitignore`:** gerçek kurum ayarı adları (`deploy/kurum-ayari.json`, `*.uretim.json`) ve anahtar deposu uzantıları.
- **AWX sunucu adları kurum ayarına taşındı (`awx.*`, `server/ansible/awx-adlari.cjs`):** Dashboard kuyruk kartı, envanter yenileme ve Self Servis Taşıma varsayılan çifti adları artık koddan değil kurum ayarından okur. Belge: `docs/KURUM-AYARI.md`. **Dağıtım:** üretim kurum ayarına `awx` bölümü eklenmeli; yoksa kuyruk kartı tüm sunucuları sorar, envanter yenileme "sunucu bulunamadı" der.
- **Kod güvenlik incelemesi düzeltmeleri:**
  - **OpsX komut enjeksiyonu:** namespace ve uygulama adı istemciden gelip bastion'da kabuğa giriyordu; yalnız `,` ve `;` reddediliyordu. Artık Kubernetes ad biçimi zorunlu (Portal). İkinci katman: OpsX playbook'larında istemci kaynaklı değerler `| quote` ile giriyor (değişen 5 playbook AWX'e kopyalanmalı). Test: KE1, KE2.
  - **Sembolik bağ:** LogX ve OpsX indirmede staging kök denetimi `realpath` ile yapılıyor; kök dışını gösteren bağ servis edilmiyor.
  - **Sabit zamanlı karşılaştırma:** yerel giriş parolası ve güvenilir başlık gizlisi `esitSabitZaman` (sha256 + `timingSafeEqual`) ile karşılaştırılıyor.
  - **Oturumsuz health:** `/api/ansible/health`, `/api/logx/health` ve `/api/inventory/health` oturumsuz çağırana yalnız `ok` / `service` döner (SY1, SY5).

### Added (Server Hub › EAR Temizliği: içi dolu sahipsiz EAR / WAR'lar, 2026-12-17)

- Hiçbir JVM'e bağlı olmayan EAR (domain.xml'de tanımı yok) artık aday: içindeki WAR'larla birlikte toplu ön kontrol, teyit, yedekle ve sil. Tanımı duran EAR engelli görünür.
- Neden süzgeci ve "İlk 50 adayı seç" düğmesi; toplu teyitte WAR adları ve WAR'lı EAR sayısı.
- WAR'lı EAR yalnız host controller çalışırken, domain controller aynı sunucudayken ve son 7 günde değişmemişse silinir; standalone JBoss, sembolik bağ ya da takma yol varsa reddedilir.
- AWX'te güncel server_hub paketi gerekir (`ear_war_allowed`); eski paket WAR'lı EAR'ı reddeder, silmez. Sahada doğrulanmadı.

### Added (Server Hub › Kapsama: envanterde olmayan sunucuların listesi, 2026-12-17)

- "N sunucu taramada çıktı ama envanterde yok" notundaki sayıya tıklayınca sunucular ürünleri ve son tarama tarihiyle listelenir.

### Fixed (Server Hub › Kapsama: taranan sunucular "erişilemeyen" sayılmaz, 2026-12-17)

- EVM / PRV sunucuları taranıyor ama ana kartlara girmiyor; Kapsama tablosu bu yüzden onları "erişilemeyen" gösteriyordu. Artık veri çekilmiş sayılır (sunucu, ürün ve JVM satırları).
- Son koşuda erişilemeyen ya da veri vermeyen sunucu, dünkü verisi dursa da veri çekilmiş sayılmaz.
- Sütunun adı "Veri gelmeyen" oldu; sayıya tıklayınca sunucular nedenine göre listelenir (bağlanılamadı, veri gelmedi, yazılamadı, son taramada yok, hiç taranmadı, ürün görülmedi). Sahada doğrulanmadı.

### Removed (Application Hub: veri kaynağı çerçevesi, 2026-12-17)

- Application Hub açılış sayfasındaki "Kaynak" çerçevesi ve içindeki "ayrıntı" / "Şimdi çalıştır" düğmeleri kaldırıldı. Aynı işler Admin › Veri İşleri'nde durur.

### Fixed (Veri kaynağı şeridi: "son koşu okunamadı" sebebini söyler, 2026-12-17)

- Son zamanlanmış koşuyu arayan ikinci AWX okuması düşünce bütün satır "son koşu okunamadı" oluyordu; artık ilk liste geçerli kalır, sebep "Şimdi çalıştır" ipucunda ve hata mesajında yazar.
- "Son koşu okunamadı" yazısının yanında asıl sebep görünür (AWX hatası, şablon bulunamadı, birden çok şablon); sunucu günlüğüne de düşer. Sahada doğrulanmadı.

### Fixed (Server Hub: erişilemeyen sunucu izi yükleyiciye ulaşır, 2026-12-16)

- İlk tam taramada 14 erişilemeyen sunucu (DNS'te yok) `LoadIssues`'a yazılmadı (`hosts_unreachable: 0`). Ansible tarafında liste artık ayrı dosyadan değil, yükleyicinin stdin'inden gider (ortam değişkeni `dzdo` komut satırına gömüldüğü için 128 KiB sınırına takılırdı). Tarama görevi hata veren sunucu (ör. `dzdo` zaman aşımı) da "sunucudan veri gelmedi" olarak listelenir. Yükleyici girdi sayısını her koşuda basar.
- Portal: yalnız veri kataloğunun yükleyici satır başvuruları güncellendi (`server/katalog/tablolar.json`); eskiden beri yanlış satırı gösteren üç başvuru (Hosts, JvmErrors, LoadIssues) ve saklama notu kendi DDL / sabit satırına düzeltildi. Sahada doğrulanmadı.

### Changed (Retirement: "Şimdi çalıştır" OCO'ya hiç gitmez, 2026-12-16)

- PROD STOP'ta "Şimdi çalıştır" seçilince OCO kaydı okunmaz, pencere ve tarih denetlenmez; kayıtta OCO numarası olması da gerekmez. Olaya `simdi_calistir` izi yazılır. Önceki davranışta OCO yine okunuyordu, yalnız saat kısıtı atlanıyordu.
- OCO yalnız "OCO penceresine zamanla" yolunda kullanılır. Kayıt açarken OCO artık isteğe bağlı; OCO'suz PROD kaydında onay penceresi yalnız "Şimdi çalıştır"ı sunar.
- Ön kontrol ("Retirement'ı başlat") PROD hedefte OCO istemez (`server/retirement/index.cjs`, `RetirementTab.tsx`; testler TD9, TD9b, RE3b).

### Fixed (Veri İşleri: "Şimdi çalıştır" gece koşusunu bulur, 2026-12-16)

- "Yeniden başlatılabilecek tam koşu yok" uyarısı, gece koşusu varken de çıkıyordu. İki sebep düzeltildi:
  - Survey'in boş bırakılan `target_hosts` sorusu (tüm filo) seçimli koşu sayılıyordu; artık yalnız dolu hedef değeri ya da Limit seçimli sayılır.
  - Portal'ın seçili sunucu taramaları ve toplu işleri gece koşusunu son 20 koşunun dışına itiyordu; bu durumda son zamanlanmış koşu ayrıca okunur.
- Uyarı metni sebebi söyler (`server/ansible/runner.cjs`, `server/audit/veri-isleri.cjs`; testler VS8, VS9).

### Fixed (Toplu Auto-Start: "Tarama eski / zaten hedefte" uyarısı tekrar etmez, 2026-12-16)

- **Kullanıcı:** "Toplu Auto-Start sayfasında 'Tarama eski / zaten hedefte' uyarısı çıkıyor bu ne demek? taramayı nasıl yenileyeceğim? ... 2 saattir aynı uyarıyı alıyorum"; ardından "Toplu Auto-Start uyarısını da düzelt".
- **Kök neden:** Plan işi JVM'in canlı auto-start'ını jboss-cli ile okuyup zaten hedefte bulunca (SKIP) öğe düşüyordu, ama bu sonuç doğrulama katmanına yazılmıyordu (yalnız uygulama işinin sonucu yazılıyordu). Aday listesi gece taramasından geldiği için aynı JVM gece taramasına kadar listede kaldı; her yeni planda aynı uyarı tekrarlandı.
- **Düzeltme:** Plan SKIP'i doğrulanmış sayılır (`autostart-dogrulama.cjs` `planDogrulandi`). Yalnız öğenin seçildiği taramayla aynı tarama hâlâ geçerliyse yazılır. JVM aday listesinden "plan işi #N canlı değeri zaten hedefte okudu — işlem gerekmez, tarama bekleniyor" nedeniyle çıkar. Yeni tarama yüklenince tarama yine tek kaynaktır.
- Öğe nedeni ve kümenin "ne yapılır" metni bunu söyler; taramayı hemen güncellemek için satırdaki "Şimdi tara" ya da paneldeki "Yeniden tara" gösterilir.
- **Bekçi:** `toplu-autostart.test.js` TA3 (genişletildi), TA3e.
- **Sahada doğrulanmadı.**

### Changed (Server Hub: erişilemeyen sunucu ilk gece işaretlenir, 2026-12-16)

- **Kullanıcı isteği:** Retirement sorusundaki 3. öneri ("3. öneriyi de uygular mısın?"): tarama bir sunucuya erişemediğinde o gün dünkü veri taze sayılmasın, öneri ya da işlem üretilmesin.
- **Ansible (`bmw_automation_folder/server_hub`):** tarama bu koşuda veri getiremeyen sunucuları `server_hub_unreachable.tsv`'ye yazar (`HOST_UNREACHABLE`: AWX erişemedi; `SCAN_NO_OUTPUT`: erişildi ama satır gelmedi). Yükleyici bunları `dbo.Server_Hub_LoadIssues`'a işler; dışlama oranını ve çıkış kodunu etkilemez.
- **Portal:** mevcut `LOAD_EXCLUDED` kapısı bu satırları okur; sunucu o gün taze sayılmaz, eylem önerilmez. Bulgu metni "yüklenemedi" yerine "Son taramada sunucuya erişilemedi" der. Tarama işi sonucunda "N sunucuya erişilemedi ya da veri gelmedi" bilgi satırı çıkar (sorun sayılmaz). Ertesi gün sunucu her zamanki gibi "taramadan düşen" olur.
- **Bekçi:** `kalinti-dusen.test.js` KD8, `ui-v2.test.js` D1-U04; Ansible `check_server_hub_loader.py` L30, `check_server_hub.py` G8/ER.
- **Sahada doğrulanmadı:** `sh_me.unreachable` kaydı gerçek Ansible'da denenmedi (Jinja ifadeleri taklit ortamda sınandı).

### Changed (Server Hub: erişilemeyen sunucularda Retirement ayrımı, 2026-12-16)

- **Kullanıcı sorusu:** "retire olmuş sunucular halen Server Hub'da bir şekilde sayılara dahil oluyor olabilir mi? ulaşılamayan erişilemeyen sunucular büyük ihtimalle retire olmuş oluyor".
- **Neden:** Portal'da Retirement sunucu değil uygulama düzeyinde tutulur; Server Hub erişilemeyen sunucuyu retire edilmiş olandan ayırmıyordu. Kapsama panelinin paydası `dbo.Inventory`'nin tamamı olduğu için envanterden silinmemiş retire sunucuları "Erişilemeyen" sayısını büyütüyor, kapsama yüzdesini düşürüyordu.
- **Tanım:** İptal edilmemiş bir Retirement kaydında en az bir uygulaması durmuş sunucu "Retirement'ta" sayılır. Bu, sunucunun kapatıldığını kanıtlamaz; "beklenen olabilir" ipucudur.
  - Sayılan hedef durumları: durduruldu, silme sürüyor, silindi, silme başarısız, geri alma başarısız.
  - Sayılmayanlar: planlı ya da süren durdurma, durdurma başarısız, geri açılıyor, geri alındı.
- **Metin:** Sayılara ek getirilmez ("2 tanesi Retirement'ta"); hiçbiri Retirement'ta değilse "beklenmedik olabilir" denir.
- **Kapsama paneli:** Sayılar değişmez. "Sunucu (tümü)" satırının Erişilemeyen hücresinin altında kaçının Retirement'ta olduğu yazar. Altındaki notta kaç sunucunun açıklanmamış kaldığı ve Retirement'takiler hariç kapsama yüzdesi gösterilir; sunucu adları ipucunda.
- **"Taramadan düşen" bandı:** Kaçının Retirement'ta olduğunu söyler. Listede Retirement'ta olmayan (beklenmedik) sunucular üstte, Retirement'takiler kayıt no'larıyla altta.
- Retirement okunamazsa iki yer de "ayrılamadı" der; 0 uydurulmaz.
- **Bekçi:** `server/server-hub/__tests__/kalinti-dusen.test.js` KD5–KD7, `src/components/server_hub/__tests__/server-hub-ozet.test.tsx` SO7.
- **Sahada doğrulanmadı.**

### Added (Kopya Durumu toplu işlem, 2026-12-16)

- **Kullanıcı isteği:** "Server Hub -> Kopya Durumu sayfasında toplu işlem yapabilmek istiyorum". Kararlar: işlem satır düğmesinin aynısı (durdur + auto-start kapat); PROD da girer; bir grup başarısızsa o grup atlanır, devam edilir.
- **Ekran:**
  - Sunucunun UYGUN dediği satırlarda seçim kutusu var. Üstteki çubuk seçili grup sayısını, toplam JVM'i (`n / 20`) ve PROD grup sayısını gösterir.
  - "Uygunların hepsini seç" yalnız ekrandaki (süzülmüş) satırları seçer.
  - "Toplu durdur + auto-start kapat" toplu paneli açar: grup başına plan tablosu ve toplam özet.
- **Akış:** satır düğmesiyle aynı sıra izlenir: önizleme taraması → plan → onay → uygulama.
  - Bütün grupların sunucuları tek taramada yeniden okunur.
  - Kararı değişen grup plandan düşer; öteki gruplar devam eder.
- **Sınırlar:**
  - Tek işte en çok 20 JVM (sabit) ve 100 grup.
  - Tür başına tek aktif iş kuralı aynen geçerli.
- **PROD:** tek onay istenir: kırmızı kutu işaretlenir ve `<n> PROD GRUP` ifadesi elle yazılır. Sunucu bunu oluşturmada ve onayda doğrular; onayda yalnız plandan geçen prod gruplar sayılır.
  - Ekranın listesi bayatsa ve sunucu farklı sayıda PROD grup sayarsa, pencere sunucunun saydığı ifadeyle yeniden açılır.
- **Hata:**
  - Bir grupta durdurma başarısızsa yalnız o grubun kalan kopyaları atlanır, sıra sonraki gruba geçer.
  - Sonucu bilinmeyen bir AWX işi ise bütün işi durdurur.
- **API:** `POST /api/server-hub/kopya-kapat` gövdesi `anahtarlar[]` kabul eder; `GET /kopya-kapat/:id` yanıtına `toplu` ve `gruplar` eklendi, öğelere `anahtar` ve `app` eklendi.
- **Bekçi:** `server/server-hub/__tests__/kopya-kapat.test.js` KK28–KK33, `kopya-kapat-paneli.test.tsx` KKP11–KKP13, `kopya-durumu-tab.test.tsx` KDT12.
- **Sahada doğrulanmadı.**

### Added (Noel teması + kar yağışı, 2026-12-16)

- **Kullanıcı isteği:** "Noel'e özel hafif bir noel teması getirmeni ve üstten hafif bir kar yağışı eklemeni rica ediyorum".
- **Ne zaman:** Tema yalnız 15 Aralık – 6 Ocak arasında görünür (`src/utils/noel.ts`); sezon bitince kendiliğinden kapanır, her yıl aynı pencerede yeniden açılır.
- **Ne görünür:**
  - Üst bandın altında ince kırmızı / yeşil / altın şerit.
  - Üstten hafif kar yağışı (`KarYagisi`, 36 tane). Yalnız transform animasyonu var; katman hiçbir tıklamayı engellemez.
- **Kapatma:** Üst banttaki kar tanesi düğmesi kar yağışını açıp kapatır. Tercih kullanıcı başına saklanır (`bmw-kar`; yerel + sunucu).
- **Hareket azaltma** tercihi açıksa kar hiç çizilmez.
- **Ek istek (aynı gün):** "kar efekti gerçekten o meşhur yıldız benzeri kar tanesi görünümünde olsun ek olarak kilit ekranında da gözüksün. BMW Portal yazısı veya simgesinin üzerinde de noel baba şapkası olsun".
  - Kar taneleri artık altı kollu, dallı kar kristali; düşerken yavaşça döner.
  - Giriş ekranında da kar yağar (koyu zemine uygun açık ton).
  - Üst banttaki ve giriş ekranındaki logonun üstünde Noel Baba şapkası (`NoelSapkasi.tsx`); yalnız sezonda.
- **Bekçi:** `src/__tests__/noel-temasi.test.tsx` NT1–NT10.

### Changed (Hub menüsünde dönen ışık kaldırıldı, 2026-12-16)

- **Kullanıcı isteği:** "Hub sekmelerinin etrafında dönen ışığı kaldırmanı sadece parlaklığı bırakmanı rica ediyorum".
- Sol menüdeki Hub öğelerinde (Nginx, Server, Crypto, BMW, Application Hub) dönen `conic-gradient` çerçeve ışığı kaldırıldı.
- "Hub" sözcüğünün parlaması ve sabit ince çerçeve kaldı.
- **Bekçi:** `nginx-console.test.js` dönen ışığın geri gelmesini kırmızı yapar.

### Changed (Application Hub herkese açık, 2026-12-16)

- **Kullanıcı isteği:** "Application Hub'ı genel herkesin kullanımına açmanı rica ediyorum" + "Application Hub'ın sahip olduğu tüm özellikleri devreye alabiliriz".
- **Yetki:** Sunucu kapısı `requireAdmin` yerine `requireAuth` oldu. Oturum açan herkes tüm uçlara ulaşır: arama, ayrıntı, OCP canlı okuma, JVM parametresi, toplu JVM karşılaştırma.
- **JVM parametresi uygulaması** kendi ek kapılarını korur: onay metni ve PROD'da OpsX Smart onayı.
- **Retire düğmesi** Admin'de kaldı; Retirement modülü Admin'e kapalı.
- **Görünürlük:** Seed `AppHub` için Admin + User yazıyor. Kurulu ortamlar için tek seferlik, işaretli migration `openAppHubToUsers` User rol kuralını ekler; sonradan Admin ekranından yapılan daraltmayı ezmez.
- **Bekçiler:** `server/db/__tests__/apphub-herkese-acik.test.js` AA1–AA4; AH7, JK12, JP8, JKU1/2 yeni karara çevrildi.
- **Bilinen tutarsızlık:** Nginx Hub › SPA Özet'teki OCP↔Nginx kartı "App Hub verisi" gerekçesiyle hâlâ yalnız Admin'e açık.

### Fixed (OCO kaydı okuması: zaman aşımı 45 sn + zaman aşımında bir yeniden deneme, 2026-12-16)

- **Sorun:** BMW Hub > Retirement'ta PROD stop adımında gün boyu ara ara `OCO servisine ulaşılamadı: Headers Timeout Error` çıkıyordu.
  - Bağlantı kuruluyor ama OCO yanıt başlığını 15 sn içinde göndermiyor; kullanıcı düğmeye yeniden basmak zorunda kalıyordu.
- **Çözüm:**
  - `OCO_TIMEOUT_MS` varsayılanı 15000'den 45000'e çıktı.
  - OCO kaydı okuması (`server/oco/client.cjs`) yalnız zaman aşımında bir kez daha dener. HTTP hata kodları ve öteki ağ hataları yeniden denenmez; iki deneme de düşerse mesajda `(2 deneme)` yazar.
  - Tek okumada en kötü bekleme yaklaşık 90 sn (nginx `proxy_read_timeout` 300 sn).
  - Aynı OCO 30 sn boyunca tek okumayla yanıtlanır: aynı anda gelen çağrılar birleşir, zaman aşımıyla düşen okuma da 30 sn hatırlanır. EAR temizlik kuyruğu ve toplu stop aynı OCO'yu bir istekte sırayla birkaç kez okuyordu; OCO takıldığında 300 sn aşılıp 504 dönebilirdi. 404 ve öteki hatalar saklanmaz.
- **Not:** Admin > Sistem'de `OCO_TIMEOUT_MS` elle girilmişse o değer geçerli kalır; 45 sn için orada da güncellenmeli.
- **Bekçi:** `server/oco/__tests__/oco-yeniden-deneme.test.js` YD1–YD6.

### Fixed (OCO Takvimi: OCO numarası Smart'ın asıl sayfasını açıyor — adım kimliği Smart'tan, 2026-12-15)

- **Sorun:** Smart'ın OCO sayfası (`…/Flow/Dynamic/Readonly?FlowId=<no>&StateInstanceId=<adım>`) yalnız `FlowId` ile açılmıyor; o anki adımın `StateInstanceId`'sini de istiyor.
  - Portalın okuduğu OCO servisi bu değeri vermiyor: üretim HAR'ında tek kayıt yanıtının 155 alanında yok.
  - #435'in bağlantısı bu yüzden açılmayan bir Smart sayfasına gidiyordu.
- **Çözüm:** şablona ikinci yer tutucu `:durum` eklendi.
  - Örnek: `https://smart.ornek/Flow/Dynamic/Readonly?FlowId=:no&StateInstanceId=:durum`.
  - Şablonda `:durum` varsa OCO numarası (ve "Smart'ta aç") portalın `GET /api/oco/smart/:no` yönlendirmesine gider (yeni sekme).
  - Sunucu Smart'ın durum ucuna (`loadwfinstancestatus`, salt okunur) sorar ve yanıttaki en sığ `…StateInstanceId`'yi alıp tarayıcıyı Smart sayfasına yönlendirir.
- **Smart değeri vermezse ya da sorulamazsa** portal ayrıntı sayfası açılır ve sebebi gösterir:
  - "adım kimliği dönmedi" / "sorulamadı" / "yapılandırılmamış";
  - "adım kimliği dönmedi"de Smart yanıtının yalnız alan ADLARI (değer değil) da gösterilir: hangi uca geçileceği bu listeden anlaşılır.
- **Güvenlik:**
  - Yönlendirme hedefi yalnız yöneticinin şablonundan ya da portalın kendi yolundan kurulur; isteğin sorgusu / başlıkları hedefe girmez (açık yönlendirme yok).
  - Smart'a yalnız okunur sorulur; talep açan uç kullanılmaz.
  - Bekçi KY7 ikisini de kilitliyor.
- **Excel:** "OCO sisteminde" sütunu "Smart'ta" oldu. `:durum` şablonunda bağlantı, portal yönlendirmesinin tam adresi (isteğin `Origin`'i). `Origin` yoksa ya da geçersizse hücre boş.
- **Elle adım:** Admin > Sistem > "Smart (OCO) Sayfası Adresi" alanına `:durum`'lu şablon girilmeli; `:durum`'suz şablon eskisi gibi doğrudan bağlanır.

### Added (OCO Takvimi: etiketler — hızlı ekleme, süzgeç, toplu; OCO numarası Smart'ta açılıyor, 2026-12-15)

- **İstek:** OCO'lara etiket ekleyebileyim; OCO numarasına tıklayınca Smart açılsın.
- **Hızlı etiket** (`oco/OcoHizliEtiket.tsx`): liste satırı açılınca ve takvim panelinde.
  - Etiketler çip olarak görünüyor; × yalnız ekleyene ya da Admin'e çıkıyor (sunucu zaten denetliyor).
  - "etiket ekle" alanı yüklü OCO'lardaki etiketleri öneriyor.
  - Değişince rozetler, süzgeç, Tablo ve Excel yeniden okunuyor.
- **Etiket süzgeci** (`oco/OcoEtiketSuzgeci.tsx`):
  - Yüklü etiketler sayılarıyla çip olarak görünüyor; birden çok seçilebiliyor.
  - Seçilenlerden **herhangi birini** taşıyan OCO görünüyor.
  - Adres `?etiket=a,b`; Excel kapsamına "Etiket: …" yazılıyor.
- **Tablo'da toplu etiket:**
  - Satır ve "görünenlerin tümü" kutuları; seçim varken "Seçilenlere ekle / Seçilenlerden kaldır" çubuğu.
  - Uç: `POST /api/oco/ek/toplu`, en çok 500 OCO, denetim `oco_ek_toplu`.
  - Ekle: o etiketi zaten taşıyanı ve ek bilgi sınırındakini atlıyor.
  - Kaldır: yalnız kullanıcının silebildiği etiketleri siliyor, kalanını "yetki yok" diye sayıyor.
  - Sonuç tek satırda: eklenen / zaten vardı / sınırda / kaldırılan / yetkisiz.
- **Aynı etiket aynı OCO'ya ikinci kez eklenmiyor** (büyük / küçük harf duyarsız): "Bu etiket bu OCO'da zaten var."
- **OCO numarası Smart'ta açılıyor:**
  - Smart (OCO) sayfa adresi ayarlıysa (`OCO_WEB_URL_SABLONU`) numara Smart'ı **yeni sekmede** açıyor (`noopener noreferrer`).
  - Portal ayrıntısı numaranın yanındaki küçük ikonla açılıyor.
  - Ayar boşsa numara eskisi gibi portal ayrıntısına gidiyor.
  - Bağlantı kuralı sunucuyla aynı: yalnız http(s), `:no` yer tutucusu, numara kodlanıyor.
  - Ayrıntı sayfasındaki düğme "Smart'ta aç" oldu; ayar etiketi "Smart (OCO) Sayfası Adresi".
- **Bekçi:**
  - OC5 yazan uç izin listesine `post /ek/toplu` ADIYLA girdi (4 → 5).
  - OC9 Smart bağlantısının yeni sekme + `noopener noreferrer` ile açıldığını ve ortak kuralla kurulduğunu kilitliyor.
- **Veri kataloğu:** `oco_ek_bilgi` yazanlarına toplu uç eklendi.

### Changed (OCO Takvimi: ekrandaki hafta — Liste, Takvim, Tablo ve Excel aynı dönem, 2026-12-15)

- **İstek:** Ekrandaki haftanın verisi çıkarılsın.
- **Dönem seçici** (`oco/OcoDonemSecici.tsx`) Liste, Takvim ve Tablo'nun üstünde:
  - ‹ önceki · Bugün · sonraki › ile başlık ("14 – 20 Aralık 2026") ve Hafta / Ay seçimi.
  - **Varsayılan bu hafta**; takvim artık Hafta görünümünde açılıyor.
  - Ay'dan Hafta'ya geçişte, ekrandaki ay bugünü içeriyorsa bugünün haftası açılıyor.
- **Üç görünüm aynı dönemi gösteriyor:**
  - Penceresi dönemle **kesişen** OCO dahil: önceki haftada başlayıp bu haftaya taşan da görünüyor; gece yarısı biten pencere ertesi güne taşmıyor (takvimle aynı kural).
  - **Tarihsiz** OCO'lar her dönemde görünüyor.
  - Listedeki "Geçen haftanın OCO'larını göster / 7 gün daha / Geçmişi gizle" kalktı; yerini ‹ aldı.
- **Excel ekrandaki dönemi indiriyor:**
  - Bilgi sayfasında "Dönem" satırı var.
  - Dosya adı dönemle: `oco-takvimi_2026-12-14_2026-12-20.xlsx`.
  - Kapsam metni "Dönem: …" ile başlıyor.
- **Hafta takviminde OCO kartı okunuyor:** saat ve PCAB üstte, numara ve başlık altta tam genişlikte (dar gün sütununda harf harf kırılıyordu). Takvimin sayım satırı da Liste gibi "Bu dönemde N OCO · süzgeçle …" diyor.
- **Paylaşılabilir adres:** `?hafta=YYYY-MM-DD` ya da `?ay=YYYY-MM`. Geçersiz tarih (ör. 2099-13-45) bu haftaya düşüyor; sessizce başka güne kaymıyor.
- **Dönem mantığı** saf modülde (`oco/ocoDonem.ts`) ve birim testli.

### Removed (OCO Takvimi: elle olay — "Olay ekle", 2026-12-15)

- **İstek:** "Olay ekle" olmasın.
- **Kalktı:**
  - "Olay ekle" düğmesi ve formu;
  - "Manuel" ilişki sekmesi ve elle olay rozeti;
  - listede ve takvimde elle olayların gösterimi;
  - düzenle / sil;
  - `/api/oco/manuel` uçları ve `server/oco/manuel.cjs`.
- **Takvim** yalnız OCO servisinin kayıtlarını gösteriyor.
- **Numara yardımcıları** (`#123` / kopya / ekran okuyucu) `oco/ocoNumara.ts`'e taşındı.
- **Veri:**
  - `oco_manuel_olaylar` artık kurulumda oluşturulmuyor.
  - Var olan tablo ve satırlar silinmedi (DROP yok) ama hiçbir kod okumuyor; veri kataloğunda `kullanilmiyor`.
- **Bekçi OC5:** yazan uç izin listesinden `/manuel` çıktı (7 → 4). Elle olay ucu ya da modülü geri gelirse kırmızı.

### Added (OCO Takvimi: ek bilgiler Excel'de ayrı sayfalar, düzenleme, ayrıntı başlığında rozetler, 2026-12-14)

- **Excel:**
  - Kişi, etiket ya da not olan kitapta **Kişiler**, **Etiketler**, **Notlar** sayfaları ekleniyor.
  - Biçim uzun: OCO başına birden çok satır; OCO no sayı, başlık yanında; not zamanı gerçek tarih.
  - Hiç kayıt yoksa sayfa yok.
  - Toplu özet (`GET /api/oco/ek`) artık not metinlerini de taşıyor (ekleyen ve zamanıyla).
- **Ek bilgiler sekmesi:** kayıtlar **düzenlenebiliyor**.
  - Kalem düğmesi yalnız ekleyene ya da yöneticiye görünüyor (sunucu zaten denetliyor).
  - Tür değişmiyor; İptal formu kapatıyor.
  - Değişen kayıt yeniden "yalnız Portal'da" oluyor (OCO servisine yazma bekleniyor).
- **Ayrıntı sayfasının başlığı:** listedeki rozetlerin aynısı (`#etiket`, N kişi, N not).

### Added (OCO Takvimi: kişiler (rolle), etiketler, notlar, 2026-12-14)

- **İstek:** İçeriklere kişi bilgisi vb. eklenebilmeli; ekstra label eklenebilmeli.
- **Ayrıntı sayfası > Ek bilgiler sekmesi:**
  - **Kişiler:** rol listeden (Uygulayıcı, Onaylayan, Test eden, Sorumlu, Bilgilendirilecek, Diğer).
  - **Etiketler:** serbest metin; harf, rakam, boşluk ve `. _ # / -`.
  - **Notlar:** çok satırlı.
  - Her kayıtta ekleyen ve zaman görünüyor.
  - Ekleme herkes; düzenleme / silme yalnız ekleyen ya da yönetici (sunucu denetliyor); her işlem denetime yazılıyor.
- **Liste / Takvim / ayrıntı:**
  - Rozetler: `#etiket`, "N kişi" (üzerine gelince roller), "N not".
  - **Tablo**'da Kişiler / Etiketler / Not sütunları; bunlar **Excel**'e de iniyor.
  - **Arama** etiket ve kişi adını da buluyor.
  - Ek bilgiler okunamazsa liste yine görünüyor ve bunu söylüyor.
- **Veri:**
  - Tablo `oco_ek_bilgi` (Portal DB), indeks `IX_oeb_no`, veri kataloğu.
  - Uçlar: `GET/POST /api/oco/kayit/:no/ek`, `PUT/DELETE /api/oco/ek/:id`, toplu `GET /api/oco/ek?nolar=`.
- **OCO servisine geri yazma ayrı adım:**
  - `servise_yazildi_at` boş kayıtlar yazılmayı bekliyor; ekran her kayıtta "yalnız Portal'da" diyor.
  - Yazma ucu, kimlik ve alan sözleşmesi gelince işlenecek.

### Added (OCO Takvimi: kayıtlar Portal DB'de, değişiklik geçmişi, servis düşünce son senkron, 2026-12-14)

- **İstek:** Bu kayıt hem hedeften senkron olmalı hem de DB'de bir yeri olmalı.
- **Senkron** (`server/oco/senkron.cjs`):
  - Takvim servisten her başarılı çekildiğinde OCO'lar `oco_kayit`'a yazılıyor.
  - Yalnız **değişen** satır yazılıyor (özet sha256); aynı olanlarda yalnız "son görülme" toplu ilerliyor.
  - Durum, planlanan / gerçekleşen pencere ya da etki değişince `oco_kayit_gecmis`'e **eski → yeni** satırı düşüyor.
- **Takvimi etkilemiyor:**
  - Takvim senkronu beklemiyor; DB yoksa ya da hata varsa yalnız bir kez uyarı veriliyor.
  - Aynı anda tek senkron çalışıyor; okuma ve yazma 200'lük partilerle.
  - Elle eklenen olaylar senkrona girmiyor.
- **Ayrıntı sayfası:**
  - **Geçmiş** sekmesi: alan, eski → yeni; durumlar takvim renginde.
  - "Portal'da ilk görülme" bilgisi.
  - **OCO servisi okunamazsa** son senkron gösteriliyor; uyarıda servis hatası ve tazelik yazıyor ("okunamadı" ≠ "yok"). Serviste "bulunamadı" denen OCO, DB kopyasıyla var gibi gösterilmiyor.
- **Tablolar:** `oco_kayit`, `oco_kayit_gecmis` (indeks `IX_okg_no`) veri kataloğunda.

### Fixed (OCO senkronu)

- **İstek:** OCO durumunda ve planında görülen değişiklikler Portal geçmişinde korunmalı.
- **Değişiklik:** Güncel kayıt ve geçmiş satırları aynı veritabanı işleminde yazılır. Geçmiş yazımı hata verirse kayıt geri alınır ve değişiklik sonraki senkronda tekrar kaydedilebilir.
- **Doğrulama:** Geçmişin ikinci satırı yazılamadığında geri alma, başarılı tekrar ve yinelenmeyen geçmiş birim testiyle doğrulandı.

### Added (OCO Takvimi: Excel indirme, 2026-12-14)

- **İstek:** Excel olarak toplu indirilebilmeli. Statüler ve sütunlar ayrı olmalı, günlere göre sheet'ler olmalı.
- **"Excel" düğmesi** (Liste / Takvim / Tablo araç çubuğu) **ekranda ne varsa onu** indiriyor:
  - süzülmüş satırlar (arama + ilişki);
  - Tablo'da seçili sütunlar, aynı sırayla.
- **Ayrıntı sayfasında** aynı düğme tek OCO'yu tüm alanlarıyla indiriyor.
- **Kitap:**
  - **Bilgi:** kapsam, zaman, sayılar.
  - **Özet:** her OCO bir satır; seçili sütunlar + Açıklama + (ayar varsa) "OCO sisteminde" bağlantısı.
  - **Durumlar:** durum başına sayı ve oran.
  - **Gün-Durum:** gün × durum, durumlar sütun; onay adımı sırası önce.
  - **Her planlanan gün ayrı sayfa;** tarihsizler "Tarihsiz" sayfasında.
  - Tek OCO'da **Alanlar** sayfası.
- **Biçim:**
  - Kalın ve dondurulmuş başlık satırı, otomatik süzgeç, içeriğe göre sütun genişliği.
  - Tarihler **gerçek Excel tarihi** (indirenin yerel saati); OCO no sayı.
  - `=` ile başlayan metin formül olarak yorumlanmıyor.
- **Altyapı:**
  - Yeni paket yok: `server/util/xlsx-yazici.cjs`, mevcut `zip-yazici.cjs` üstünde.
  - Uç: `POST /api/oco/disa-aktar.xlsx` (`server/oco/disa-aktar.cjs`).
  - Doğrulama ve sınırlar: 3000 satır, 30 sütun, 120 gün sayfası.
  - Kim kaç satır indirdi denetime yazılıyor (`oco_disa_aktar`).
  - Gün anahtarı takvimle aynı fonksiyondan geliyor.

### Fixed (ScaleX: "Portala al" tek transaction'da, 2026-12-14, #425)

- **Sorun:** "Portala al" önce kaydı yazıyor, sonra sahipsiz durum listesinden siliyordu. Silme düşerse kayıt portalda kalıyor, sahipsiz listede de görünmeye devam ediyordu (iki yerde birden).
- **Düzeltme:** kayıt (`state.adopt`) ve sahipsiz listeden düşme aynı DB transaction'ında. Biri düşerse ikisi de geri alınıyor; denetim kaydı yazılmıyor, ikinci deneme temiz çalışıyor.
- **Testler:**
  - KM12e: silme düşünce geri alma ve tekrar deneme.
  - SH4: kayıt ve silme sorguları verilen transaction bağlantısına gidiyor, havuza değil.

### Added (OCO Takvimi: OCO ayrıntı sayfası ve Tablo görünümü, 2026-12-14)

- **İstek:** OCO numarasına tıklanınca ilgili OCO'ya gidilmeli. Önce sayfa, tablo, satır ve sütunlar incelenebilmeli, ana yapı bozulmadan ilerlenmeli. Alt sayfalar aynı görsel dili konuşmalı.
- **OCO numarası** (Liste, Takvim, Tablo): tıklayınca portal içindeki **OCO ayrıntı sayfasına** gidiyor (`/oco-takvimi/:no`). Kopyalama numaranın yanındaki küçük düğmede kaldı; ikisi de satırı açmıyor. Ortak bileşen: `oco/OcoNumarasi.tsx`.
- **Ayrıntı sayfası:**
  - Başlık, OCO numarası, rozetler, onay adımları ve "OCO sisteminde aç" bağlantısı.
  - **Özet** sekmesi (takvimdeki ayrıntının aynısı) ve **Tüm alanlar** sekmesi (servisin döndürdüğü her alan, aranabilir).
  - Veri: `GET /api/oco/kayit/:no` (`server/oco/kayit.cjs`; kurumsal servisin tek kayıt ucu + takvimdeki satır; salt okunur).
  - Servis düşse de dış bağlantı gösteriliyor; hata kutusu portalın ortak `LoadError`'ı ("Tekrar dene" ile).
- **Dış bağlantı:** yeni ayar `OCO_WEB_URL_SABLONU` (ör. `https://oco.ornek/Detail?id=:no`; yalnız http/https; boşsa düğme gizli).
- **Onay adımları** (`OcoIlerleme`): bilinen OCO durumlarında şu anki adım renkli ve işaretli. Sırası bilinmeyen durum ayrı yazılıyor, uydurulmuyor. Aynı bileşen liste / takvim ayrıntısında ve ayrıntı sayfasında.
- **Tablo görünümü** (Liste | Takvim | **Tablo**, `?gorunum=tablo`): aynı süzülmüş satırlar sütun sütun.
  - Sıralanabilir başlıklar.
  - Sütun seçici (seçim bu tarayıcıda hatırlanıyor; en az bir sütun kalıyor).
  - Başlık okunur genişlikte; numara ve tarihler tek satırda.
  - Liste ve Takvim değişmedi.
- **Okunurluk:** sarı durum çipi ve geçilmiş onay adımı metinde `--status-warning-text` kullanıyor. Gerçek tarayıcıda açık temada 2.21 kontrast ölçüldü; sarı ton dolgu içindir (`src/index.css` notu), çerçeve ve nokta sarı kaldı.
- **Sonraki adımlar (plan):** OCO servisinden portal DB'ye senkron, kişi / etiket / not, gerçek Excel (günlere göre sayfalar), OCO servisine geri yazma.

### Added (ScaleX: sahipsiz durum kaydı — cluster'da durum kaydı var, portalda yok, 2026-12-11)

- **Üretim:** AWX'ten doğrudan durdurulan uygulamalar "Şu an durdurulmuş" listesinde hiç görünmüyordu. Tarama onları `unknown_to_portal` diye sınıflayıp bırakıyordu. `/adopt` ("Portala al") ucunu çağıran bir ekran da yoktu. Paket 25 ile kendiliğinden kapanan kaydın artık ConfigMap'i de bu sınıfa düşüyor.
- **Tarama:**
  - Cluster'da ConfigMap'i olup portalda kaydı olmayan her uygulama `scalex_sahipsiz_durum` tablosuna yazılıyor (`server/scalex/sahipsiz.cjs`).
  - Taranan (cluster, namespace) çiftinde bu taramada görülmeyen kayıt siliniyor. Eski paket çift bildirmiyorsa silinmiyor.
- **Yönetici ekranı:** "Şu an durdurulmuş" altında katlanır "Cluster'da durum kaydı var, portalda yok (N)" bölümü (`GET /api/scalex/sahipsiz`, yalnız Admin; liste boşken de görünüyor).
  - "Portala al" mevcut `/adopt` ucunu kullanıyor ve önceki replicayı ConfigMap'ten dolduruyor. Alınan kayıt listeye giriyor ve bu bölümden düşüyor.
  - Önceki replica bilinmiyorsa alınamıyor.
- **DB:** yeni portal tablosu `scalex_sahipsiz_durum` (küçük, anlık görüntü; katalogda).

### Fixed (ScaleX "Şu an durdurulmuş": tip taşıma ve onlarca senaryo; AWX paketi 25, 2026-12-11)

- **Üretim:** durdurulan DeploymentConfig Argo Rollout'a taşındı. DC silindi ya da atıl kaldı ve pod Rollout'ta. Kayıt "bekler" gibi takılı kalıyordu, rapor cluster'ın gerisindeydi.
- **Kök neden (betik):** canlı yoklama uygulama adını `detect_workload` ile tek nesneye çözüyordu.
  - Aynı ad iki tipte varsa sonuç `ambiguous` oluyor ve satır `workload_absent=yes` ("deploy yok") yazıyordu.
  - DC silinip aynı adda Rollout kalınca tip değişimi portala hiç ulaşmıyordu.
  - Deployment'ı `spec.workloadRef` ile yöneten, farklı adlı Rollout'a hiç bakılmıyordu.
  - Okunamayan tip (yetki, CRD yok) "yok" sayılıyordu.
  - Taranamayan namespace'teki kayıt "taranmadı" olarak sonsuza dek kalıyordu.
- **Betik (paket 25):** namespace başına tip başına **tek** liste çağrısı yapılıyor (uygulama başına 4+ `oc get` yerine sabit maliyet).
  - Eşleşen **her** nesneye bir `LIVE` satırı: ad, istenen / hazır, `workloadRef`, GitOps etiketi, Rollout fazı.
  - Okunamayan tip `unreadable=` satırıyla; eşleşme yoksa `workload_unknown` yazılıyor ("okunamadı" ≠ "yok").
  - Keşifte namespace hatası kesinse sebebiyle: `reason=not_found|forbidden`.
  - `detect_workload` (işlem yolu) değişmedi.
- **Senaryo matrisi (`server/scalex/tarama-karari.cjs`):** her taranan kayda kod + sınıf + ayrıntı yazılıyor.
  - **Tamam:** durduruldu.
  - **Bilgi:** okunmadı, okunamadı (yetki / cluster / namespace / eski paket), kapanıyor.
  - **Kapanır (uyarı; `SCALEX_COZULEN_GOSTERIM_SAAT` sonra kayıt silinir):** portal dışından açılmış, geri alınmış, başka tipe taşınmış, taşınmış ve eski nesne atıl, uygulama kaldırılmış, namespace silinmiş.
  - **Uyarı (durur):** açılmış ama pod hazır değil; durum kaydı portal dışından yenilenmiş.
  - **Anomali (durur, yönetici):** ConfigMap silinmiş, taşınmış ama yeni tip de kapalı, iki nesne birden açık, durum kaydı bozuk ya da yarım.
  - **Notlar:** GitOps, Rollout fazı, ConfigMap / portal replica farkı, listelenemeyen tip.
- **Ekran:** renk sınıftan gelir (gri, altın + saat = kapanacak, altın, kırmızı). Satırda nesne listesi ("DeploymentConfig 0/0 · ArgoRollout 2/2 (workloadRef)") ve notlar var; özet "kapanacak" sayısını da gösteriyor.
- **Denetim:**
  - Yeni uyarı / anomali → `scalex_drift_detected` (kodla).
  - Kapanır sınıfına giriş → `scalex_drift_resolved`.
  - Süresi dolan kayıt silinince → `scalex_kayit_kendiliginden_kapandi`.
- **Geri alma engeli:** geri alma ConfigMap'teki **eski** tipe göre çalışır.
  - Kapsam: uygulama başka tipe taşınmış, iki nesnede açık, kaldırılmış ya da durum kaydı bozuk / yarım.
  - Bu kayıtlarda "Geri Al" çizilmiyor. Sunucu tekil geri almayı 409 `restore_blocked_by_scan` ile reddediyor (kilit alınmaz, iş başlamaz).
  - "Tümünü geri al" o uygulamayı ayrı söylüyor; aynı namespace'tekileri geri almaya devam ediyor.
  - Aksi halde atıl DC açılır ve uygulama Rollout ile birlikte iki kez çalışırdı.
- **Testlerin yakaladığı hata:** `spec 0` ama pod henüz inmemiş kayıt "portal dışından açılmış" sayılıyordu. Artık "kapanıyor".
- **DB:** `scalex_state_mirror` + `durum_kodu`, `durum_detay` (NULL; `ALTER ADD`).
- **OCP yetki belgesi:** liste yetkileri zaten vardı. Yeni olan yalnız isteğe bağlı `namespaces get` (verilmezse yalnız "silinmiş" / "okunamadı" ayrımı yapılamaz).
- **AWX:** `scalex_app/files/scalex_runner.sh` (paket 25) AWX'e kopyalanmalı. Kopyalanana kadar portal "AWX paketi eski" der ve tip taşımayı "okunamadı" gösterir; yanlış "kaldırıldı" yazmaz.

### Fixed (ScaleX "Şu an durdurulmuş": tarama her kaydın kesin durumunu yazar, yönetici kaydı siler / düzeltir, 2026-12-11)

- **Üretim:** portaldan durdurulan bir uygulamayı biri cluster'da açtı ya da durum ConfigMap'ini sildi. "Durumu tazele"den sonra kayıt ya "durdurulmuş" kaldı ya da sessizce kayboldu; yönetici kaydı silemiyor, düzeltemiyordu.
- **Kök neden:** tarama aynadaki her uygulamanın canlı replica'sını zaten okuyordu (LIVE: spec / ready), ama portal bunu yalnız ConfigMap YOKKEN ve yalnız `ready` ile kullanıyordu. ConfigMap dururken açılan deploy hiç fark edilmiyordu. ConfigMap'teki önceki replica aynaya hiç alınmıyordu; ConfigMap silinince "eski hal" bilinmiyordu.
- **Kesin durum:** her taranan kayda canlı gözlem yazılıyor (deploy istenen / hazır, namespace'te yok mu, ConfigMap'teki önceki replica). Sunucu altı durumdan birini veriyor (`server/scalex/kesin-durum.cjs`):
  - **durduruldu:** ConfigMap var, deploy 0; cluster doğruladı (gri).
  - **portal dışından açılmış:** ConfigMap duruyor ama deploy açık; "eski halinde (N replica)" ya da "eski halinden farklı: önceki N, şimdi M" (altın, uyarı).
  - **portal dışından geri alınmış:** ConfigMap silinmiş, pod ayakta; eski hal karşılaştırması (altın, uyarı).
  - **ConfigMap silinmiş:** uygulama hâlâ kapalı; portaldan geri alınamaz, önceki replica gösteriliyor (kırmızı, anomali).
  - **deploy yok:** deploy namespace'te yok (kırmızı, anomali).
  - **canlı durum okunmadı:** henüz taranmamış ya da yoklanmamış (gri).
- **Ekranda kalma süresi:**
  - Portal dışından geri alınan kayıt artık anında silinmiyor; uyarıyla `SCALEX_COZULEN_GOSTERIM_SAAT` (varsayılan 24) saat duruyor, sonraki taramada siliniyor.
  - Son taramadan `SCALEX_DURUM_TAZE_SAAT` (varsayılan 6) saat sonra kaydın durumu "bayat" yazıyor.
  - İki ayar da Admin > Sistem'den değişiyor (yeniden başlatma gerekmez).
- **Ekran:** her cluster künyesinin yanında durum rozeti; altında "ConfigMap var/YOK · deploy N istenen / M hazır · doğrulandı X önce" satırı; listenin üstünde özet (doğrulandı / uyarı / anomali / bayat). "sapmalı" süzgeci ConfigMap'i duran ama açılmış kaydı da sayıyor.
- **Yönetici:** her kayıtta "Düzenle" (önceki replica) ve "Kaydı sil". Yalnız portal kaydı değişir, cluster'a dokunulmaz. Gerekçe zorunlu ve denetime yazılıyor (`scalex_kayit_silindi`, `scalex_kayit_duzeltildi`). Geri alma sürerken 409. Uçlar: `POST /api/scalex/stopped/:id/sil`, `POST /api/scalex/stopped/:id/duzenle`.
- **Denetim:** ConfigMap dururken açılan deploy ilk görüldüğünde `scalex_drift_detected` (`disaridan_acildi`) olarak yazılıyor. Kapanan kayıt `scalex_drift_resolved` (ok) olarak yalnız bir kez yazılıyor.
- **AWX:** değişiklik yok; veri mevcut keşif paketinden geliyor.
- **DB:** `scalex_state_mirror` tablosuna `live_spec`, `live_ready`, `live_absent`, `resolved_at` kolonları eklendi (NULL, mevcut kurulumda `ALTER TABLE ... ADD`; portalın kendi küçük tablosu).

### Changed (Reboot Kontrolü: Patch Set Analizi snapshot sürecinin parçası, 2026-12-10)

- **İstek:** analiz ayrı bir süreç olmamalı. Sunucular snapshot'a verilince analiz kendiliğinden yapılmalı; patch set SCKS'den ("Unix Patch Period"), WEB–APP ilişkisi Server Hub'dan, CTG sunucuları da hesaba katılmalı.
- **Kendiliğinden analiz:**
  - Ayrı panel (yapıştırma kutusu, snapshot kaynağı seçimi, "Analiz et") kalktı.
  - Seçili kaydın ayrıntısında "Patch Set Analizi" kaydın KENDİ sunucularıyla kendiliğinden çalışıyor; kayıt durumu değişince ("önce" bitti) yenileniyor.
  - Uç: `POST /api/server-hub/reboot-check/:id/patch-analizi` (Reboot Kontrolü kapısından geçer). Eski `POST /patch-analizi` ve en son kaydı tahmin eden seçim kalktı.
- **CTG:** CTG sunucuları Server Hub grafiğinde yok; snapshot'taki `URUN|CTG` satırından okunuyor ve ad önekiyle gruplanıyor (ör. üç CTG sunucusu tek grup).
  - Aynı patch set'teyse `YEDEKLI_CTG_AYNI_SET` (CRITICAL).
  - Set bilinmiyorsa `CTG_PATCH_SET_BILINMIYOR` (INFO, manuel).
  - Snapshot formu SCKS'deki `<HOST>_CTG` CI adını sunucunun kendisine çeviriyor.
- **Patch set kaynağı:** SCKS bağlantısı (Smart API) ayrı iş; Smart'taki SCKS çağrı örneği bekleniyor. O gelene kadar set "bilinmiyor" ve `PATCH_SET_EKSIK` aksiyonu SCKS'yi gösteriyor. Kaydın altında katlı, isteğe bağlı bir "Patch set'leri elle gir" alanı var; kayıtta olmayan sunucunun satırı geçersiz satır olarak görünüyor.
- **Görünüm:** analiz seçili kaydın altında tam genişlikte (8 sütunlu tablo dar ayrıntı sütununda sıkışıyordu). Gerçek tarayıcıda açık ve koyu temada denendi: kayıt seçilince istek kendiliğinden gidiyor; konsol hatası, taşma, düşük kontrast, etiketsiz girdi yok.
- **K19:** yeni kodun kokuları kendi içinde; ölçüm 44 575, tavan oraya indi; bug 0.

### Changed (K19: proje sahibinin PR'sız `9b7f669e` commit'i — Crypto Hub node tıkla-göster, 2026-12-10)

- **Neden:** `9b7f669e` (node env tıkla-göster) PR'sız geldi; `main` CI'da K16 kırmızı, sonar koşmadı. Getirdiği 61 koku (yerel ölçüm 44 650, tavan 44 591) sonraki her PR'ın sonar kapısını kıracaktı.
- **İnceleme:**
  - Denetim değer dönmeden önce ve bekleniyor (yazılamazsa değer dönmüyor).
  - Yanıt `no-store`; değer sha ile doğrulanıyor.
  - Okuma başına tek seferlik RSA-3072 anahtar; AWX'te yalnız şifreli metin var.
  - Anahtar okuma bitişinden 10 dk sonra süpürülüyor.
  - Yetki okuma kapısıyla aynı (kullanıcı kararı belgeli). **Not:** prod salt görüntüleme Metaco / node yetkililerine de açık (`a7b62f38`); bu yüzden prod düz değerlerini onlar da görür.
- **Kokular kendi kodunda giderildi, davranış aynı:**
  - `parseRevealLines` alan adlı küçük işlevlere bölündü: sihirli sayılar, `continue`, karmaşıklık.
  - `/node-reveal` yardımcılara ayrıldı: `acmaKaydi`, `revealDenetimi`, `degerCoz`; HTTP kodları adlandırıldı.
  - `/nodes` gösterim durumu ve parça öneki işlevlere taşındı.
  - `DegerGoster` üçlü ifadeleri bileşenlere ayrıldı.
  - Tip birleşimleri sabit dizilerden türetiliyor.
- **Kalan fark:** birkaç dizide son öğe `.at(-1)` ile okunuyor; bunlardan biri ayrıca bir üçlü ifadeyi kaldırdı.
- **Sonuç:** Crypto Hub testleri yeşil (sunucu 219, arayüz 146). Ölçüm #416'nın üstünde 44 577, tavan oraya indi; bug 0, zafiyet 0.

### Fixed (LogX OCP: Service uygulamayı gizliyordu, eski pod'lar tara denene kadar kalıyordu, 2026-12-10)

- **Üretim:** taranmış bir namespace'te Service `fx-engine-middleware` uygulama olarak çıkmadı; yalnız eski pod adları seçilebildi, güncel pod'lar ancak "Yeniden tara" ile geldi. Aynı uygulama başka cluster'larda çalışıyordu: o namespace'ler hiç canlı taranmamış, liste yalnız envanterden geliyordu.
- **Kök neden:** `server/logx/v2/ocp-catalog.cjs` ad başına SON önbellek satırını tutuyordu. Satırlar `ORDER BY app_name, kind` ile geldiği için Service / Route envanterin "Unknown" kaydını (ve aynı adlı Deployment'ı) eziyor, ad seçilemeyen "Ağ objeleri"ne geçiyordu.
  - Artık ad başına tek kayıt kalıyor (ScaleX de bu sözleşmeyi tüketiyor).
  - `kinds` bütün tipleri taşıyor; `kind` en güçlü rol: iş yükü > pod > ağ objesi.
- **Pod adından iş yükü:** listede iş yükü yoksa (Argo Rollout taranmıyor ya da yalnız Service + pod var) pod adının denetleyici eki atılıp taban ad "pod adlarından" rozetiyle uygulama olarak gösteriliyor. Seçilirse indirme anındaki güncel pod'ların logu alınıyor (playbook'un `pod_yedek` deseniyle aynı).
- **Bayat tarama:** tarama önbelleği bayatsa sihirbaz taramayı kendisi yeniliyor (sayfa oturumunda namespace başına bir kez); eskiden yalnız liste boşken tarıyordu. Envanterin yaşı sayılmıyor. Pod bölümü pod listesinin hangi taramadan geldiğini yazıyor.
- **"Listede yok — ekle":** yalnız ağ objesi olan ad bu kaçışı artık kapatmıyor.
- **AWX kopyası eski uyarısı:** bayat kopya `logx_result` yayınlasa da gösteriliyor (AWX #51515: #410 öncesi kopya arşiv üretemedi, uyarı susmuştu). Arşivsiz OCP indirmesinde uyarı nedenin önünde.
- **K19:** yeni kodun kokuları kendi içinde; eski iç içe rol üçlüleri `grupRolu` işlevine taşındı. Ölçüm 44 583, tavan oraya indi; bug 0.

### Fixed (OpsX: JVM adı `result => AD` geliyordu, restart hiç başlamıyordu, 2026-12-10)

- **Üretim:** Legacy restart'ın JVM Seçimi adımı her JVM'i `result => <ad>` diye listeledi. "Restart Et" enjeksiyon kalkanında 400 aldı (`Geçersiz server-config adı`), AWX'te restart işi hiç açılmadı. Kaynak, AWX'te tutulan `java_app_check.yml`: jboss-cli'nin tek satırlık `"result" => ["AD"]` çıktısını önekiyle döndürüyor.
- **Portal:** keşif sonucu artık `server/opsx/serverconfig-adi.cjs` ile temizleniyor.
  - DMR öneki ve işaretler atılıyor; tek satırlık liste bölünüyor.
  - Host büyük harf ve boşluksuz; aynı host + ad + JBoss sürümü bir kez listeleniyor (ekranda aynı host iki kez görünüyordu).
  - Temizlendikten sonra da kalkana uymayan ad ya da okunamayan sürüm seçenek olarak sunulmuyor, ekranda uyarı olarak yazılıyor.
- **Kalkan:** kalkan aynı sabiti (`SERVER_CONFIG_ADI`) kullanıyor ve katı kalıyor.
- **Arayüz:** JVM seçim anahtarı JBoss sürümünü de taşıyor. Aynı ad 7 ve 8 kurulumunda iki ayrı JVM; tek onay kutusu ikisini birden değiştiriyordu.
- **K19:** yeni kodun kokuları kendi içinde giderildi (üst düzey `require` yerine satır içi, `continue`'suz küçük işlevler). Ölçüm 44 591, tavan oraya indi; bug 0.

### Changed (K19: proje sahibinin PR'sız `a7b62f38` commit'i, 2026-12-10)

- `a7b62f38` (Crypto Hub prod salt görüntüleme Metaco yetkililerine de açık) PR'sız geldi: `main` CI'da K16 kırmızı, sonar koşmadı. İncelendi: kullanıcı kararı belgeli, salt okunur, yetki motoru okunamazsa kapalı (fail-closed), Wyden yetkilisi prod'u görmez; Crypto Hub testleri yeşil (sunucu 210, arayüz 270).
- Tek yeni koku (çok satırlı dizide Prettier'la çelişen S3723) `veri-isleri.cjs`'teki bir üçlü ifadenin if'e çevrilmesiyle telafi edildi. Ölçüm 44 592 (tavan 44 592); bug 0, bütün puanlar A.

### Added (Veri İşleri V2/V3: kaynak şeridi Denetim, Nginx Hub, Envanter, Crypto Hub ve Application Hub'da, 2026-12-10)

- Sekme → veri işi eşlemesi tek yerde: `src/config/veriIsiEslemesi.ts`. Ekranlar `<VeriKaynagi isler={...} />` ile verinin hangi AWX işinden geldiğini, son başarılı koşuyu, bayatlığı ve (Admin) “Şimdi çalıştır”ı gösterir.
- **Denetim:** OpenShift, OpenShift Route, Init Script, Deployment Scripts, Envanter, JBoss/WAS, Web-App sekmeleri.
- **Nginx Hub:** Audit, CIS, API Envanteri / Rate Limit ve Envanter sekmelerinde statik kaynak notu yerine canlı şerit. Katalogda olmayan kaynaklar (konsol dökümü, elle tutulan RP listesi, yük testi) kendi notlarında kalır.
- **Envanter, Crypto Hub, Application Hub:** sayfa başlığında şerit.
- Bekçi VI6: eşlemedeki her iş kimliği katalogda (mutant kırmızı). Belge: `docs/VERI-KATALOGU.md`.
- **K19:** proje sahibinin PR'sız `58c8420e` (Crypto Hub production salt görüntüleme) commit'i sonar'dan geçmeden 11 koku getirmişti; aynı PR'da giderildi (403 sabiti, iç içe üçlü → `ortamAltMetni`, gruplama, `shaRumuzu` işlevi, S7735). Ölçüm 44 592, tavan oraya indi; bug 0, bütün puanlar A.

### Added (Crypto Hub: production salt görüntüleme — yalnız Metaco Indexer / Node değerleri, 2026-12-10)

- **İstek:** production'ı yalnız görüntüleme modunda aç; izin verilen ekipler yalnız uygulamaların env değerlerine bakmak istiyor, en kısıtlı izin verilsin. Kullanıcı seçimi: Metaco node / indexer adresleri (mevcut maskeli okuma), mevcut OCP servis hesabı, ayrı yetki kutusu.
- **Indexer / Node tıkla-göster** (kullanıcı kararı: "sansürlü `****` kısımları kaldır" → tıkla-göster, yalnız ekran, test + prod): grup kartında "Değerleri göster" düz değeri getirir; istek önce denetime yazılır (`crypto_hub_node_env_reveal`, yazılamazsa değer dönmez), değer 60 sn sonra / "Gizle"de ekrandan kalkar. Taşıma: her okumada tek seferlik RSA-3072 anahtar; betik değeri RSA-OAEP-SHA256 ile şifreli `NODEENVX` satırında basar, AWX'te düz değer yok; gizli anahtar yalnız Portal belleğinde (10 dk). Smart, denetim, loglar ve sihirbaz maskeli kalır. Ansible `crypto_hub` ZIP'i gerekir (eski betikte düğme çıkmaz).
- **Prod görüntüleme Metaco yetkililerine de açık** (kullanıcı kararı, aynı gün): `app:metaco` ya da Indexer / Node yetkisi olan herkes Metaco production'ı salt okunur görür (yalnız Indexer / Node; talep, işlem ve değer açma kapalı). Yalnız Wyden yetkisi açmaz.
- **Yetki `cryptohub:prod:goruntule`** (Admin › Crypto Hub Erişimi › "Production görüntüleme"): tek başına verilir, varsayılan kapalı, motor okunamazsa kapalı. Kişi yalnız Metaco prod ortamlarını, yalnız Indexer / Node sekmesiyle görür; test ortamları, işlemler ve talep kapalı. ("`app:metaco` / node yetkisi prod'u açmaz" kuralı aynı gün kaldırıldı; üstteki madde.)
- **Kiracı listesi iki anahtar:** `NODE_PROD_OKUMA` (`shared/cryptoHubNodes.cjs`, `nodeOkunurMu`) + Ansible `tenants.yml` `node_okuma_acik: true`; playbook kapıları yalnız `node_env_get` için açılır. `PRODUCTION_ENABLED`, `NODE_PROD_ACIK` ve `node_degisikligi_acik` değişmedi.
- **İnceleme düzeltmeleri:** yetki öğesi kaydı yoksa kapalı (`canSeeKayitli`; genel `canSee` kayıtsız öğeyi açık sayar, seed yazılamazsa prod herkese açılırdı); production yanıtında değerin ham sha256'sı yerine süreç başına anahtarlı HMAC rumuzu (sırrın özeti sözlükle çözülemesin).
- **Ekran:** prod kartı "salt görüntüleme · Indexer / Node"; panelde "Production salt görüntüleme" bandı, "Değiştir" kapalı, talep yetkisi `false`.
- Test: N10p (prod yetkilisi / node + prod / Admin: okuma açık; talep, Smart önizleme, `/ops` okuyan + yazan, `/overview`, test ortamı, motor hatası kapalı), CHN9b, UE9, VR7 / N15b `prod` sekmesi; Ansible N13 + kapı matrisi (16 durum × 4 işlem) + uçtan uca (prod `node_env_get` bastion'a geçer, prod `node_change` / `pods` geçmez). Belge: `docs/CRYPTO-HUB.md` bölüm 4 ve 10.6.

### Fixed (ScaleX “Şu an durdurulmuş” sapma taraması ve OCO zamanlanmış işlem durumu, 2026-12-10)

- **Üretim:** “Durumu tazele” sonrası liste aynı kalıyor, ayağa kalkan uygulamalar düşmüyor, tarama “hep aynı cluster” gibi görünüyordu. “Zamanlanmış işlemler”de 20.10 tarihli bir OCO işi aylarca “Başlatıldı” kaldı.
- **Sonuç tarayıcıya bağlıydı:** sapma tazelemesi yalnız durum ucu iş bittikten sonra yoklanınca koşuyordu; panel kapsamları sırayla başlatıp her birini en çok 60 sn yokluyordu. Artık `state` keşfi başlatılınca sunucu işi izler (`server/scalex/durum-tarama.cjs`, `caps-refresh` deseni; 30 sn aralık, en çok 30 dk, 200 iş) ve bitince aynı işleyiciyi çağırır. Durum ucu da aynı işleyiciyi kullanır, aynı iş bir kez işlenir.
- **Canlı yoklama yalnız ilk namespace içindi:** diğer namespace'lerde “ayakta mı” hiç sorulmuyordu. Liste artık işin bütün (cluster, namespace) çiftlerindeki uygulamaların birleşimi (tavan `SCALEX_CANLI_YOKLAMA_TAVAN`, varsayılan 200).
- **Sapma kapsamı cluster'dı:** taranan cluster'ın taranmamış ya da erişilemeyen namespace'indeki kayıt “geri alma bilgisi kayıp” sayılabiliyordu. Kapsam artık (cluster, namespace) çifti; taranan çiftler çalıştırıcının namespace başına `TIMING` satırlarından (`NAMESPACE FAIL` olan çift değil). Eski paketlerde cluster kuralı.
- **Panel:** kapsamlar en çok 3 aynı anda başlar, 10 dk'ya kadar yoklanır; her kapsamın sonucu adıyla yazılır (tarandı + AWX iş no / taranamadı + sebep / sürüyor, sonuç sunucuda). Sapma satırı son taramanın zamanını söyler.
- **OCO:** başlatılmış kaydın işinin gerçek sonucu eklenir (önce Portal işlem kaydı `scalex_operations`, yoksa AWX; 60 sn bellek; kayıt durumu değişmez). Panelde üstte yalnız bekleyen ve işi süren kayıtlar; gerisi katlanır “Geçmiş”te (varsayılan son 7 gün, “Tümünü göster”).
- K19: yeni kodun kokuları kendi içinde giderildi (karşılaştırıcısız sıralama bug'ı S2871, sabitler, iç içe üçlü ifade, gruplama); Prettier'la çelişen sondaki virgül kokuları S7764 `window.x` → `globalThis.x` (tarayıcıda ve vitest jsdom'da aynı nesne; dönüşü kullanılmayan zamanlayıcı ve `clear*` dahil, `typeof window` ve dinamik erişim hariç), S6594 ve S7735 araçlarıyla telafi edildi; kaynak metni bekçili dosyalar (`NimTabs`, `crypto-hub`, `dynatrace`) atlandı. Ölçüm 44 597, tavan oraya indi; bug 0, bütün puanlar A.
- Test: `durum-tarama.test.js` DT1–DT6; `StoppedPanelAudit` SA9–SA10; `OcoSchedulePanel.test.tsx` OS1–OS2. J2 bekçisi aynı katılıkla iki bağlantıyı da denetliyor. Mutasyon: çift kapsamını cluster'a, izleyiciyi kaldırma, yoklamayı ilk namespace'e geri alan 3 mutantın 3'ü kırmızı.

### Added (Veri İşleri: her ekranın verisini yazan AWX işi, tazeliği ve Admin'in “Şimdi çalıştır”ı, 2026-12-09)

- **İstek:** portalın farklı yerlerindeki tarama / bulgu verisini Ansible işleri veritabanına yazıyor; bu işler keşfedilsin, Admin istediği an tetikleyebilsin, ekranlarda sade bir şerit “ne nereden alındı, ne zaman, nasıl yeniden tetiklenir” söylesin (örnek Server Hub).
- **Katalog `server/katalog/veri-isleri.json`:** 28 iş; `tablolar.json`'da playbook'un yazdığı her tablo bir işe bağlı (bekçi VI1–VI5: tablo kapsamı, uydurma tablo yok, tetik biçimi ve Playbook Kayıtları anahtarı, ekran rotaları, alan / id / eşik).
- **Uç `/api/veri-isleri`** (`server/audit/veri-isleri.cjs`): AWX şablonu sabit → Playbook Kayıtları → playbook yolu keşfi ile bulunur (birden çok aday belirsiz, okunamayan sunucu varken aday yoksa okunamadı); son koşular, son başarılı koşu, bayatlık, çalışan iş. “Şimdi çalıştır” yalnız Admin: son tam koşu (zamanlanmış ya da hedefsiz) AWX `relaunch` ile aynı parametrelerle yeniden başlar, istemciden değişken alınmaz, çalışan iş varken ikincisi başlamaz, denetim `veri_isi_calistir` + `awx_job_launch`. Şablon sabitleme (`PUT`) playbook eşleşmesini doğrular.
- **`runner.cjs`:** `listTemplateRunsOnServer` (koşu türü, hedefli mi; extra_vars değeri dönmez) ve `relaunchJobOnServer` (diğer başlatma yollarıyla aynı denetim).
- **Arayüz:** ortak `VeriKaynagi` şeridi (Server Hub başlığında: Sunucular / Bulgular → `server_hub_scan`, Uygulama Envanteri → `server_hub_ear_envanter`) ve Admin › Otomasyon › **Veri İşleri** sekmesi (süzgeç: bayat / şablonu çözülemeyen / çalışıyor; şablon sabitleme; uygulama içi onay penceresi).
- Test: `veri-isleri.test.js` VS1–VS7, `veri-isleri-bekci.test.js` VI1–VI5, `VeriKaynagi.test.tsx` VK1–VK6. Belge: `docs/VERI-KATALOGU.md` › Veri İşleri. Sonraki dalgalar: Nginx Hub, Denetim, Envanter, OpenShift; ardından kalan ekranlar ve eski kaynak notlarının taşınması.

### Fixed (LogX OCP: log alındı ama zip oluşmadı — bastion Python 3.6; parola iş çıktısında, 2026-12-09)

- **Kök neden:** bastion'ın Ansible yorumlayıcısı Python 3.6. AWX ortamındaki güncel `community.general.archive` `from __future__ import annotations` kullanıyor ve 3.6'da `SyntaxError` ile düşüyor ("MODULE FAILURE"). Log dosyaları toplanıyor, zip oluşmuyordu.
- **Arşiv koleksiyondan bağımsız:** zip, Ansible'ın o bastion'da zaten kullandığı yorumlayıcının standart `zipfile` modülüyle yazılır (Python 2.7 / 3.6+ sözdizimi). Önce `.part`'a yazılır, sonra adlandırılır; yarım dosya arşiv sayılmaz. Yalnız `.log` dosyaları, temel adla; kip `0775` aynı.
- **Hata başarı sayılmıyordu:** `failed_when: false` `failed`'i hep false yaptığından hatalı staging birimi başarılı sayılıyor, fallback hiç denenmiyor, mesaj "arşiv görevi hata bildirmedi" diyordu. Başarı artık `rc == 0`; hatalı ya da atlanan birim fallback'e gider; mesaja gerçek hata metni (stderr) yazılır, staging ve fallback ikisi de.
- **Güvenlik: OCP parolası AWX iş çıktısına düşüyordu.** Birim kayıtları (`fetch_units`, `pod_fetch_targets`) parolayı taşıyordu; `no_log`'suz döngü görevleri (çalışma dizini, find, stat, arşiv) her öğeyi parolasıyla basıyordu. Birimler artık kimlik bilgisi taşımaz; bağlantı bilgisi yalnız `no_log`'lu iki login görevinde `resolved_clusters`'tan küme adıyla okunur.
- `async_status` `until` koşulları `| bool` (2.19'da kalkacak int koşul uyarısı).
- Test: `logx-ocp-arsiv.test.js` AR0-AR6 (gerçek `ansible-playbook`: staging yazılabilir / yazılamaz / yok, birim anahtar kümesi, parola geçen her görev `no_log`, uzak hostta `community.*` modülü yok, zip betiği 2.7 / 3.6 sözdizimi); EP5 command modülü sonuç biçimine geçti. Kaynak metni bekçileri aynı katılıkla güncellendi: login kullanıcı adı `baglanti.` önekiyle de kabul edilir, ama `baglanti` yalnız `resolved_clusters`'tan küme adıyla okunmalı (`ocp-playbook-username`); arşiv hedefi `argv`'nin doğrudan staging / fallback öğesi (`ocp-staging-parity`). Mutantlar kırmızı. Yerelde core 2.21 ve üretimdeki 2.16 ile koşuldu. Playbook AWX'e yeniden kopyalanmalı.

### Changed (sondaki virgül: Prettier `trailingComma` ölçüldü, `none` kalıyor, 2026-12-09)

- K19 profili (her dilin bütün kuralları) birbirinin aynası olan iki eski kuralı birlikte açık tutar: S1537 (`comma-dangle: never`) ve S3723 (`always-multiline`). Her çok satırlı yapı ikisinden birine takılır; `kalite/tum-kurallar.json` çelişen kuralı kapatmaz, ikisinin de parametresi yok.
- Yerel ölçüm: ağaç `trailingComma: all` ile biçimlenince (1594 kod dosyası) S3723 14 334 → 0, S1537 0 → 14 339; K19 toplamı 44 679 (tavan 44 624, kırmızı). Biçim değişikliği kokuyu azaltmıyor, yalnız kuraldan kurala taşıyor; yeni kodun sondaki virgül kokusu da S1537 olarak sürerdi. `.prettierrc` `none` kalır; gerekçe ve ölçüm `eslint.config.js`'deki biçim notunda.

### Added (BMW Hub › Reboot Kontrolü › Patch Set Analizi: Patch Remediation ön kontrolü, 2026-12-09)

- **İstek:** sunucu, uygulama, Web / Apache, App, OS Patch Set ve snapshot bilgisini analiz edip (1) Web ↔ App bağımlılığı ve snapshot uygunluğu, (2) yedekli sunucuların aynı patch set'te olması, (3) genel anomaliler için uyarı ve aksiyon önerisi; yalnız verilen veriyle, tahmin etmeden, doğrulanamayanı başarılı saymadan, hiçbir değişiklik yapmadan.
- **Girdi:** Reboot Kontrolü sayfasındaki yeni bölüme `sunucu;patch_set[;reboot_zamani]` listesi yapıştırılır (ayırıcı `;` `,` ya da tab; başlık satırı isteğe bağlı; liste sınırı Reboot Kontrolü limiti). Uygulama ve Web ↔ App ilişkisi Server Hub ilişki grafiğinden (`app → JVM / WAS`, `vhost → JVM`), snapshot seçilen (ya da listedeki sunucuları içeren en son) Reboot Kontrolü kaydının "önce" görüntüsünden gelir: alındı / alınamadı / doğrulanamadı (boş görüntü, iş sürüyor) / yok.
- **Kontroller (`server/server-hub/patch-analizi.cjs`, saf):**
  - Web snapshot'ı alınamamış (CRITICAL), doğrulanamamış ya da eksik (WARNING, ayrı ayrı) ilişkili Web sunucusu varsa App sunucusu snapshot kapsamından çıkarılmalı ve reboot sonrası otomatik process eşitlemeye ('sonra') dahil edilmemeli. Web bağımlılığı yoksa, yalnız ad eşleşmesine dayanıyorsa ya da kaynaklar çelişiyorsa WARNING + manuel kontrol (varsayım yok).
  - Aynı uygulamanın yedekli App (ya da Web) sunucularının hepsi aynı patch set'te: CRITICAL; iki katman birden: "uygulama tamamen erişilemez" CRITICAL; her patch set sırasında en az bir sağlıklı App ile ona bağlı bir Web kalmıyorsa (çapraz dağılım dahil) CRITICAL. Aynı set'te reboot zamanı yoksa ya da çakışıyorsa eş zamanlı kesinti riski; farklıysa sıralama notu.
  - Genel: mükerrer satır, çelişkili ya da eksik patch set, okunamayan satır, Server Hub'da bilinmeyen ya da bayat sunucu, reboot sonrası karşılaştırmayı engelleyen snapshot durumu, tek sunucuda duran katman (SPOF), birden çok uygulamaya hizmet veren ortak sunucu, hiçbir uygulamaya bağlanmayan Web.
- **Rapor:** uygulama, etkilenen sunucular, OS Patch Set, anomali tipi, risk (CRITICAL / WARNING / INFO), açıklama, snapshot uygunluğu, önerilen aksiyon; risk süzgeci, CSV; özet (uygulama, sunucu, risk sayıları, manuel kontrol); ideal patch dağılımı önerisi (Set 1: WEB1 + AP1, Set 2: WEB2 + AP2). Grafik okunamazsa analiz yapılmaz (424). Uç `POST /api/server-hub/patch-analizi` (Admin; salt okunur; denetim `patch_analizi`).
- Test: `patch-analizi.test.js` PA1-PA9 (kullanıcının örneği birebir: X iki katman aynı set, Y Web snapshot alınamadı, Z Web bağımlılığı yok; ideal dağılım; çapraz dağılım; girdi; snapshot durumları; SPOF / ortak / bilinmeyen / ZAYIF / ÇELİŞKİ; zamanlama; uç; gerçek `initServerHub` bağlantısı), `patch-set-analizi.test.tsx` PS1-PS3. Mutasyon: aynı set karşılaştırmasını, snapshot kapısını ve hizmet sürekliliği yolunu geri alan 3 mutantın 3'ü öldü.
- K19: yeni kodun kokuları kendi içinde giderildi (üçlü ifade, tekrar eden dizgi, karmaşıklık, iç içe yapı, `fieldset`). Prettier'ın `trailingComma: none` ayarıyla çakışan sonda virgül kokuları ağaçtaki S6353 ailesiyle telafi edildi: yalnız Sonar'ın bildirdiği satırdaki düzenli ifade gerçeklerinde `[0-9]` → `\d`, `[^0-9]` → `\D`, `[A-Za-z0-9_]` → `\w` (93; TypeScript ayrıştırıcısıyla, davranış aynı; dizgiyle kurulan `RegExp`, Python ve kaynak metni bekçili `jvmParam.ts` dokunulmadı).

### Fixed (LogX › OCP: seçilen pod yeniden başlamışsa log alınamıyordu; arşiv yoksa gerçek neden, 2026-12-09)

- **Üretim:** sihirbazda tek bir pod seçilmişti (`fx-engine-middleware-6d8bcf9bd7-qgw9k`); pod yeniden başlamış, adı değişmişti. Playbook'un alt dize eşleşmesi hiçbir pod bulamadı, iş `no_match` bitti ve kullanıcı genel "Transfer başarısız oldu." gördü.
- **Eski pod adı (`logx_ocp_discover_fetch.yml`):** hiçbir pod eşleşmezse ve ad Deployment (`<taban>-<RS özeti>-<5>`) ya da DeploymentConfig (`<taban>-<n>-<5>`) pod adı biçimindeyse aynı iş yükünün **güncel** pod'larının logu alınır; hedefe `pod_yedek { istenen, kullanilan }` yazılır. StatefulSet adları kalıcıdır, dokunulmaz; başka iş yükünün pod'u alınmaz. İndirme ekranı "Seçilen pod artık yok; aynı uygulamanın güncel pod'larının logu alındı" der; pod seçim bölümünün ipucu pod adlarının geçici olduğunu söyler.
- **Genel sonuç:** log alınan (ok / partial) bir hedef varken arşiv oluşmazsa sonuç artık `failed` (eskiden `no_match` dalı ok / partial sayısına bakmadan önce geliyordu). `no_match` yalnız hiçbir hedefte pod yoksa.
- **"Ayrıntı" boş kalmaz:** "Hicbir arsiv olusturulamadi" mesajı beklenen staging / fallback yollarını, stat sonuçlarını ve arşiv modülünün hata metnini taşır (üretimde "Ayrinti: " boş gelmişti).
- **İstek mesajı (`server/logx/v2/ocp-fetch-sonuc.cjs`):** arşiv yoksa neden yazılır: eşleşmeyen cluster / namespace / ad ve ne yapılacağı, ya da arşivin neden oluşmadığı. Bilinmiyorsa eski genel metin.
- **AWX:** `logx/ocp/logx_ocp_discover_fetch.yml` AWX'e yeniden kopyalanmalı (playbook değişti).
- Test: `logx-ocp-eski-pod.test.js` EP0-EP5 (gerçek playbook'un pod süzme görevi, genel sonuç ifadesi ve hata mesajı GERÇEK ansible-playbook ile; CI'da ansible zorunlu), `ocp-fetch-sonuc.test.js` OF1-OF4, `pod-yedek.test.tsx` PY1-PY2. Mutasyon: yedek dalını ve sonuç sırasını geri alan mutantlar öldü.

### Fixed (Nginx dökümü adında "private" geçen conf'u atlıyordu: intranet CORS / NO_CACHE / Konfig ölçülemedi, 2026-12-09)

- **Hata:** Nginx Hub döküm betiği (`nginx_console_dump.sh`) anahtar dosyalarını dökmemek için yolunda `private` geçen HER dosyanın içeriğini atlıyordu. adında `private` geçen sıradan bir uygulama vhost'u (`<app>-<ns>.conf`) bu yüzden dökülmedi; Portal o dosya içeriği eksik diye 6 PROD intranet sunucusunun conf'unu "okunamadı" saydı ve 357 intranet uygulamanın hepsinde CORS, NO_CACHE_JS_FILES, Eşlenik ve Konfig "ölçülemedi" göründü (sürüm paket özetinden geldiği için doğru kaldı).
- **Düzeltme:** Betik yalnız DOSYA ADINA bakar ve yalnız adı anahtarla BİTEN conf'u atlar (`…private_key.conf`, `…private-key.conf`, `…privatekey.conf`, `…privkey.conf`); adında `private` geçen sıradan conf (`…-private-keycloak-prod.conf` dahil) dökülür. Sahada etkili olması için betik AWX'e kopyalanmalı ve döküm ZORLA tam alınmalı (Nginx Hub'da Yenile / `force_full`): zamanlanmış koşu conf ağacı değişmediyse sunucuyu yeniden dökmez (iz yalnız conf boyut / mtime / yol).
- **Görünürlük:** CORS / NO_CACHE "ölçülemedi" ipucu artık ölçülemeyen sunucuların NEDENİNİ yazar (servis vhost'una bağlanamayan tanım dahil), aynı neden tek satırda (ör. "ORNGXP50, ORNGXP51: conf içeriği dökümde yok: /usr/nginx/conf.d/…conf"); Uygulamalar, Nginx filoları › Internet ve › Intranet ekranlarında.
- Test: NP8 (gerçek bash: `private` adlı conf dökülür, anahtar adlı conf dökülmez ama ağaçta görünür; Git Bash'te koşturuldu, CI Ubuntu'da koşar), IE8f, IE4, IN4, US16. Mutantlar (eski `*private*` deseni, anahtar koruması kaldırıldı, neden kaynağı / gruplama, ipucuna hücre geçirmeyen her çağrı yeri) kırmızı.

### Fixed (Nginx Yük Testi › hazırlık: sunucuda zaten var olan .gz / .br dosyaları geri alma sonrası kayboluyordu, 2026-12-09)

- Koşu hazırlığı (`hazirlik.sh` dosyalar adımı) istenmeyen yan dosyaları siliyor, istenen türü yeniden üretiyordu; geri almada yalnız yeni üretilenler siliniyordu. Testten önce sunucuda zaten bulunan önceden sıkıştırılmış dosyalar (uygulama ekibinin `.gz` / `.br`'si) böylece kalıcı olarak kayboluyor ya da başka seviyeyle değişmiş kalıyordu. Artık mevcut yan dosyalar silme ya da üretimden önce koşunun yedek dizinine (içerik ve izinleriyle) alınır, geri almada geri yüklenir (`cp -p` + `cmp` + atomik `mv`). Yan dosya yolunda sembolik bağ ya da değiştirilmiş dizin izlenmez; yedek başka bir dizine aitse geri alma yapılmaz ve yedek korunur (`hata`). Belgeler: `docs/NGINX-YUK-TESTI.md`, playbook README.
- Test: `nginx-loadtest-ayna.test.js` (mevcut `.gz` / `.br` geri yüklenir, yeni dosya silinir, sembolik bağ izlenmez; Linux'ta koşar).

### Added (Server Hub › Bulgular: "elle doğrulandı, burada bulgu yok", 2026-12-09)

- **İstek:** "Retirement Analizi sekmesinde bulguyu doğrulama var. Aynı şey Bulgular sekmesinde de olsun." Bulgular'da her satırın "İşlem" kolonunda **Bulgu yok (elle)…** düğmesi: zorunlu notla (en az 5 karakter: neye bakıldı, neden bulgu yok) kaydedilir. Kim / ne zaman / not tutulur; **Geri al** onaylıdır. Yalnız Admin (Server Hub zaten Admin'e açık).
- **Etki:** doğrulanan bulgu hiçbir sayaçta, kartta ya da sunucu durumunda sayılmaz (seviye "sorun yok"; Admin'in "Kurallar & Limitler"deki "sorun yok"u ile aynı anlam, ama yalnız O bulgu için). Bulgular'da varsayılan gizlidir; **Elle doğrulananlar (N)** süzgeci yalnız onları gösterir. Sunucu panelinde satırda "✓ elle doğrulandı, bulgu yok (kim · tarih)".
- **Kanıt imzalı** (Retirement Analizi'ndeki elle kontrol deseni): kayıt bulgunun o anki metninin imzasını taşır. Veri değişirse (yeni değer, bayat kanıt, şema okunamadı eki) işaret **düşer**, bulgu yeniden sayılır ve "önceki elle kontrol: veri değişti (kim · tarih)" notu görünür; eski doğrulama yeni duruma sessizce uygulanmaz. Bulgunun kimliği sunucu + alan + kod + hedef (JVM / nesil / vhost / EAR); eylem ve tazelik kapılarından önce hesaplanır, eylem kalksa da değişmez.
- **Okunamadı ≠ yok:** kayıtlar okunamazsa işaretler uygulanmaz ve ekran bant gösterir; yazım 424 döner. Bulgu kalktıysa ya da kanıtı siz bakarken değiştiyse 409.
- **Depo:** Portal DB `server_hub_bulgu_kontrol` + `server_hub_bulgu_kontrol_gecmisi` (karar + geçmiş tek işlem; veri kataloğunda). Uçlar `PUT /api/server-hub/bulgu-kontrol`, `GET /api/server-hub/bulgu-kontrol/gecmis`; denetim kaydı `bulgu_kontrol`.
- **Kimlik / imza özeti:** sha256'nın ilk 32 hex'i (md5 değil; güvenlik amaçlı değil, değişiklik izi).
- **K19:** yeni kodun kokuları kendi içinde giderildi (üçlü operatör, sihirli sayı, `continue`, karmaşıklık, iç içe şablon, JSX ok fonksiyonu; durum bandı `<output>`); ayrıca S7728 `forEach` → `for…of` (42 yer; alıcısı TypeScript tip denetleyicisiyle dizi — tek parametrede Set — olduğu kanıtlanan, gövdesinde `return` / `this` olmayanlar; Map hiç dönüştürülmez). Ölçüm 44681, tavan 44688'den oraya indi; zafiyet 0, bütün puanlar A.
- Test: `bulgu-kontrol.test.js` BK1-BK7 (kimlik, katman, `assess` bütünlüğü + bayat kanıtta düşme, depo doğrulaması ve tek işlem, okunamadı, uç 424 / 409 / 200), `bulgu-elle-kontrol.test.tsx` BE1-BE6. Mutasyon: imzayı yok sayan, 'ok' atamayan, anahtarı kapılardan sonra hesaplayan ve gizlemeyen 4 mutantın 4'ü öldü.

### Changed (K19: proje sahibinin 12-07 / 12-08 commit'leri incelendi; satır sonu yorum, şablon dizgi ve küçük birebir dönüşümler, tavan 44834 → 44688, 2026-12-09)

- **İnceleme (PR'sız 3 commit; `main` CI'ı yalnız K16'da durduğu için testleri ve Sonar'ı hiç koşmamıştı):** `41cf407a` BMW Hub › Ürün Sorgu (yeni salt okunur uç: görünürlük kapısında, girdi 1000 ile sınırlı, SQL parametreli ve 2100 parametre altında parçalı; menü sırası göçü yalnız Portal tablolarında, DDL yok), `497d5f55` passthrough bağlantı deseni (kolon yoksa `COL_LENGTH` ile anlaşılır ve sorguya girmez, sonuç "ölçülemedi"), `6d66abf8` Nginx envanter güncelleme tarihi (ekran ISO'yu dilimleyerek duvar saatini aynen gösterir, saat dilimi kayması yok). Bu sınıflarda bulgu yok; tam suit yeşil.
- **K19:** bu üç commit tavanı 44834'ten 44927'ye çıkarmıştı (+93; 35'i Prettier'la çelişen sondaki virgül). Davranışsız mekanik düzeltme (AST araçları):
  - S139 satır sonu yorum (372): yorum bir üst satıra, aynı girintiyle. Yalnız satırın ilk karakteri bir tokenın başıysa (dizgi / şablon / JSX metni içinde başlamıyorsa); yönerge yorumları hariç.
  - S3512 dizgi birleştirme → şablon (47): yalnız ilk iki teriminden biri dizgi olan zincirler (sayısal toplama olmaz); başka bir şablonun içindeki (iç içe şablon S4624 doğururdu) ya da 170 karakteri aşacak olanlar atlandı.
  - Sonradan gelen iki PR'sız commit (`444e47b0` +40, `6fe2de3b` +194: çoğu sondaki virgül ve üçlü operatör) için ek birebir dönüşümler: S7735 else'li olumsuz koşul 11 (dallar yer değiştirir), S1940 12 (yalnız `!!(karşılaştırma)` ve `!(a === b)`; NaN'a dayanıklı `!(x > 0)` dokunulmadı), S6594 `match` → `exec` 18 (yalnız `g` bayraksız regex; kaynak metni bekçili 4 dosyada yapılmadı: CR1 / CR4 / SV3 / NC1), S7778 ardışık `push` 4 (yan etkisiz argümanlar), S7744 TS spread 7, S9073 2, S139 2.
  - Ölçüm **44688** (bütün puanlar A, 0 bug); `main`'deki tavan 44834'ten oraya indi.
  - `444e47b0` (SPA Uygulamalar sadeleşme, RP istek kararı fonksiyona taşındı) ve `6fe2de3b` (CORS / NO_CACHE kolonları, yalnız arayüz) incelendi: taşınan mantık birebir, "ölçülemedi" ile "yok" ayrımı korunuyor; bulgu yok.
- Veri kataloğundaki 172 satır başvurusu fark eşlemesiyle taşındı (VB4 yeşil). `double-submit-guard` H2 kaynak bekçisi FileX'teki yorumun yeni yerini bekler (eski yerleşime karşı kırmızı).

### Fixed (SPA sürüm ve Eşitle yalnız uygulamanın ağ sınıfının Nginx filolarına bakar, 2026-12-09)

- **Hata:** Sürüm hükmü (Uygulamalar › Sürüm, Özet'teki OpenShift karşılaştırması, S3) ve Eşitle uygulamanın paketinin bulunduğu BÜTÜN yeni PROD Nginx filolarına bakıyordu. Intranet uygulamanın internet Nginx'inde (Glomo / Glomo dışı) kalmış artık paketi sürüm sayılıyor, "sunucularda farklı" / "geride" gibi yanıltıcı hüküm üretiyor ve Eşitle o filoyu aday gösteriyordu (intranet uygulama internet Nginx'ine kurulabilirdi); internet uygulama için tersi de geçerliydi.
- **Düzeltme:** Sürüm, bayat dökümden son bilinen sürüm ve Eşitle (sunucu adayları + ekran düğmesi) yalnız ağ sınıfının filolarına bakar: intranet → intranet filosu, internet → Glomo + Glomo dışı, sınıf belirsiz → hepsi (eski davranış). Yanlış filodaki paket sürüm sayılmaz ve oraya eşitleme yapılmaz; yerleşim bulgusu (S4 / S5) ayrıca yazmaya devam eder. "Paket yok" yalnız sınıfın filoları tam ölçüldüyse denir (başka sınıfın ölçülemeyen sunucusu sonucu bozmaz). Satırın `deploy.surumFilolari` alanı yeni; eski sunucu yanıtında ekran aynı kuralı kendi uygular.
- Test: EB52 (sınıf filoları: sürüm, bayat sürüm, Eşitle, "paket yok" kapsamı), EB20 / EB49 sınıfının filosunda kurulu uygulamayla, EB50 internet sınıfıyla, PK12 (ekran Eşitle; eski yanıt). Dokuz mutant (tüm filolar, intranet sınıfı yok sayılır, bayat süzgeci, Eşitle filoları, ölçülemeyen kapsamı iki yönde, ekran yedeği iki yerde) kırmızı.

### Added (SPA Uygulamaları › Uygulamalar: CORS ve NO_CACHE_JS_FILES kolonları, 2026-12-08)

- **Kolonlar:** RVP Durumu'ndan sonra **CORS** (izinli origin sayısı, "Tüm originler (*)" ya da yok; originler ipucunda) ve **NO_CACHE** (`NO_CACHE_JS_FILES` var / yok; önbelleğe alınmayan JS dosyaları ipucunda). Kolonlar menüsünden gizlenebilir. Kaynak Nginx filoları › Internet / Intranet sekmeleriyle aynı ölçüm (servis envanteri, yeni PROD Nginx filolarındaki tanım): uygulamanın tanımlı olduğu her servis; servislerde aynıysa tek değer (servis adları ipucunda), farklıysa servis başına ("GLOMO: 1 origin; OPENBANKING: yok"). PROD dışı ya da Nginx'te kurulu olmayan PROD uygulama "—" ("yok" demek değil); Nginx'te kurulu ama servis tanımı bulunamayan, kurulumu ölçülemeyen ya da özette olmayan uygulama, servis envanteri okunamazsa ya da conf ölçülemediyse "ölçülemedi" (Nginx sütunuyla çelişmez; ölçülmemiş veriden yokluk çıkarılmaz). CSV `cors` / `no_cache_js_files`.
- Test: US15 (saf karar: tek / servis başına / — / ölçülemedi), ekran hücreleri ve CSV, kolon düzeni bekçileri yeni kolonlarla. On mutant (PROD dışı ve tanımsız "yok", her zaman tek hücre, NO_CACHE yerine CORS ölçümü, envanter hatası "—", CSV ve hücrede yanlış kolon, Nginx'te kurulu / ölçülemeyen / özette olmayan uygulamada "—") kırmızı.

### Changed (OpenShift'te istek (7 gün): passthrough route'larda gerçek bağlantı sayısı, 2026-12-08)

- **Hücre:** SPA Uygulamaları › Uygulamalar "İstek (7g)" ve Nginx filoları › Intranet "OpenShift'te istek (7 gün)" yalnız bağlantı sayan (passthrough) route'larda artık sayıyı yazar: "var · yoklama deseni?" yerine "12.345 bağlantı · yoklama deseni?"; HTTP isteği de ölçülen uygulamada "4.321 istek · 99 bağlantı" (bağlantı istek değildir, toplanmaz). "≥" yalnız gerçekten eksik ölçümde (ölçülemeyen route ya da 7 günden kısa istek / bağlantı ölçümü); tam ölçülen bağlantıda uyarı tonu yok. 7 günden kısa ölçülüp hiç istek görülmeyen hücre "kısmi" yerine kaç gün ölçüldüğüyle "0 (3 gün)" (Dynatrace yedeğinde pencere bilinmiyorsa "0 (pencere ?)"). Kaynak canlı OpenShift router metriği (route trafik tablosu, `conn_total`); route envanteri kolonları ayrı kalır.
- **Sunucu:** SPA özetinin `trafik.ocp` alanına `baglantiConn7` (yalnız bağlantıyla "var" olan route'ların 7 gün `conn_total` toplamı; böyle route yoksa null) ve `baglantiGun` (toplamın en az kaç ölçülen günden geldiği), `genisPencere` (pencerede route trafik işinin ilk koşusundan 7 günden uzun satır: sayı fazla olabilir; hücre uyarı tonu ve ipucu notuyla). İpucu bağlantının istek olmadığını söyler (passthrough'ta router TLS'i açmaz; HTTP'yi ölçen route'ta yalnız bağlantı TLS yoklaması olabilir). Eski sunucu yanıtında alan yoksa hücre eskisi gibi.
- Test: SO53 (sunucu toplamı: HTTP route'unun bağlantısı ve ölçülemeyen route girmez), IN14 (hücre metinleri, alt sınır, eski yanıt), IN7 / İstek (7g) güncellendi. On mutant (kısa bağlantı günü, ölçülemeyen route, ton, bağlantı route'u yokken alan, desen eki, sunucuda tüm route'ların toplamı, en kısa gün yerine en uzun, geniş pencere işareti sunucuda / tonda / ipucunda) kırmızı.

### Added (Admin › Denetim Kayıtları: kim hangi AWX işini tetikledi, 2026-12-08)

- **Kayıt:** Portal'ın AWX'te başlattığı her iş `awx_job_launch`, OCO penceresine zamanladığı iş `awx_job_schedule` denetim kaydı yazar: tetikleyen kişi (rolüyle), kaynak ekran (ör. Self Servis Otomasyon, Nginx Hub › Nginx RVP Operations, LogX › ocp_app_discovery, OpsX, Telnet, ScaleX, Server Hub, Retirement, Crypto Hub, Application Hub, AI Analist), şablon adı, iş / schedule numarası, AWX sunucusu ve hedef (limit ya da `target_host`). Başlatılamayan ya da zamanlanamayan iş de `fail` olarak yazılır; hata metni yazılmaz (değişken değeri taşıyabilir), yalnız HTTP durumu ve kodu. AWX yanıtı hiç alınamadıysa (zaman aşımı, bağlantı kopması) "sonuç belirsiz: iş başlamış olabilir" denir. Ekrandaki ad (Self Servis katalog başlığı, kayıt adı) AWX şablon adından farklıysa ikisi de yazılır. Smart onayı sonrası, OCO penceresinde ve yeniden tetiklemede başlayan işler kaynağında bunu söyler; yeniden tetiklemede ve LogX'te başkasının talebini ilerleten admin için kayıt tetikleyen kişiye yazılır (AWX'e giden talep sahibi değişmez). Arka plan işleri (saatlik tarama, onay sonrası vhost kaldırma) `system` ya da işi başlatan kişiyle.
- **Ekran:** Modül süzgecine "AWX işleri (kim hangi işi tetikledi)", yeni "Ayrıntıda ara" kutusu (ör. "Nginx RVP", "Self Servis"); bu satırlarda aksiyon "AWX işi başlatıldı / zamanlandı" (başarısızsa "başlatılamadı / zamanlanamadı"), ayrıntı tek satır özet (kaynak › şablon · iş no · AWX · hedef). Ham ayrıntı üzerine gelince ve CSV'de.
- **Sunucu:** `GET /api/portal-audit` `detailContains` (düz metin, LIKE özel karakterleri kaçırılır, 200 karakter).
- Test: IT1–IT8 (sunucu; IT5 bekçi: AWX iş başlatan her çağrı yeri kaynak verir, kendi körlüğü de sınanır; IT6 yanıtsız hata / HTML 502; IT8 kimlik bağlantıları), LS5–LS6 (Self Servis ucu, OCO zamanlaması), PA1–PA3 (ayrıntıda arama), IT-U1–U6 (özet), Denetim sekmesi (modül, arama, özet). Mevcut çağrı testleri yeni argümanla güncellendi (AI Analist, LogX OCP sağlığı, OpsX WAS).

### Added (SPA Uygulamaları › Uygulamalar: route envanteri trafiği kolonları, 2026-12-08)

- **Kolonlar:** İstek (7g)'den sonra **Trafik Durumu**, **Trafik İstek**, **Trafik Bağlantı** (Kolonlar menüsünden gizlenebilir). Kaynak `dbo.BMW_Openshift_Route_Inventory`'nin `traffic_status` / `traffic_req_total` / `traffic_conn_total` (/ `traffic_days`) kolonları (route_inventory job'ı); route'ların pencereleri farklıysa ipucu "pencere karışık (1–7 gün)" der, tek gün yazmaz. Uygulamanın her route'u KENDİ cluster'ının satırıyla, route adıyla eşlenir (adres yalnız tek anlamlıysa yedek: adreste tek envanter satırı, o satırın route'u keşifte yok ve keşifte o adreste tek route; path tabanlı aynı host'ta kardeş route'un sayısı kopyalanmaz); route'lardan biri ACTIVE ise ACTIVE, hepsi IDLE ise IDLE; ölçülmeyen route varken sayılar "≥ N" ve "IDLE" yerine "IDLE (kısmi)". Kolonlar tabloda yok / envanter okunamadı / route envanterde yok → sebepli "ölçülemedi" (0 ya da IDLE yazılmaz). CSV `trafik_durumu` / `trafik_istek` / `trafik_baglanti`.
- **Sunucu:** kolonlar şemadan yoklanır (üçü yoksa sorguya yazılmaz; `traffic_days` yoksa NULL). Uygulama özeti `/spa-discovery` gövdesine girmez (10 bin satırlık yanıt 8 MB bütçesini aşardı); SPA özeti satırının `trafik.env` alanına gider, kolon durumu yanıtta tek alan (`envTrafikKolonu`).
- Test: SR-ET1 / SR-ET2 / SR-ET3 / SR25b (sunucu), EB51 (özet), US14 (saf), ekran hücreleri ve CSV; kolon düzeni bekçileri yeni kolonlarla. Sekiz mutant (bilinmeyen durum ölçülmüş sayılır, kısmi → IDLE, başka cluster'ın satırı, gövdeye yazılır, eksik kolon seçilir, route-yok sebebi, alt sınır işareti, ölçülemedi CSV'de 0) ve eşleme / pencere için altı mutant (adres yedeği korumaları tek tek, yorumlanamayan satır adrese düşer, karışık pencere tek gün) kırmızı.

### Added (SPA Uygulamaları › RVP Durumu: location başına istek, 2026-12-08)

- **Location:** RVP Durumu hücresinde her servisin altında uygulamanın o servisteki location'ı (eski PROD / non-prod config yolu; yeni PROD dizin kurulumunda `conf.d/<dosya>`) ve o location'ın 7 günlük RP isteği. Intranet uygulama internet RP'de tanımlıysa (çelişki) location ve isteği de yazılır; uygulamanın İstek kolonuna girmez. Başka ortamın tanımı (ve ortam eki olmayan namespace'te her tanım) ortam adıyla işaretlenir; servis adı çözülemeyen tanımın location'ı da ayrıca yazılır. CSV `rvp_durumu` location'ları taşır.
- **Sunucu:** `rpYer` (servis, ortam, yer, durum, req7); grup isteği uygulama düzeyi RP isteğiyle aynı kural (ölçülemedi "yok" değil; taranmayan RP sunucusu varken 0 alt sınır, "kısmi").
- Test: SR-RS7 / SR-RS7b (sunucu), US13 (saf), RVP hücresi location satırı (ekran). Sekiz mutant (çelişki ve tanımlı dalında alan yazılmaz, taranmayan host yok sayılır, dizin etiketi, ortam işareti, ortamsız uygulamada ortam işareti, servis süzgeci, adsız location düşer) kırmızı.

### Changed (Nginx Hub › SPA Uygulamaları › Uygulamalar: sade tablo, 2026-12-08)

- Kullanıcı: "Uygulamalar bölümündeki karmaşıklığa artık bir son verelim". Sütunlar yalnız Namespace | Uygulama | Ortam | Ağ | İstek (7g) | Sürüm Nginx / OpenShift | Ekip | RVP Durumu | Eşitle. Route, Nginx ve Sorun sütunları kalktı: route envanteri, reverse proxy ayrıntısı, Dynatrace isteği, ağ kaynağı / çelişkisi ve sorunların neden cümleleri satır açılımında; servis başına Nginx eşitliği ve sorun metni CSV'de (`nginx`, `sorunlar`). Sorun, atıl ve servis süzgeçleri yerinde. Eski görünüm kaydındaki kaldırılan sütunlar yok sayılır; gizlenebilen yalnız İstek ve Ekip.
- Ağ yalnız Intranet / Internet yazar (sınıf çıkmadıysa "—", nedeni ipucunda). İstek (7g) yalnız OpenShift router route metriğinden (Thanos / Prometheus): kaynak etiketi yazılmaz, route metriği karar veremezse Dynatrace'e düşülmez, "ölçülemedi" (atıl süzgeci aynı kuralla sayar).
- RVP Durumu: uygulamanın tanımlı olduğu internet reverse proxy servisleri okunur adla (conf.d servis anahtarından, ör. GLOMO-OPENBANKING → "Glomo Openbanking") ve her servisin kendi isteğiyle ("istek var · N" / "istek yok" / "istek görülmedi (kısmi)" / "ölçülemedi"). Tanımlı değil, ölçülemedi ve kapsam dışı ayrı; intranet uygulama "—", internet RP'de tanımlı intranet uygulama servisleriyle "çelişki". Sunucu servis başına isteği (`rpServisIstek`) uygulama düzeyiyle aynı kuralla hesaplar; çelişkinin servisleri `rpCelismeServis`.
- Eşitle: Admin'e, yalnız Nginx'te fark varken (filoda birden çok sürüm, eksik sunucu ya da OpenShift farkı) düğme; mevcut plan + "PROD" onay akışı paketi OpenShift sürümüne getirir. Admin olmayan "fark var" görür; fark yoksa "—"; PROD dışı "kapsam dışı"; özet okunamadıysa, uygulama özette yoksa ya da Nginx dökümü bayatsa "ölçülemedi" (fark yok denmez). Karar `esitleDurumu` (hücre ve CSV `esitleme` aynı). Düğme taze Nginx dökümü ister.

### Fixed (SPA Uygulamaları: Nginx sürümü her satırda "ölçülemedi", 2026-12-08)

- Kök neden iki: (1) `ocpSurumHukmu` OCP okunamadı / PROD cluster yok / okuma yok / OCP bayat erken dönüşlerinde Nginx sürüm listesini boş döndürüyordu; (2) Nginx dökümü bayatsa (`TAZE_SAAT`) sürüm hiç gösterilmiyordu. Liste artık her dönüşte gelir (karşılaştırma yok, hüküm yine ölçülemedi); taze ölçüm yoksa son bilinen bayat dökümün sürümü `nginxBayat` ile gelir, ekranda "(bayat)" ekiyle soluk yazılır, hükme ve "aynı" kuralına girmez (sebep `nginx-bayat`).
- Test: `spa-envanter-ozet` SO52, `spa-envanter-birlestir` EB21b, `spa-rp` SR-RS6, ekran US10-US12, IN7 (`yalnizOpenShift`) ve SPA Uygulamaları RVP / Eşitle / bayat sürüm; eski sütun testleri CSV ve satır açılımına taşındı. Mutasyon: 8 mutantın 8'i öldü.

### Fixed (Nginx Hub › Envanter: güncelleme tarihi yanlış ve kırpık, 2026-12-07)

- Kullanıcı: "nginx_metadata job'ını tetiklememe rağmen Envanter güncellenmiyor, tepede 'Wed Sep 23 2026 10:' yazıyor". İki ayrı neden. (1) Portal: `source_last_update` sürücüden `Date` gelir; en yeni değer düz `.sort()` ile seçiliyordu, `Date`'ler metin olarak ("Wed" > "Mon") sıralandığından en yeni değil haftanın günü harfçe en büyük tarih seçiliyor, `String(Date)` de ekrana kırpık düşüyordu. `enYeniKayitZamani` (`server/audit/nginx-inventory-summary.cjs`) zaman damgasıyla karşılaştırır ve ISO döndürür; ekran tarih + saati gösterir. Test: iki yeni durum (karışık günler; metin, boş ve çözülemeyen değer). (2) Ansible (ayrı depo): bozuk nginx ikilisi olan tek sunucunun hata metni `nginx_version` sütununa sığmadı, yükleyici tüm yüklemeyi geri aldı ve tablo eski kaldı; düzeltme Ansible deposunda.

### Added (SPA istek: passthrough route saatlik bağlantı deseni, 2026-12-07)

- Kullanıcı: passthrough route'ta router yalnız TCP bağlantısı sayar; gerçek kullanıcı trafiğini izleme / yoklama bağlantısından ayırmak için saatlik desen, Prometheus'a ek yük getirmeden. `route_traffic` işi bağlantı sorgusunu saat başına 1 saatlik dilimle okur ve günlük satıra `conn_day` (yerel 09-18), `conn_night` (00-06), `conn_active`, `conn_hmin`, `conn_hmax`, `conn_hours` yazar (saatlik satır yok).
- Sunucu: `route-trafik.cjs` altı kolonu `COL_LENGTH` ile yoklar; hepsi varsa AYNI route sorgusunda yalnız `conn_hours = 24` günlerini toplar (ek sorgu yok), biri bile yoksa hiçbiri sorguya girmez ve desen ölçülemedi olur (0 değil). Hüküm `server/nginx-console/baglanti-deseni.cjs` (eşikler tek yerde, sahada kalibre edilmeli): 3 günden az tam ölçüm → ölçülemedi; gündüz saatlik ≥ 3 × gece ve ≥ 1 → kullanım; her gün ≥ 22 aktif saat, gece > 0, gündüz / gece 0,67–1,5 ve en yoğun / en sakin saat ≤ 3 → yoklama; aksi belirsiz. Uygulama düzeyinde (`ocpIstegi.desen`): bir route kullanım ise kullanım, yalnız hepsi yoklama ise yoklama. Desen yalnız bağlantıyla "var" olan route'ta hesaplanır; "var" / "yok" hükmünü ve HTTP ile ölçülen sayıları değiştirmez.
- Ekran: Nginx filoları › Intranet ve SPA Uygulamaları "OpenShift'te istek (7 gün)" hücresi ve CSV `istek_7g` kolonu yalnız bağlantıyla "var" iken "var · kullanım deseni" / "var · yoklama deseni?" / "var · desen belirsiz" yazar; ipucunda gündüz / gece saatlik ortalama, en az aktif saat, gün sayısı ve "işaret, kanıt değil" notu. Desen ölçülemediyse ya da sunucu eskiyse "var" kalır.
- Test: `baglanti-deseni` BD1-BD6 (yeni; her dal ve sınır), `route-trafik` RT8, `spa-envanter-ozet` SO51, ekran IN14 ve SPA Uygulamaları bağlantı deseni / CSV. Veri kataloğunda `route-trafik.cjs` satır başvurusu kaydı, tablo amacı yeni kolonları anar.

### Added (BMW Hub › Ürün Sorgu, 2026-12-07)

- Kullanıcı: "sana sunucu veya ip listesi verdiğim an bana her sunucuda hangi ürün var veritabanından çekip göstersin". Sol menüde BMW Hub grubunda IP/Sunucu Sorgu'nun hemen altında yeni sayfa `/urun-sorgu` (görünürlük anahtarı `UrunSorgu`, Admin + User). Sunucu adı (kısa ya da FQDN) ve/veya IP listesi yapıştırılır; her girdi için sunucu, ortam, OS ve kurulu ürünler (NGINX, IHS, RHA, JBOSS, WAS, CTG) sürümüyle gösterilir. Üstte ürün başına sunucu sayısı; bulunamayan girdiler nedeniyle (IP envanterde yok / IP bir sunucuya ait ama sunucu ürün envanterinde yok / sunucu yok), geçersiz girdiler ayrı; sonuç TSV olarak panoya kopyalanır.
- Sunucu: salt okunur `POST /api/selfservice/urun-check` (diğer sorgu uçlarıyla aynı admin kapısı muafiyeti ve görünürlük ailesi). IP önce `dbo.IPInventory` ile host(lar)a (yükleyicinin tireli host bölmesi onarılır; tablo günlük yüklemede boşsa IP'ler "yok" değil "IP envanteri boş" der, ekranda uyarı), ayrıca `dbo.Inventory.ip` hücresindeki IP'lerle (çok IP'li hücre) doğrudan eşlenir; sunucu adı kısa ad ifadesiyle aranır (kısa ad girdisi FQDN kayıtlı satırı, FQDN girdisi kısa ad satırını bulur); ürünler `dbo.Inventory` `*_version` sütunlarından (dolu = kurulu). Tabloda sütunu olmayan ürün "kurulu değil" sayılmaz, yanıtta `eksikUrunSutunlari` ile söylenir ve ekran "bilinmiyor" der. Boş envanter 503 (bulunamadı denmez); girdi 1000'de kesilir ve kesme yanıtta / ekranda görünür; sorgular parametreli ve MSSQL parametre tavanı için parçalı. Kurallar `server/selfservice/urun-sorgu.cjs`.
- Menü sırası: mevcut kurulumda tek seferlik `placeUrunSorgu()` (işaret `portal_config_blobs`) Ürün Sorgu'yu IP/Sunucu Sorgu'nun altına yerleştirir, sonraki sayfaları bir kaydırır. Veri kataloğuna iki okuyucu eklendi.

### Fixed (repo hijyeni: kökteki yetim `x` dosyası, bekçinin kök kör noktası, 2026-12-07)

- Kökte, içeriği yalnız "placeholder" olan `x` dosyası 2026-12-03'ten beri duruyordu (`400a1391`). Hiçbir yerden anılmıyor; silindi.
- Bekçi onu görmüyordu: kökte yalnız `*.md` taranıyordu, uzantısız ad da hiçbir zaman "anılmaz". `scripts/repo-hijyeni.cjs`'e kök kapsamı eklendi: kökteki her dosya ya bir aracın adıyla bulduğu yapılandırma (`KOK_ARAC`, 24 dosya) ya da belge olmalı. Test RH4 (sentetik `x` ve `notlar.txt` yakalanır, alt dizin ve araç dosyası yakalanmaz; liste dar). Mutasyon: kök kapsamını kapatan mutant öldü.

### Fixed (Nginx Yük Testi › gece kuyruğu: aynı hedefe iki kuyruk yarışı, 2026-12-07)

- Kuyruk oluşturma, "aynı hedefte aktif kuyruk var mı" kontrolü ile kuyruk / öğe / hazır yazımını tek veritabanı işleminde yapar; kontrol `WITH (UPDLOCK, HOLDLOCK)` ile hedef aralığını işlem bitene kadar kilitler (yeni dizin `IX_nlk_hedef`). Eskiden kontrol ile yazım ayrıydı: aynı anda gelen iki istek aynı sunucuya iki kuyruk açabilir, gece iki yük testi dinlenmesiz art arda koşabilirdi. Yazım yarıda kalırsa işlem geri alınır (eski "yarım kuyruğu HATALI kapat" adımı kalktı); yarım kalmış eski satır listede görünür ve İptal edilebilir.
- Test: `kapi.test.js` YKP60b (paralel iki istekten yalnız biri, yarım kuyruk, geri alma), `kuyruk.test.js` KQ10. Mutasyon: kilit ipucunu, işlem içi kontrolü ve `hazir = 1` koşulunu geri alan 3 mutantın 3'ü öldü. Veri kataloğunda kayan `kuyruk.cjs` satır başvuruları düzeltildi.

### Changed (SPA ağ sınıfı: networkDomain anahtarı yoksa internet sayılmaz, 2026-12-07)

- Kullanıcı kararı (2026-12-01 "anahtar yok = internet" kuralının yerine): ConfigMap'te (application.json / config.json) networkDomain anahtarı yoksa uygulama internet **sayılmaz**; sınıf iki kipte de (geçiş ve kalıcı) uzun route TLS tipinden gelir: passthrough → internet, reencrypt → intranet; edge / TLS'siz / yalnız kısa DNS → sınıf yok (ekranda "Diğer"). Anahtar varsa yine o kazanır, route çelişirse yalnız uyumsuzluk bulgusu. Bayat / ölçülemeyen networkDomain davranışı değişmedi. Neden: taze taramada anahtarı olmayan satır çoğunluktaydı; eski kural yüzünden Nginx Hub › SPA Uygulamaları'nda PROD uygulamalarının neredeyse hepsi Internet görünüyordu.
- Sunucu: `ndEtkin` anahtar yokta değer vermez (`durum: 'yok'`, `olculdu: true`, sebep `nd-yok`; "ölçülemedi" uyarısı çıkmaz), `sinifKarari` route'a geçer, `agSinifi` kaynağı `route` + sebep `nd-yok`. `nd-varsayilan` kaynağı, `beyan-eksik` alt etiketi, `uyumsuzluk.beyanEksik`, `varsayilan` alanları ve `ND_VARSAYILAN` kalktı. Servis envanteri (Kural B) anahtarsız uygulamada route sınıfını kullanır; route da sınıf vermiyorsa `bilinmiyor` (`nd-yok-route-yok`); `intranet-filo-varsayilan` ihlali kalktı. App Hub networkDomain özeti anahtar yokta `etkin: null` döner; bir PROD cluster'da anahtar var, ötekinde yoksa anahtar kazanır (anahtarsız cluster karşılaştırmaya girmez, `farkli` değil). Anahtar yok ve route sınıf vermiyorsa ağ sınıfı sebebi route sınıfını taşır (`nd-yok-route-<karisik|diger|bilinmiyor|yok>`); servis envanterinde route hiç ölçülmediyse sebep `nd-yok-route-olculemedi`.
- Ekran: Ağ ipucu "networkDomain anahtarı yok; route TLS tipinden." der (yedek metninden ayrı); sınıf çıkmadıysa nedeni route sınıfıyla yazar (edge / karışık / okunamadı / route yok); Nginx filoları › Intranet'teki "sınıfı internet (networkDomain beyanı yok)" etiketi kalktı. `docs/KURUM-AYARI.md` ve App Hub playbook README'si güncellendi.

### Changed (K19: test dosyalarındaki bütün bulgular, tip düzeyi temizlik, 2026-12-06)

- **Test kapsamlı kurallar (test dosyalarında kalan tek bulgular, 624 → 0):**
  - S9073 bileşik assert (433): `assert.ok(A && B, mesaj)` → `assert.ok(A, mesaj); assert.ok(B, mesaj);` (AST aracı, 428 yer; 5 yer elle: yan etkili olabilecek mesaj bir kez hesaplanıp değişkene alındı). Eşdeğer: A yanlışsa ilk assert fırlatır, B eskisi gibi hiç değerlendirilmez. Kırmızı olduğunda artık hangi koşulun düştüğü görünür.
  - S5906 en belirgin eşleştirici (185): `expect(x.length).toBe(n)` → `expect(x).toHaveLength(n)`, `toBe(null)` → `toBeNull()`.
  - S8968 (5): yerelde (CI dışı / Windows) erken dönen beş test artık `t.skip(gerekçe)` ile atlandığını söylüyor; eskiden sessizce "geçti" görünüyordu. CI'da (`CI=true`) aynı kapı olarak koşarlar.
  - S5914 (1): her zaman geçen `expect(true).toBe(true)` kurulum testi, jsdom ve jest-dom eşleştiricilerinin gerçekten yüklendiğini sınıyor.
- **Tip düzeyi (çalışma zamanı aynı; derlemede silinir):** S4325 gereksiz `as` / `!` (85; `typescript-eslint` `no-unnecessary-type-assertion` düzeltmesi, iki yerde dönüşüm yerine tip yüklemi; kuralın yanlışlıkla gereksiz saydığı, tip denetiminin istediği üç dönüşüm yerinde bırakıldı). S1128 kullanılmayan import (29): `KosuAyrinti` hiç çağırmadığı `bellekDetayVar`'ı içe alıyordu; fonksiyon eklendiği 11-04'ten beri hiçbir yerde kullanılmamış, silindi. S3863 aynı modülden iki import birleşti (7 dosya).
- **S7748** sıfır kesirli sayı (35): `100.0` → `100` (aynı sayı).
- **K19:** ölçüm 45638 → **44834** (−804), tavan oraya indi; bütün puanlar A, 0 bug, 0 zafiyet, borç oranı %3,0 → %2,9. Test dosyalarında açık bulgu kalmadı. Kaynak metnine bakan iki bekçi (IR9, IS3) aynı koşulun `as`'sız yazımını bekleyecek biçimde güncellendi.

### Fixed (README: yerel giriş notu, 2026-12-06)

- 36048d73 README'den eski yerel giriş satırını kaldırmıştı (o desen zaten sunucuda reddediliyor), başlık boş kaldı. Not tamamlandı: `.env.local`'de `LOCAL_ADMIN_USER` / `LOCAL_ADMIN_PASS`; parola boşsa ya da kullanıcı adıyla aynıysa giriş reddedilir (`docs/SETUP-SIMPLE.md`). Belgede örnek parola yok; depoda başka belge de yerel giriş bilgisi taşımıyor.

### Changed (bağımlılıklar: 7 günü dolmuş güncellemeler, 2026-12-06)

- `npm update --before=2026-11-29` (`gelistirme/`, `--ignore-scripts`), ardından `npm run manifest`: `mssql` 12.8.3, `undici` 8.14.0, `eslint` 10.16.0, `eslint-config-prettier` 10.1.9, `lint-staged` 17.6.3, `postcss` 8.5.34 ve 19 alt paket (`@babel/*` 7.29.16, `tldts` 7.6.3, `hono` 4.13.23 …). Paket aralıkları kurulu sürümlere çekildi. Hepsi `registry.npmjs.org`'dan, yeni kurulum betiği yok; `npm audit` 0.
- `--before` geçmişe dönük çözümleme yaptığı için güvenlik istisnasıyla alınmış `minimatch` 11.0.10'u 11.0.9'a geri düşürüyordu (GHSA-3924-r96c-gp9w geri gelirdi). Yeniden 11.0.10'a alındı (`--before=<11.0.10 yayım anı>`).
- Bekleyenler: `mssql` 12.8.4, `undici` 8.14.1, `vite` 8.4.1, `prettier` 3.10.2, `@vitejs/plugin-react` 6.3.1, `concurrently` 10.1.0, `globals` 17.15.0, `@tanstack/react-virtual` 3.14.32 7 günü doldurunca. TypeScript 7 hâlâ bekliyor: `typescript-eslint` 8.74 `typescript <6.1.0` istiyor.

### Fixed (Denetim › Init Script / Deployment Scripts: etiketsiz kök seçimi ve arama kutusu, 2026-12-05)

- `npm run ui:tarama` (gerçek tarayıcı, 158 ölçüm): uygulama genelinde çökme, konsol hatası, ham JSON, taşma ve kontrast bulgusu yok; tek bulgu Denetim › Init Script ve Deployment Scripts sekmelerinde kök dizin seçimi ile "script ara / sunucu ara" kutusunun erişilebilir adı yoktu (ekran okuyucu adsız okur). `aria-label` eklendi ("Kök dizin", "Script ara" / "Sunucu ara"); yeniden tarama 0 bulgu.
- Test: `script-sapmasi.test.tsx` yardımcıları iki kontrolü artık erişilebilir adla bulur (etiket kaldırılırsa DS testleri düşer; iki mutant öldü).

### Security (minimatch 11.0.9 → 11.0.10, GHSA-3924-r96c-gp9w, 2026-12-05)

- **Bulgu:** minimatch 11.0.6–11.0.9, paylaşılan eşleştirici önbelleğinde `__proto__` anahtarı önbellek ağırlığını atlatıyor (düşük). Yalnız geliştirmede (eslint, typescript-eslint, eslint-plugin-sonarjs altından); çalışma zamanı paketine girmez, ama K6 0 zafiyet kapısı düşüyordu (`main`'in bir sonraki koşusu da düşerdi).
- **Güncelleme (7 gün istisnası, `docs/GUVENLIK-0-ZAFIYET.md`):** bulguyu kapatan en düşük sürüm 11.0.10 (`npm update minimatch --before=2026-11-30T19:40Z`, yayım 11-30 19:39 UTC; 7 gün 12-07'de dolar). Yayımcı 11.0.9 ile aynı (GitHub Actions güvenilir yayımcı, onaylayan aynı bakımcı); bağımlılıklar aynı (yeni alt paket yok); tarball farkı okundu: yalnız seçenek kopyası `Object.create(null)` ve seçeneksiz çağrının aynı önbellek anahtarından geçmesi; geri kalanı kapsam yorumları ve paketin kendi test aracının değişmesi (`devDependencies`, kurulmaz). Yalnız `gelistirme/package-lock.json`; kök (çalışma zamanı) kilidi değişmedi. `npm run guvenlik`: çalışma zamanında 0, geliştirmede düzeltmesi olan 0.

### Fixed (okunamadı ≠ yok: Playbook Kayıtları okunamayınca "tanımsız" denmez; SPA paket sürümü eksik veriyle seçilmez, 2026-12-05)

- **SPA Uygulamaları › paket kurulumu (`server/nginx-console/spa-paket-kurulum.cjs`, Onur 12-04 kodu):** OpenShift okumalarının iki kaynağından (elle canlı okuma, saatlik filo taraması) biri okunamazsa sessizce boş sayılıyordu; sürüm kalan kaynaktan seçilir, daha yeni canlı okuma görülmeden **eski sürüm kurulabilirdi**. Artık `okuma-okunamadi` engeli (kaynak ve sebep metinde); aday kurulamaz, POST 400, AWX çağrılmaz.
- **Playbook Kayıtları okuma hatası (14 modül, 27 yer):** `getByKey(...).catch(() => null)` deseni veritabanı okunamayınca kaydı "yok" sayıyordu: ekran "AWX job template'i tanımlı değil — Template ID girilmeli" diyor, yönetici kesinti sırasında doğru ayarı değiştirmeye yöneliyordu. Yeni `server/ansible/kayit-kesin.cjs` `kayitKesin`: okuma hatası **424** `kayit_okunamadi` (metin veritabanı ayrıntısı taşımaz; ayrıntı sunucu günlüğünde), `expose` ile genel hata ara katmanı üretimde de metni gösterir (`server/util/guvenlik-yardimci.cjs`; diğer hataların metni gizli kalır). Emsal: `reboot-check-awx` (2026-11-21). Kapsam: App Hub (OCP canlı okuma, JVM parametresi, filo poller), SPA paket kurulumu, Nginx Hub, Nginx CIS, OpsX, FileX, Telnet, LogX, Crypto Hub, Server Hub (`launchHazirla` hatayı artık taşır; tüm hatalar "tanımsız"a dönüyordu), EAR Envanter (poller, AWX içe alma), Retirement.
- **Retirement sonuç poller'ı (yan etkili):** kayıt okunamayınca AWX sunucu numarası 0 sanılıyor, silme / geri alma / web işinin durumu **yanlış AWX'ten** okunabiliyordu (birden çok AWX'te aynı numaralı başka iş olabilir → başarılı silme "başarısız" yazılabilirdi). Artık sonlandırıcı fırlatır, poller'ın kendi kuralıyla "okunamadı" sayılır, hedef yerinde kalır. Tazele ucu da 424 döner. Geri almanın vhost adımı fırlatmaz (geri alma başlamıştır): girdi `restore_manual` + "kayıt okunamadı" sebebiyle yazılır.
- **Durum ekranları:** EAR Envanter özeti kayıt okunamazsa düşmez, `template.okunamadi` taşır; ekran "Playbook kaydı okunamadı" der ("Template ID girilmeli" değil). LogX playbook hazırlığı satırı `kayitOkunamadi` (admin ekranında ayrı metin; sihirbazda modülün kuralıyla bilinmiyor = hazır).
- **Bekçi:** `server/__tests__/kayit-okunamadi-bekcisi.test.js` KO1, `server/` altında `getByKey(...)` reddinin `.catch` ile yutulmasını reddeder (tek / çok satır, iç içe parantez; yorum satırı hariç; tarayıcı kendi örnekleriyle sınanır).
- **K19 koku (aynı PR):** yeni kod +27 bulgu getirdi (çoğu Prettier'la çelişen sondaki virgül S3723); kendi bulgularından 11'i düzeltildi, ayrıca davranışsız mekanik düzeltme (yalnız `.cjs`, AST aracı, 50 yer): `X[X.length - N]` → `X.at(-N)` (S7755) ve nesne spread'inde `...(X || {})` → `...X` (S7744). Ölçüm 45696 → **45638**, tavan oraya indi; bütün puanlar A. Veri kataloğunda `main`'de zaten kaymış 8 satır başvurusu tablonun geçtiği satıra düzeltildi.
- Test: KO1-KO5, `spa-paket-kurulum.test.js` PK25-PK26, `autostart-hiz.test.js` AS14, `is-ciktisi-kapi.test.js` RC12, `ear-envanter-plan.test.js` EK5, `ear-envanter-tab.test.tsx` EU1b, `PlaybookReadinessPanel.test.tsx` PR1-PR2. Mutasyon: düzeltmeleri tek tek geri alan 11 mutantın 11'i öldü.

### Security (cross-spawn 7.1.0 → 7.1.1, GHSA-w3gc-668g-rf8f, 2026-12-05)

- **Bulgu:** cross-spawn 7.0.0–7.1.0, Windows'ta komut adı düz program adı / yolu değilse komut enjeksiyonu (yüksek). Çalışma zamanında `@modelcontextprotocol/sdk` altından geliyor; tavsiye 12-04 akşamı yayımlandı, `main`'in kapsam raporu işi K6'da kırmızı kaldı.
- **Güncelleme (7 gün istisnası, `docs/GUVENLIK-0-ZAFIYET.md`):** bulguyu kapatan en düşük sürüm 7.1.1 (`--before=2026-11-28T23:10Z`, yayım 11-28 23:09 UTC; 7 gün 12-05 23:09'da dolar). Yayımcı 7.1.0 ile aynı; tarball farkı okundu: yalnız Windows komut kaçışı sertleşmesi (komut tırnaklanır, `"` atılır, sondaki boşluk karakterleri, alt sürecin `PATHEXT`'i), yeni ağ / süreç / ortam erişimi ve yeni alt paket yok; eklenen `prepare: husky` kayıt defterinden kurulumda çalışmaz (kurulum `--ignore-scripts`). `gelistirme/package-lock.json` + türetilen kök kilit; `npm run guvenlik` çalışma zamanında 0, OSV 7.1.1 temiz.

### Fixed (proje sahibinin 11-28 sonrası commit'leri incelemesi: okunamadı ≠ yok, 2026-12-04)

- **Denetim › Web-App ve Retirement keşfi (`server/retirement/discover.cjs`):** Server Hub IP tablosu okunamazsa IP sahipleri sessizce boş kalıyordu; IP ile yazılmış AJP / proxy hedefleri sunucuya bağlanamaz, web adımı eksik görünürdü. Artık vhost / JVM gibi hata listesine yazılır (`hubHata`: `ip: …`).
- **App Hub › OCP detayı (`server/app-hub/index.cjs`, `OcpGorunum.tsx`):** saatlik filo kaydı ya da son koşu okunamazsa ekran "Saatlik tarama henüz koşmadı" diyordu. Artık `filo.okunamadi` taşınır, ekran "Saatlik tarama kaydı okunamadı (…); gösterilen veri yalnız elle canlı okumadan" yazar.
- İnceleme kapsamı (55 commit, 33 bin eklenen satır): yeni HTTP uçlarının yetkisi, SQL parametreleri ve TOP tavanları, istek parametresi doğrulaması (sayfa / boyut / süzgeç), istekten kurulan regex'ler (kaçışlı), yeni SPA ekranlarının hata yolları (`ok` denetimi, `LoadError`, kesilme notu), Kopya Durumu durdur + auto-start kapat motoru (durdurma kanıtı, kilit, prod onayı), `spa_package_install` upgrade / geri alma (Linux'ta SPI1-SPI89), `app_hub_fleet.sh` ConfigMap okuması. Bu sınıflarda başka bulgu yok.
- Test: `web-app-hub.test.js` WH3b, `app-hub-hiz.test.js` HZ5b, `ocp-pod.test.tsx` (filo okunamadı).

### Fixed (Server Hub › EAR Temizliği: sonucu belirsiz silmede hedef rezerve, uzlaştırma, 2026-12-04)

- **Rezervasyon (Codex #375):** sonucu belirsiz (`BELIRSIZ`) silme artık EAR'ı rezerve tutar: aynı EAR için yeni ön kontrol açılmaz (atomik `INSERT … WHERE NOT EXISTS` + `UPDLOCK, HOLDLOCK`), sıradaki eski kardeş plan başlamaz; DB'de filtreli tekil `UX_shet_rezervasyon` (`BELIRSIZ` dahil). Eskiden belirsiz silmeden sonra aynı EAR'a tekli ön kontrol ve ikinci bir silme açılabiliyordu (AWX işi o sırada gerçekte sürüyor olabilirdi).
- **Uzlaştırma (eksikti):** rezervasyonun çıkışı yoktu; ekran "kayıt uzlaştırılmalı" diyordu ama hiçbir yol yoktu, EAR kalıcı olarak kilitlenirdi. `POST /api/server-hub/ear-temizlik/:id/uzlastir` (yalnız Admin, açık onay): yönetici sunucuya bakıp "Silindi" (→ `SILINDI`, tek sunucu Uygulama Envanteri taraması) ya da "Silinmedi" (→ `IPTAL`, yeni ön kontrol açılır) yazar; EAR adı birebir; silme işinin numarası varsa AWX işi bitmiş olmalı (sürüyor / okunamıyorsa 409); önceki belirsizlik notu kayıtta kalır; denetim kaydı `ear_temizlik_uzlastir`. Ekran: `BELIRSIZ` satırında "Uzlaştır" penceresi. Geçmişten kalan bir `BELIRSIZ`, ondan sonra açılmış bitmiş bir kaydın arkasında gizlenmez.
- **Uzlaştır penceresi erişilebilirliği (Codex #394):** seçenekler `htmlFor` ile etiketli, açıklamaları `aria-describedby` (Sonar S6853, güvenilirlik C idi).
- **K19 koku (aynı PR):** yeni kodun eklediği bulgular (46064 > tavan 46024) davranışsız mekanik bir düzeltmeyle karşılandı: `else`'li olumsuz koşul (S7735, 393 yer: `if (!a) {X} else {Y}` → `if (a) {Y} else {X}`, `a !== b ? x : y` → `a === b ? y : x`); yorum taşıyan ya da `else if` zincirli 17 yer atlandı. #392 bu düzeltme olmadan birleşti; düzeltme #393 ile girdi, tavan ölçülen değere indi.
- Test: `ear-temizlik.test.js` ET11b-ET11d (Codex), ET27a-ET27d (kapılar, Silinmedi → yeni plan, Silindi → tarama, numarasız kayıt, HTTP onayı; dört mutant öldü); `ear-temizlik-tab.test.tsx` ETT13, ETT13b, ETT13c.

### Fixed (Kalite kapıları: 2026-12-04 doğrudan commit'leri, K20 ve K19 yeniden yeşil)

- **K20:** bugünkü PR'sız commit'ler `main` CI'ını shellcheck'te kırmızı bıraktı (SC2209, `spa_package_host.sh` `STEP=write` komut adı); testler ve Sonar hiç koşmadı. `STEP='write'` (davranış aynı). Yeni betik bekçileri SPI81-SPI89 Linux'ta (bash 5 + Jinja2) yeşil (78 test, 77 geçti, 1 gerekçeli atlama).
- **K19 güvenilirlik A'ya döndü:** bugünkü iki bulgu: `SpaOrtamMatrisi.tsx` onay kutusu etiketinde belirsiz JSX boşluğu (S6772, metin `<span>` içinde), `SpaOzetBarlar.tsx` servis rengi karması `codePointAt` (S7758).
- **K19 koku tavanı 46541 → 46024:** bugünkü kod tavanı aşıyordu (46747). Davranışsız mekanik düzeltmeler: React bileşen props'u `Readonly<…>` (S6759, 635), yerleşik modüllerde `node:` öneki (S7772, 73), yalnız `\\` kaçışlı dizgiler `String.raw` (S7780; kaynak metni bekçisi olan üç yer eski hâliyle).

### Added (Nginx Hub › SPA Uygulamaları: Eşitle düğmesi, OpenShift sürümüne eşitleme, 2026-12-04)

- **Kullanıcı kararı Q1 (I29, I58):** OpenShift'teki doğru sürümü filonun bütün sunucularına kuran / eşitleyen düğme. Paket kurulumu akışı (plan → "PROD" yazarak onay → uygula, 2 saatlik plan bağı, eşzamanlı iş ve 24 saatlik yakın kurulum kapıları, yalnız Admin) ikinci aday türüyle genişledi.
- **Aday türleri (`server/nginx-console/spa-paket-kurulum.cjs`):** `kur` (Nginx'te hiç olmayan intranet SPA; davranış birebir aynı) ve `esitle` (kurulu ama filoda sunucular arası sürüm farkı, filoda uygulaması olmayan sunucu ya da Özet'in OpenShift hükmü farklı). Kaynak Özet satırı (`spa-envanter-birlestir.cjs` `paketEsitleSatirlari`: sunucu başına kurulu sürüm, yok, ölçülemedi, sürümü okunamadı, yarım kurulum). Doğru sürüm kur ile aynı kuraldan (OpenShift PROD okuması; 3 saatten eski `bayat` ve PROD cluster'ları arası farklı etiket engel, nedeni yazılır; bu durumda hedef de hesaplanmaz). Okuması olmayan PROD cluster kurda bilgi, eşitlemede ENGEL (eşitleme çalışan sürümün üzerine yazar; Özet de aynı durumda "eşit" demez). Filo başına hedef = sürümü OpenShift'ten farklı ölçülen sunucular ve (yalnız intranet filosunda) uygulaması olmayan sunucular; eşit, ölçülemeyen, sürümü okunamayan ve yarım kurulu sunucu hedef olmaz (ayrı uyarı: `nginx-surumu-olculemedi`, `yarim-kurulum`). Internet filosunda (Glomo, Glomo dışı) uygulamanın kendi iki conf'u (`conf.d/<app>-<ns>.conf`, `application-confs/<app>-<ns>.conf`) dökümde yoksa sunucu `servis-vhostu` (servis vhost'undan sunuluyor; betik "yarım kurulum" derdi) ve uygulaması olmayan internet sunucusu (ilk kurulum yolu intranet şablonlu ayrı vhost yazardı, servis location'ını Nginx Ops yazar) hedef olmaz, uyarıyla yazılır (`servis-vhostu`, `internet-ilk-kurulum`). Eşitleme gerekip gerekmediği ölçülemeyenler ayrı listede (`esitleOlculemeyen`: OpenShift sürümü ölçülemedi ya da filo başına Nginx sürümü okunamayan sunucular, filo ve sunucu adlarıyla; uygulamanın başka filosu ölçülmüş ya da filo eşit görünse de düşmez; "eşit" denmez). Seçim `{namespace, application, tur: 'esitle', filolar}`; hedef seçilen filoların birleşimi (en çok 8 sunucu). Kalem `op: 'upgrade'` taşır; uygulama planın işlemiyle aynı olmalı (409). Sunucu satırı `GERI_ALINDI` tabloya aynen yazılır.
- **Playbook (`spa_package_install`):** kalem alanı `op` (`install` varsayılan | `upgrade`; yeni girdi kapısı "Item operation format": upgrade yalnız `spi_op: install` iken ve `env`'siz). Host betiği `SPI_ITEM_OP=upgrade`: uygulama hiç kurulu değilse ilk kurulum yolu; kuruluysa güncelleme: plan hiçbir şey yazmaz (kurulu sürüm `.version`, aynıysa `SKIP`; yedek adları boş, yazılabilirlik, paket dizinde varsa `unzip -t`, yoksa HEAD; `/config`); apply paket + uygulama kilidi (env kipiyle aynı `nginx_deploy_lock.sh` dizini; alınamazsa indirilen paket silinir, `FAIL check`) + yedekler (`.application.json.bak-<job>`, `<conf>_<job>`) + application.json + yeniden denetim, kilit bırakılır (unzip / rollback kendileri alır) → `nginx_pre_deployment` → `nginx_unzip` (canlı dizini `<app>_<job>`'a taşır) → `nginx_configuration` → `nginx_syntax_check` → `nginx_reload` → doğrulama (`.version`, `/` ve `/config` 200, reload yarışı) → `nginx_cleanup_backup`. Adım düşerse `nginx_rollback.sh` ile ÖNCEKİ sürüme dönülür (uygulama silinmez); sunucu conf'u ve application.json bu koşunun yedeklerinden; reload başladıysa syntax_check + reload; hepsi başarırsa `GERI_ALINDI`, değilse `FAIL ... geri alma BASARISIZ ... elle inceleyin`. Dış süre sınırı 9 adım payına, KILL payı geri almanın 3 adımına göre büyüdü.
- **Ekran:** Nginx filoları › Intranet ve Internet satırının Eşitlik hücresinde ve Uygulamalar satır açılımında "Eşitle" düğmesi (yalnız Admin'e; sürümü farklı satırda; diğerine hiçbir şey çizilmez). Tıklanınca paket akışı uygulama ve filo ön-seçili pencerede açılır. `SpaPaketKurulum`: "Kur" ve "Eşitle" bölümleri; eşitlemede Nginx sürüm(ler)i → OpenShift sürümü, filo kutuları, sunucu başına geçiş ("1.0.0 → 1.2.0", "yok → 1.2.0", "aynı", internet filosunda "yok (eşitleme kurmaz)", "servis vhost'unda, eşitlenmez"), seçilen hedef sayısı; filo adı Özet'le aynı kaynaktan ("Glomo dışı"); internet filosu seçilince izinli sunucu listesi ve servis vhost'u notu; ölçülemeyen filo ve sunucular ayrı satırda; onayda eşitleme işareti ve geri dönüş notu.
- **Sahada yapılacak:** AWX şablonundaki `spi_allowed_hosts` internet filoları (Glomo, Glomo dışı) için güncellenmeli (güncellenmezse plan girdi kapısında durur); playbook ve `files/spa_package_host.sh` AWX projesine birlikte senkronlanmalı. Internet sunucularında pipeline'ın uygulamanın kendi conf'larını yazıp yazmadığı ilk `plan` koşusunda görülür. Sahada doğrulanmadı.
- Test: `spa-package-install.test.js` SPI79-SPI89 (op kapısı, gerçek Python + Jinja op kapısı, upgrade plan / apply / geri alma / adım öncesi düşme / yarım kurulum / ilk kurulum yolu / girdi / uygulama kilidi), SPI8 süre formülü; `spa-paket-kurulum.test.js` PK20-PK24; `spa-envanter-birlestir.test.js` EB49-EB50; `spa-paket-kurulum.test.tsx` PK9-PK12; `spa-intranet-envanter.test.tsx` IN13. Mutasyonla doğrulandı (conf geri koyma, envli upgrade kapısı, eksik sunucu hedefi, plan işlemi bağı, upgrade kilidi al / bırak / kilit hatasında geri alma, filo başına ölçülemedi, internet kendi conf denetimi, internet 'yok' hedefi, okunmayan cluster engeli).

### Changed (Nginx Hub › SPA Uygulamaları › Nginx filoları: servis sekmeleri, sınıf ve passthrough, eski filoda eksik location, filo eşitliği, 2026-12-04)

- **Internet servis sekmeleri (P5, Q2, I14, I57):** filo seçici (Glomo / Non-Glomo) kalktı; iki internet filosunun servisleri tek sekme sırasında, her servis ayrı sekme (veriden: GLOMO önce, öteki servisler ada göre, "Servis adı çözülemedi" sonda). Sekme başlığında tekil location sayısı ("WEBFORMS · 12 location"). Glomo filosundaki uygulama vhost'u (kendi vhost'u) ve servise bağlanamayan kurulum GLOMO sekmesinde (kurum ayarı: Glomo filosu yalnız Glomo'yu taşır; RP servisinin grup yedeğiyle aynı kural); Glomo dışındaki kendi vhost'u ve servise bağlanamayan kurulum "Servis adı çözülemedi" sekmesinde; satırda kaynağıyla. Uygulamalar'ın Nginx hücresi aynı adı kaynağıyla yazar ("GLOMO · kendi vhost'u"; aynı uygulamanın servis vhost'u ve kendi vhost'u iki ayırt edilebilir girdi), Servis süzgeci aynı kuralla ("Non-Glomo · Kendi vhost'u" kalktı). Filo adı ekranda "Glomo dışı" (ortam matrisi sunucu tablosu, veri tazeliği uyarıları; "Non-Glomo" kalktı). `nginx-migration.cjs` Glomo dışı grup etiketi "Openbanking / Saklama / Webforms vb." → "Glomo dışı".
- **RP servisi conf_name'den (I57, `spa-rp.cjs`):** yeni PROD dizin tanımının servisi application-confs dosya adının tek parçalı servis önekinden çözülür (`<servis>-<app>-<ns>[-N].conf`; analyzer `conf_cores` sözleşmesi); önek yalnız config taramasında (Nginx_Config_Audit.service) görülmüş bir servis adıysa kabul edilir (dizin satırı olmayan `kart-ui` uygulamasının `KART`ı servis sanılmaz); önek başka bir dizin satırının kendi adıysa (SR45 çarpışması), çok parçalıysa ya da filo adıysa çözülmez. Kaynak `servisKaynak: 'conf'` (RP ayrıntısında "application-confs dosya adının servis önekinden"). Oneksiz ad servis uydurmaz: tanım `servis: ''` kalır, uygulamada `rpServisAdsiz` sayılır, Özet satırında `rpServis.adsiz`; Özet'in "servis adı çözülemedi" sayacı (`servisAdiYok`) başka tanımı servisli olsa da bu uygulamayı sayar ("N uygulamada servis adı çözülemedi"). RP ayrıntısında servissiz tanım "servis adı çözülemedi" yazar (— değil).
- **Internet satırı (I59, I51):** Location | Uygulama (ağ sınıfıyla: intranet kırmızı, networkDomain beyanı yok / route'tan / ölçülemedi ayrı; networkDomain ↔ route çelişkisi ipucunda) | Sürüm | Eşitlik | OpenShift sürümü | Nginx'te istek (7 gün) | OpenShift passthrough isteği | CORS | NO_CACHE. Passthrough: özet satırının `route.passthrough` ve route düzeyi isteğinden (`trafik.route.passthroughVar`); "istek alıyor (n/N)" kırmızı, "istek almıyor" yalnız ilgili route'ların hepsi ölçülüp 7 günde istek yoksa, kısa pencere "kısmi", ölçülemeyen ilgili route varken "ölçülemedi", passthrough route'u yoksa "passthrough yok", PROD dışı "kapsam dışı". Sayfa başlığında intranet sınıflı uygulama sayısı.
- **Filo eşitliği (I58):** servis sekmesinin başlığında "Tüm filoda birebir aynı" / "N/M location farklı" / "N location ölçülemedi" (satırdaki Eşitlik ile aynı hesap; ölçülemeyen varken "birebir aynı" yazmaz). Birim sekme başlığıyla aynı: tekil location (aynı location'daki birden çok uygulama bir kez, biri farklıysa location farklı); location'ı olmayan tanım (kendi vhost'u, servise bağlanamayan) ayrı birim ("location'sız tanım"). Intranet filosunun başlığında aynısı uygulama birimiyle (gizlenen sınıfı farklı uygulamalar da sayılır).
- **Eski filoda olup yeni sunucularda eksik location'lar (I38):** her servis sekmesinin altında liste (Location | Eski filodaki hedef | Eksik olduğu yeni sunucular, "hepsinde"). Kaynak aynı Nginx Hub dökümü: `servisHaritasi.locationlar` servis vhost'unun giriş location'larını SPA kuralına bakılmadan (proxy_pass, return dahil) hedefleriyle çıkarır; `eskiFiloKarsilastir` eski filoyu (kurum ayarı `nginx.gocGruplari.<grup>.eski`; Glomo dışı = other EKSİ glomo) yeni filoyla servis başına kıyaslar (`^~` / `=` önekleri aynı yol). Eski ya da yeni filonun hiçbir sunucusu ölçülemezse "ölçülemedi" ("eksik yok" denmez), bazısı ölçülemezse liste "kısmi" ve ölçülemeyen sunucular yazılır, eski liste kurum ayarında yoksa "karşılaştırılamadı". Yalnız eski filoda olan servis de sekme olur. Karşılaştırma yalnız servis vhost'larının location'larıdır: eksik location'ın uygulaması yeni sunucuda başka yerde tanımlıysa (kendi vhost'u ya da başka servis / location; `yeniYer`) satır "Uygulama yeni sunucularda: kendi vhost'unda" der ve başlık sayar (location yine eksik, uygulama kurulu değil sanılmaz). İki filonun eski listesindeki aynı location tek satır. Satırı olmayan sekme "location'ı yok" demez: servis vhost'u varsa "SPA uygulama tanımı yok", yalnız eski filodaysa "vhost'u yok", ölçülemeyen yeni sunucu varken "yok" denmez. Servis envanteri ucu eski sunucuların dökümünü de okur (`eskiKarsilastirma`, yalnız internet filoları; Özet ucunda null).
- **Intranet (P6, I8, I9):** sütunlar tamam (Uygulama, Sürüm, Eşitlik, OpenShift sürümü, OpenShift'te istek, CORS, NO_CACHE, Geçiş); başlıklar açık ("OpenShift sürümü", "Geçiş (set · tarih · DC)"). Glomo / Saklama vb. servisler yalnız Internet sekmesinde.
- Test: `servis-envanter.test.js` SE23 (location listesi), SE24 (eski filo karşılaştırması: eksik, kısmi, ölçülemedi, tanımsız, yalnız internet filosu), SE11 (uçtan uca `eskiKarsilastirma`); `servis-envanter.test.js` SE25 (`yeniYer`: kendi vhost'u, başka location, hiç yok); `spa-rp.test.js` SR-RS5 (conf_name öneki, bilinmeyen önek, çarpışma, adsız sayım, Glomo grup yedeği); `spa-envanter-birlestir.test.js` EB47 (`rpServis.adsiz`, `servisAdiYok`); `spa-internet-envanter.test.tsx` IE1 (sekmeler, location sayısı, Non-Glomo yok), IE6, IE9 (I58), IE10 (I51), IE11 (I38), IE12 (tekil location birimi, Glomo bağlanamayan, I38 birleşik satır ve yeni yer, satırsız sekme metni); `spa-intranet-envanter.test.tsx` IN10, IN12 (I58); `spa-uygulama-saf.test.ts` servis etiketi ve süzgeç adları; `spa-veri-tazeligi.test.tsx` filo adı.

### Fixed (Denetim › Init Scripts: appdomain.service sürümleri görünür, 2026-12-04)

- Kullanıcı: "appdomain.service gözükmüyor, sadece aynı/farklı/yok-okunamadı olarak gözüküyor". Sunucu geneli bölüm yalnız sayıları ve sunucu tablosunu çiziyordu; sunucunun zaten gönderdiği sürüm kırılımı (`variants`) ekrana çıkmıyordu. Kök tablosundaki sürüm kartları ortak bileşene (`src/components/denetim/InitSurumKartlari.tsx`) alındı; bölümde sayıların altında "Sürümler (parmak izi)" varsayılan açık (referans / farklı sürüm, hash, sunucu sayısı, sunucular; …EVM / …PRV seçimiyle değişir). Sürüm listesi boşsa nedeni doğru söylenir (eski yanıt: "göndermedi"; dosyası okunan sunucu yoksa öyle) ve "dosya yok" / "okunamıyor" kartları yine çizilir. Test: `InitSunucuGeneli.test.tsx` (dört yeni), yeni `InitSurumKartlari.test.tsx`.

### Added (Nginx Hub › SPA Uygulamaları › Özet: oranlar, tıklanır liste, barlar, cluster route kartları, ortam matrisi, 2026-12-04)

- **Ortam tablosu (P2, I12, I20):** "Internet Nginx'te" / "Intranet Nginx'te" hücresinde oran ve renk (ölçülen SPA üzerinden: Nginx'te / (Nginx'te + Nginx'te değil); ≥ %90 yeşil, ≥ %60 sarı, altı kırmızı; ölçülen yoksa taralı gri, "%0" yazmaz). Ortam adının altında SPA payı (SPA / SPA keşfinin o ortamda gördüğü uygulama). "N Nginx'te değil", "N ölçülemedi", "N kapsam dışı" tıklanınca o ortam + sınıfın uygulamaları ayrı ayrı listelenir (non-PROD dahil; `SpaUygulamaListesi.tsx`): uygulama, namespace, ekip (`EkipKaynak`, namespace sahibi işaretli, okunamadı ≠ bilinmiyor), durum; arama, ekip kısayolları, CSV, "Ekipleri kopyala" (e-posta yanıtta yok; grup adları kopyalanır). Liste satırları özet yanıtının kendi satırlarından, sayımla aynı kural.
- **Barlar (I6, I22):** satır = ortam; sütunlar OpenShift SPA (SPA payı; internet / intranet / route'suz / sınıfı ölçülemedi), Internet (Nginx'te barı + "X/N internet SPA reverse proxy servisinde" ve servis kırılımı GLOMO / WEBFORMS …; servise tıklayınca liste; karar yoksa ölçülemedi, "tanımsız" değil), Intranet Nginx'e kurulu (tam / yarım / hiç / ölçülemedi / sunucu yok), Route'lar (ortamın cluster'larında o ortam ekli namespace'lerin route'ları; oran ölçülen route üzerinden, ölçülemeyen ayrı yazılır). Route'suz sayısı da tıklanır. RP listelerinde "Durum" sütunu RP kararını yazar (Nginx kurulumunu değil). Liste yalnız SPA satırlarından (özet yanıtı SPA olmayan satırları da taşır; sayım ile aynı küme). Eski barlardaki bugün karşılığı olmayan metrikler ("çalışıyor", SPA route → IP) uydurulmadı, çıkarıldı.
- **Sunucu, dağılım:** `spa-envanter-ozet.cjs` `ortamDagilimi` ortam başına `uygulama`, `spaOlculemedi`, `routesuz`, `internetRp` (tanımlı / tanımsız / kapsam dışı / ölçülemedi + servisler, `servisAdiYok`, `cokServis`) ve sınıf sayacına `kismi` (yarım kurulum; yeni `kurulumKismiMi`: PROD deploy kısmi, PROD dışı taranan bir sunucuda yok; ölçülemeyen sunucu eksik sayılmaz) ekler. Özet satırına `rpServis` (kendi ortamının RP kararı ve servisleri, `spa-rp.cjs`'ten).
- **Cluster route kartları (I35, I36):** yeni salt okunur okuyucu `server/nginx-console/spa-route-ozeti.cjs` ve uç `GET /api/nginx-console/spa-discovery/route-ozeti` (`dbo.BMW_Openshift_Route_Inventory` + `dbo.BMW_Spa_Discovery`, cluster başına son tarama; yalnız ARK; 60 sn bellek). Kart: N route, kaçı SPA, % (ölçülen route üzerinden; platform namespace'leri hariç, ayrı yazılır). Ortam cluster'dan değil namespace ekinden: kurum ayarında DEV ve TEST aynı cluster'ları paylaştığı için kart cluster'ı taşıyan tüm ortamları (`ortamlar`) ve ortam başına sayıları (`ortamSayilari`) taşır; ilk eşleşen ortama bağlamak TEST satırını "cluster yok" bırakıp DEV'e TEST route'larını yazıyordu; keşfin görmediği route "ölçülemedi" (SPA değil değil), keşfin hiç taramadığı cluster'da SPA sayısı yazılmaz; okunamazsa "okunamadı". Karta tıklayınca `?cluster=` SPA olmayan ve ölçülemeyen route'lar ayrı sekmede (arama, CSV, tavan kesilirse söyler). Katalog: iki tablonun okuyanlarına eklendi.
- **Ortam matrisi (I5, I25):** yeni uç `GET /api/nginx-console/spa-discovery/envanter/matris` (`spa-matris.cjs`; özet hesabından, ek DB okuması yok). Satır = namespace tabanı + uygulama, sütun DEV / TEST / QA / EDU / PROD; hücre durum etiketi + sunucu başına H / A / C (büyük var, küçük yok; kutu H ve A varsa yeşil; ölçülemeyen harf gri, "yok" değil). PROD dışı: kurum ayarındaki ortam sunucularının dizin taraması (sınıfın tarafı + öbür tarafta izi olan sunucu). PROD: filo sunucuları; A Nginx Hub dökümünden, dizin var ama dosya 0 ise küçük "a" (I25); C dökümdeki uygulama conf'u; H PROD'da ölçülmüyor (dizin taraması okuması yalnız non-PROD sunucuları kapsar): PROD kutusu A'ya göre renklenir (A var -> yeşil), sağlam PROD sunucusu ölçülemeyenle aynı gri görünmez. Süzgeç ve sayfa sunucuda (ortam, ağ sınıfı, arama, servis, yalnız sorunlu; 100'lük sayfa, `?tum=1` CSV), servis sekmeleri yalnız internet için (sekme başlığında uygulama sayısı, altında ortam kırılımı), "Hücre gösterimi — H A C ne demek?" göstergesi (`HacHucresi.tsx`), hücreye tıklayınca `/envanter/ozet/uygulama` ayrıntısı (PROD sunucu başına kurulum / sürüm / OpenShift / conf; PROD dışı tarama ve RP tanımı; sunucu kodları Türkçe metne çevrilir). Yenile `fresh=1`'i yalnız kendi isteğinde gönderir (sonraki süzgeç / sayfa / arama 60 sn belleği kullanır); CSV satır sınırında kesildiyse ve dizin taraması kesildiyse uyarı yazılır, CSV isteğinin hatası yakalanır. Kullanılmayan `ozet?sunucular=1` uzun biçimi kalktı (yerini matris aldı; `sunucuSatirlari` matrisin PROD hücrelerini besler).
- **Düzen:** Özet yukarıdan aşağı kartlar + ortam tablosu, barlar, cluster route kartları, ortam matrisi.
- Test: `spa-envanter-birlestir.test.js` EB47 (yeni dağılım alanları, yarım kurulum, RP sayacı), EB48 (matris: satır birleşimi, H / A / C, ölçülemedi ≠ yok, sorunlu, süzgeç, sayfa, uç), EB8 / EB9 (matris ucu, `?sunucular=1` kalktı); yeni `spa-route-ozeti.test.js` RO1-RO4 (RO1b paylaşılan cluster); `admin-kapisi.test.js` AK10; yeni `spa-ozet-matris.test.tsx` OM1-OM6 (OM5c ayrıntı metni, OM5d Yenile belleği, OM5e CSV kesildi); `spa-ozet-genel.test.tsx` OG2 / OG5 oran ve liste türünü kilitler. Sekiz mutasyonla doğrulandı (boş dizin a, sorunlu kuralı, RP ölçülemedi, yarım kurulum paydası, taranmayan cluster, ton eşiği, oran paydası, liste sınıfı).

### Fixed (K19: bütün puanlar A, 2026-12-04)

- CI ölçümü (#389, yerelde birebir doğrulandı): 46 541 koku (59 470'ten), 0 bug, 0 zafiyet, 0 hotspot. Güvenlik A, bakım A (borç %3,0). Güvenilirlik B'yi tutan tek bulgu: `nginx-loadtest/sonuc.cjs` indeks döngüsü (S7731) → `entries()`.
- K19 kapısı bütün puanlarda **A**'ya kilitlendi (`software_quality_reliability_rating GT 1`). Koku tavanı 46 541; yalnız düşer (KK16).
- K15 tek zafiyet: `fixtures/sahte-sir.cjs` 1024 bit RSA (kurum fixtures'ı kaynak sayar) → 2048 bit.

### Security (CI SonarQube'u parolasız: depo sırrı ve fabrika parolası yok, 2026-12-04)

- Kullanıcı kararı: "asla parola yazma, dummy bile". G3'ün `SONAR_ILK_PAROLA` depo sırrı yolu kaldırıldı; CI'da sonar işi o sır olmadan düşüyordu.
- `sonar-kapi.cjs`, taze konteynerde rastgele bir yönetici gizlisi üretir. SonarQube'un kendi PBKDF2 kaydını (100000 tur, HmacSHA512; tuz çözülmüş bayt) konteynerin gömülü H2 veritabanına `docker exec` ile yazar. Gizli yalnız bellekte durur. CI `SONAR_KONTEYNER: ${{ job.services.sonarqube.id }}` verir.
- Yerelde aynı 26.11 imajıyla uçtan uca doğrulandı (`/api/authentication/validate` → geçerli). Testler: ST1–ST4. ST4, CI sonar işinde `secrets.` ve fabrika parolası yolu bulunmadığını da iddia eder.

### Changed (toplu biçim: K19'un iki büyük koku kuralı, 2026-12-04)

- **Sondaki virgül (Sonar S1537, ~14 bin koku):** `.prettierrc` `trailingComma: none`.
- **Süslü parantez (S121, ~12 bin koku):** ESLint `curly: ['error', 'all']`, `eslint-config-prettier`'den sonra (Prettier ile çatışmaz).
- **Kapsam:** `eslint --fix` ve `prettier --write` ile 1670 kod dosyası. Davranış aynı; Markdown, CSS, HTML ve JSON (biçim kapısı dışı) dokunulmadan kaldı.
- **Kaynak metnine bakan bekçiler:** `server/__tests__/fixtures/kod-deseni.cjs` `esnek` iki biçim farkını daha tolere eder.
  - Tek deyimli gövdenin isteğe bağlı süslü parantezi: `)` ve `else` sonrası `{`, `;` sonrası `}`.
  - Desenin sonundaki virgül.
  - Yeni testler: KD1–KD4 (mutant kırmızı). `regex-esdeger` çapası da aynı kuralla güncellendi.
  - Biçime bağlı ~60 iddia `esnek` / `iceriyor` / `konum`'a geçti; blok kesen testler dengeli ayraç ya da gerçek kapanış kullanır.
- **Mutasyon kataloğu:** 11 spec biçimden sonra eşleşmiyordu; mutant sessizce üretilmiyordu (bekçi yakaladı). `find` koşul başlığına (`if (…) {`) bağlandı; 35/35 mutant üretilir ve öldürülür.
- **Veri kataloğu:** `server/katalog/tablolar.json` içindeki 434 `dosya:satır` başvurusu yeni satırlara taşındı.
- **O1'in testlerdeki izi:** görünürlük motorunu eksik taklit eden testler sessiz açık kalmaya dayanıyordu. Taklitler tamamlandı; motor düşünce 503 ve AI Analist araç reddi artık iddia ediliyor.

### Fixed (K19 güvenilirlik, ön yüz: 227 bulgu, 2026-12-02, PR-R2)

- **`replaceAll` (S7781, 28):** sabit desenli `.replace(/x/g, …)`, `split().join()` ve genel bayraklı düzenli ifadeyle `replace` yerine `replaceAll`.
- **`codePointAt` / `fromCodePoint` (S7758, 11):** yük testi HAR ayrıştırıcısı ve CSV yazıcıları; karşılaştırmalar `≤ 0x7f` aralığında, sonuç aynı.
- **Gereksiz `async` (S7503, 10):** `await` içermeyen `useAsyncEffect` geri çağrıları düz işlev (kanca zaten `await run()` ile bekler, erteleme korunur); test yardımcısı `act`'e çözülmüş promise verir.
- **`new Array` (S7723, 2).**
- **JSX satır içi öğe yanındaki metin (S6772, 141):** `<input>`, `<code>`, `<b>` vb. yanında yeni satıra düşen metin açık `<span>` ile sarıldı. JSX orada boşluk koymaz, kural bu belirsizliği işaretler; görünüm aynı (`space-x` / `space-y` / `divide` kapsayıcısı ve `span`'a özel CSS seçicisi yok, denetlendi). İki seçenek etiketinde metnin ardından blok bir alt satır geldiği için sarmak yerine açık `{' '}` kullanıldı: üçüncü derinliğe inen etiket metnini K19 doğrulama ölçümü yakaladı (S6853, etiket metni arama derinliği 2).
- **Erişilebilirlik (S6847 / S1082 / S1077, 35):**
  - **Pencere arka planı:** 14 pencere yeni ortak `ArkaPlan` bileşenine (`useBackdropDismiss` sarmalayıcısı) geçti. Panelin `onClick={(e) => e.stopPropagation()}` dinleyicisi kalktı; etkileşimsiz `role="dialog"` öğesi dinleyici taşımıyor. Yan kazanç: panelde başlayıp arka planda biten metin seçimi artık pencereyi kapatmıyor (2026-09-11 sürükleme tuzağı bu 14 pencerede de kapandı).
  - **Esc / kabarcık yakalayıcılar:** iş çıktısı katmanı, EarTablo süzgeç ve görünüm pencereleri, ayar formu, OCO paneli ve yük testi etiket düzenleyicisi. Dinleyici `role="presentation"` sarmalayıcıya taşındı (jsx-a11y'nin kabarcık yakalayıcı için önerdiği yol); sarmalayıcı yerleşimi değiştirmez (blok ya da `contents`).
  - **SVG adları:** çalışan iş simgesi `role="img"` + "İş çalışıyor"; halka grafik adı her zaman dolu (metin etiket yoksa dilim özeti); boyutlandırma tutamacı süs (`aria-hidden`).
  - **`ArkaPlan` testleri (AP1–AP5):** kapatma, sürükleme, yayılma sınırı, `kapatabilir=false`, tuş kabarcığı. Mutasyon: `stopPropagation`'sız 1/5, kancasız 3/5 kırmızı.

### Added (K20: kabuk betikleri shellcheck kapısı, 2026-12-02)

- `scripts/kabuk-denetim.cjs`: git izli bütün `.sh` (29 betik; AWX'e giden ScaleX, SPA paketi, yük testi, EAR ve dağıtım betikleri) `shellcheck -S warning` ile taranır; bulgu sayısı `kalite/esikler.json` `kabuk.uyariTavani`'nı geçemez. `npm run kapi` ve CI (`verify`). Sonar kabuk dilini taramadığı için bu betikler hiçbir statik denetimden geçmiyordu.
- İlk tarama 20 uyarı; 18'i düzeltildi, davranış aynı: kullanılmayan yerel değişkenler, `cd` hatasının yutulması (`|| exit 1`), birleşik `local x=$(…)` dönüş kodunu maskeliyordu, komut adına benzeyen tırnaksız atamalar (`STEP=write`, `PHASE=done`), virgüllü ALPN listesi tırnaklandı, `M=($(…))` satır satır okuma, `bash -s` / `executable: /bin/bash` ile koşan iki betiğe `# shellcheck shell=bash` lehçe bildirimi.
- Kalan 2 (tavan 2): ScaleX runner'ın kullanılmayan iki yerel değişkeni. Runner'a dokunmak paket sürümünü (VERSION / manifest, S9) artırır ve AWX kopyası güncellenene kadar üretimde sürüm uyuşmazlığı uyarısı üretir; runner'ın bir sonraki gerçek değişikliğinde temizlenir.
- Bekçiler: KK17 (tavan yalnız düşer, düzey `warning`, kural dışlanamaz), KK7 `shellcheck-disable` sayımı (tavan 3). Mutasyon: 4 / 4 kırmızı.
- **AWX kopyası:** `nginx_loadtest/files` (4 betik, ayna sha listesi güncellendi), `spa_package_install/files/spa_package_host.sh`, `ear_envanter/files/deployment_oku.sh`, `scalex/scalex_app/files/scalex_batch.sh`. Değişiklikler davranışsız; kopya gecikirse işler aynen koşar.

### Security (görünürlük motoru yüklenemezse sayfa uçları kapalı, O1, 2026-12-04)

- **Bulgu:** 22 yönlendirici sayfa görünürlük kapısını `try { router.use(requireVisible('X')) } catch { /* motor yoksa yoksay */ }` ile kuruyordu. Görünürlük motoru (`server/auth/visibility.cjs`) yüklenemezse kapı sessizce kalkıyor, uçlar oturum açmış herkese açılıyordu (fail-open). Testte kanıtlandı: motor bozukken Telnet ve SPA Raporu uçları 200 döndü. AI Analist araç denetimi (`portal-tools.cjs`) hata durumunda açıkça `return true` ile izin veriyordu.
- **Düzeltme (kullanıcı kararı: kapalı):** yeni `server/auth/gorunurluk-yok.cjs` ara katmanı. Kurulumda günlüğe modül adı ve hata, her isteğe 503 ve açık ileti. 22 `catch` bunu kurar; AI Analist araç denetimi hata durumunda reddeder.
- **Kapsam dışı:** zaten kapalı tasarlanmış yerler (Nginx Hub / CIS / Yük Testi `hazir()`, Crypto Hub `canSee` boş küme / false, LogX tanı metni). OpsX başka ekibin alanı; aynı düzeltme PR'da öneri olarak yazılı.
- **Testler:** `gorunurluk-yok.test.js`.
  - GY1: yardımcı.
  - GY2: Telnet, motor bozukken 503.
  - GY3: SPA Raporu ve Intranet, 503.
  - GY4: bekçi. `try` içinde görünürlük motorunu yükleyen her `catch` kapalı kapı kurar ya da satıra bağlı, gerekçeli muafiyet listesindedir (en çok 5).
  - Mutasyon: üç mutantın üçü de kırmızı.

### Changed (bağımlılıklar: 7 günü dolmuş tüm güncellemeler, 2026-12-02, PR-P1)

- `npm update --save --before=<bugün−7 gün>`: 83 alt paket sürümü ve `@types/react` 19.3.3. Paket aralıkları kurulu sürümlere çekildi (`express` ^5.3.0, `react` / `react-dom` ^19.3.1, `compression` ^1.8.2).
- `--before` geçmişe dönük çözümleme yaptığı için güvenlik istisnasıyla alınmış `cross-spawn` 7.1.0'ı 7.0.6'ya geri düşürüyordu (kritik zafiyet geri gelirdi). Yeniden 7.1.0'a alındı; geri düşen başka paket yok (`ansi-styles` yalnız yer değiştirdi).
- Daha yeni sürümler (`eslint` 10.16, `vite` 8.4.1, `mssql` 12.8.4 …) 7 günü doldurunca sonraki dilimde.

### Changed (Nginx Hub › SPA Uygulamaları › Uygulamalar: yeni sütunlar, Sorun süzgeci, Ekip; Bulgular kalktı, 2026-12-04)

- **Sütunlar (P4, I34 sırası):** Namespace | Uygulama (pod adı değil) | Ortam | Ağ | İstek (7g) | Route ("4/4 Tam", "3/4 Kısmi"; erişilemeyen cluster paydaya girmez) | Nginx | Sürüm (Nginx / OpenShift) | Ekip | Sorun. Reverse proxy (tanım + istek), Dynatrace isteği, route envanteri, adreslerin ve cluster'ların tamamı satır açılımına taşındı (hücreleri aynı: ölçülemedi kesik çerçeve, ortam dışı ve sorun kodları rozet). Kolonlar menüsünde İstek (7g), Route ve Ekip gizlenebilir; eski kayıtlı görünümdeki kaldırılan kolonlar atlanır, bilinen gizli kolon gizli kalır; eski kayıttaki `istek` (o zaman Dynatrace "Uygulama isteği" kolonu) anlamı değiştiği için atlanır, yeni İstek (7g) sessizce gizli kalmaz (kayıt artık `surum: 2` taşır). Başlık tek satır; yapışkan ilk kolon Namespace. Tablodan kalkan Adresler kolonunun yetim `.ng-adres*` CSS kuralları ve onları kilitleyen GS28 iddiaları silindi (GS28 artık kuralın kalmadığını kilitler).
- **Nginx hücresi (P4b):** PROD'da uygulamanın yeni Nginx filolarında tanımlı olduğu HER servis (Glomo + Openbanking ...) kendi eşitliğiyle: "Tüm sunucularda eşit" / "N sunucuda farklı" / "N sunucuda eksik" / ölçülemedi (Nginx filoları ile aynı uç ve hesap: `/spa-discovery/envanter/servis`, `esitlikKarari`). Servis tanımı yoksa özet satırının Nginx hükmü ("Nginx'te yok", düz paket, ölçülemedi). Non-PROD satırda (Q3) kurum ayarındaki non-PROD Nginx sunucularının dizin taraması + internet RP tanımı: "Nginx'te · Int k/n · Intra k/n" / "Nginx'te yok" / ölçülemedi / kapsam dışı (AWX değişikliği yok). Servis envanteri okunamazsa bant ve özet hükmü. Servis süzgeci Nginx servis tanımları ile RP servislerinin birleşimi; çok servisli uygulama her servisin altında görünür.
- **Sürüm hücresi (P4a):** Nginx'teki paket sürümü ile OpenShift sürümü yan yana ve AÇIK hüküm rozeti: "aynı" (yeşil) / "farklı" (kırmızı; ipucunda Nginx geride / ileride). OpenShift okuması bayatsa ya da cluster'lar farklı etiketle koşuyorsa "karşılaştırılamadı" (kesik; Nginx suçlanmaz); ölçülemeyen taraf "ölçülemedi"; PROD dışı "kapsam dışı" (0 ya da "aynı" yazmaz); paket yoksa hüküm yok.
- **Ekip (Q4):** özet satırının `ekip` alanından grup adları, kaynak ipucu ve "(namespace sahibi)" işareti; "okunamadı" ile "bilinmiyor" ayrı. `EkipKaynak.tsx` git geçmişinden `nginx_console/` altına geri getirildi. Arama ekip adını da bulur.
- **Sorun sütunu ve süzgeci (I53):** satırın sorunları çip (özet satırının `onem.sorunlar`); süzgeçte altı soru sayılarıyla: Nginx'e kurulmamış (S2), sürüm / paket farkı (S3), yanlış filo (S4 / S5 + non-PROD), konfigürasyon hatası (S6), networkDomain ≠ route (S1), Nginx'te kurulu ama route'tan istek alıyor (S9, yeni). Özet satırı olmayan uygulama "sorunsuz" sayılmaz: ayrı "ölçülemedi" seçeneği. Özet yüklenirken seçenek sayıları "(…)", okunamazsa "(ölçülemedi)" yazar ("(0)" değil). Seçim adreste (`?sorun=`); eski Bulgular derin linkleri (`?bolum=bulgular`, `?soru=s8` ...) Uygulamalar'ı açar ve bu süzgece düşer (alt kartlar Yanlış filo'ya; 404 riski / eşlenik / OCP / route'suz kendi adıyla seçili kalır).
- **Yeni sunucu kuralı S9:** `spa-envanter-ozet.cjs` `SORU_SUZGECI.s9` = PROD SPA && deploy tam / kısmi && (route düzeyi istek "var" ya da S8'in kullandığı istek "var"). Puanlı en alt katman (S1'in altında, doğrulanmalı / ölçülemedinin üstünde; zayıf kanıtta ve yalnız Dynatrace kanıtında (route düzeyi karar veremedi; Dynatrace servisi ölçer, route'u değil) doğrulanmalı); katman ağırlıkları sözlüksel sıra korunarak ikiye katlandı (SO26 sözleşmesi). Özet kartlarına `s9` (route / Dynatrace kırılımı). Özet satırına `nginxKurulum` (Özet dağılımıyla aynı `nginxKurulumuOf` hükmü).
- **İstek (7g) ve atıl (I24):** önce OpenShift router route trafiği (tüm uzun route'lar, PROD), karar veremezse Dynatrace; kaynak hücrede. Atıl süzgeci: "route isteği yok (7g, ölçüldü)" ile "route isteği ölçülemedi" ayrı ("kısmi" pencere 0 sayılmaz; Dynatrace'in "0"ı servis çağrısıdır, route isteği değil: atıl sayılmaz, ölçülemedi'ye düşer). Özet yüklenirken / okunamazken "ölçüldü" seçeneğinin sayısı "(0)" yazmaz.
- **Satır açılımı:** route envanteri, Dynatrace isteği, reverse proxy, RP isteği, PROD tanımının non-PROD karşılığı (I13: namespace kökü + uygulama adı; eşleşmezse "eşlenemedi", non-PROD'da yok DENMEZ; -prod eksiz Nginx dizin eşleşmesi kuralı değişmedi) ve hükümlerin neden cümleleri (eski Bulgular satır ayrıntısı). RP tanımındaki sunucu adı Konfigürasyon sekmesinde o sunucuyu açar (sayfanın `onOpen`'ı artık Uygulamalar'a gider).
- **Süzgeçler (I33 / I55 / I57):** arama, ortam, ağ (tümü / intranet / internet / diğer), servis, sorun, atıl. Namespace, ad kalıbı, Dynatrace isteği, RP, RP isteği ve cluster süzgeçleri kalktı (kodları CSV'de ham yazılır). "SPA olup olmadığı ölçülemedi" sayısı ve bağlantısı kalır (sessizce düşmez).
- **CSV:** önce tablonun sütunları aynı sırayla (`namespace`, `uygulama`, `ortam`, `ag_sinifi`, `istek_7g`, `istek_kaynagi`, `route_kapsami`, `nginx`, `nginx_surumu`, `openshift_surumu`, `surum_hukmu`, `ekip`, `sorunlar`, `non_prod_karsiligi`), sonra açılımın ayrıntıları (eski kolonlar; Dynatrace `dynatrace_istegi` adıyla). Ölçülemeyen hücre 0 yazmaz.
- **Bulgular kalktı (P7):** `SpaEnvanterOzet.tsx`, `SpaEnvanterOzetSatir.tsx` ve testi (`spa-envanter-ozet.test.tsx`) silindi; bölümler Özet | Uygulamalar | Nginx filoları. `spaEnvanterOzetSaf.ts` yalnız sorun çipleri, neden cümleleri ve bölüm çözümünü taşır (kart, matris, süzgeç durumu ve CSV yardımcıları silindi); kalan davranışın testleri (OZ3, OZ10, OZ12, OZ12b, OZ16, OZ17, OZ18, OZ19, OZ21, OZ23, OZ24 çip / neden kısımları: DNS geçiş ve sınıf cümleleri, ölçülemedi 404, `konfigKodu` / `eslenikAlan`, `ocpSebebi` ve "OCP sürümü", route'suz / uzun route cümleleri) `spa-uygulama-saf.test.ts`'e taşındı. Bulgular'daki veri sağlığı şeridi tekrarı da kalktı (sayfa üstündeki veri tazeliği satırı tek yer). Kullanılmayan istemci metotları `spaEnvanterOzetUygulama`, `spaEnvanterOzetSunucular` ve tipleri (`SpaOzetAyrinti`, `SpaOzetSunucu`, `SpaOzetSunucuSatiri`, `SpaOzetNpSunucu`, `SpaOzetRouteTrafikSatiri`) silindi; sunucu uçları (`ozet?sunucular=1`, `ozet/uygulama`) Özet matrisi (sonraki aşama) için korunur. `spaUygulamaPaketSaf.ts` `paketKarari` ve yardımcıları silindi (Paket sütunu Nginx hücresine dönüştü).
- Test: `NginxSpaDiscovery.test.tsx` yeni sütunlara göre (açılımdaki hücreler `data-alan` ile; Nginx çok servis, Sürüm aynı / farklı / karşılaştırılamadı, özet okunamadı, Ekip, Sorun süzgeci + adres + eski derin link, İstek / atıl, açılım I13 + `onOpen`, CSV); yeni `spa-uygulama-saf.test.ts` US1-US9 ve `ekip-kaynak.test.tsx` EK4 / EK5; `spa-envanter-ozet.test.js` yeni SO50 (S9) ve EB1 / EB31 / EB32 (`nginxKurulum`, S9); `spa-envanter-yerlesim.test.tsx` SY1 / SY4-SY6, `spa-eski-yetki.test.tsx`, `seen.test.js` SEEN6, `nginx-console.test.js` GS17 / GS27, `spa-rp.test.js` SR23 / SR35 yeni düzeni kilitler.

### Changed (Nginx Hub › SPA Uygulamaları: bölüm yapısı, veri tazeliği satırı; Servisler / Paketler kalktı, 2026-12-04)

- **Bölümler:** Özet | Uygulamalar | Nginx filoları | Bulgular. "Envanter" bölümü "Nginx filoları" oldu (`?bolum=filo`); eski `bolum=envanter` yer imi Nginx filoları'na, `bolum=kapsam` varsayılan Özet'e düşer. Bulgular, Uygulamalar'a sorun süzgeci gelene kadar kalır (aynı gün kalktı, yukarıdaki kayıt). Bölüm açıklamaları (ipucu) kullanıcı diliyle yenilendi.
- **Nginx filoları:** yalnız iki görünüm, birbirinden ayrı: Internet ve Intranet (I8). Tutarlılık'tan taşınan "Servisler" ve "Paketler" görünümleri, bileşenleri (`ServisEnvanter.tsx`, `PaketTutarlilik.tsx`, `FiloUyarilari.tsx`) ve testleri kalktı; `/api/nginx-console/spa-discovery/envanter/paket` ucu, `computePaketTutarlilik` ve istemci `paketTutarlilik` metodu / paket tipleri silindi. Yalnız Servisler'de çizilen Kural A ("intranete dönüştürülmeli" listesi: `kuralAHesapla`, `filoTanimKumesi`, `/envanter/servis` yanıtının `kuralA` ve `nd.olcumYok` alanları, istemci `NcKuralA*` tipleri, SE9 / SE9b) da silindi; uç Internet / Intranet görünümlerini besler. Ortak paket kuralı (`paket-tutarlilik.cjs` `sunucuDurumu`, `uygulamaSatiri`) servis envanteri ve SPA özeti için kalır; testleri doğrudan bu fonksiyonlara taşındı. "Tutarlılık yalnız Konfigürasyon" bekçisi (PK4) yerleşim testine taşındı.
- **Veri tazeliği satırı (P1):** sayfanın tepesinde, her bölümde tek satır: sayfayı besleyen üç AWX işi adıyla ve son koşusu / veri günüyle (SPA Applications `openshift_spa_discovery.yml`, SPA Route Metrics Prometheus `openshift_route_traffic.yml`, SPA Route Metrics Dynatrace `openshift_application_usage.yml`) ve Nginx Hub dökümü (SPA filolarının sunucu sayısı, en eski döküm yaşı). Taze olmayan (bayat, kısmi, ölçülmedi) sarı, altındaki uyarı satırıyla aynı hüküm; kısmi zamanın yanında yazar (eşikler sunucunun veri sağlığından: günlük işler 2 gün, döküm 3 saat). SPA keşfinde artık son koşunun yaşı da ölçülür: iş koşmayı bıraktıysa son koşudaki cluster'lar "güncel" kalsa da keşif bayat olur ve satır son koşu gününü söyler. Ölçülemeyen zaman "okunamadı". Bir bölümün "Yenile"si özet hesabını tazeleyince satır da yeniden okunur (bölüm ile satır aynı hesabı gösterir). Kaynak: `/api/nginx-console/spa-discovery/envanter/ozet?tazelik=1` (özetle aynı hesap, satırlar gelmez; yeni yanıt alanı `kesifNotlari`).
- **Uyarılar yalnız sorun varsa, satırın altında:** taze olmayan veri sağlığı kaynakları (Bulgular ile aynı liste), SPA keşfinin kapsamı (taranamayan / kısmi / önceki koşudan cluster, ayrıntı ipucunda), eşleşme kanıtı (ad benzerliği oranı; %50 ve üstünde yetki uyarısı), listelere girmeyen uygulamalar (SPA olmayan sayısı, OpenShift platform namespace'leri), reverse proxy kaynak uyarıları ve filo uyarıları (kurum ayarı). Filo dışında kalan sunucular sorun sayılmaz: satır çizmez, Nginx Hub dökümü ipucundadır. Uygulamalar'daki "Tarama kapsamı ve veri notları" ile "Kolonlar ne anlatıyor?" katlanırları, Özet'in keşif notu ("Bulgular › veri sağlığı" bağlantısı) ve iki eski kaynak notu (sekmenin `nginx_config_audit + route_inventory` notu, Envanter'in döküm notu) kalktı.
- **Özet tablosu (I9, I21):** başlıklar sınıfa bağlı: "Internet SPA | Internet Nginx'te | Intranet SPA | Intranet Nginx'te" (iki aynı adlı "Nginx'te" kalktı). Internet başlık ve sayıları kalın mavi (`--accent`), Intranet kalın yeşil (`--status-success`); iki temada kontrast `tema-kontrast.test.js` ile kilitli.
- Test: yeni `spa-veri-tazeligi.test.tsx` VT1-VT9 (keşif notları sunucunun hesabıyla; kısmi sarı, bayat keşif notu, filo dışı sunucu satırsız, "Yenile" sonrası yeniden okuma), `spa-envanter-birlestir.test.js` EB5 (eski son koşu bayat), EB46 (`?tazelik=1`, null ≠ 0) ve EB15 (kaynak listesi `spaVeriTazeligiSaf.ts`'te), `spa-envanter-yerlesim.test.tsx` SY1-SY6 + PK4, `spa-ozet-genel.test.tsx` OG2 / OG7, `kanit-orani.test.js` ve `nginx-console.test.js` GS13 / GS17 / GS27 yeni yeri okur; `paket-tutarlilik.test.js` PT1-PT11 `uygulamaSatiri` / `sunucuDurumu` üzerinden, `servis-envanter.test.js` SE5 ortak kuralla, `admin-kapisi.test.js` AK8 kaldırılan paket yolunun Admin dışına kapalı olduğunu kilitler.

### Removed (Nginx ARK SPA sayfaları silindi; paket kurulumu ve geçiş takvimi SPA Uygulamaları'na taşındı, 2026-12-04)

- **Kaldırılan:** sol menüdeki "Nginx ARK SPA" grubu ve iki sayfası, SPA Raporu (`/ark-spa/spa-raporu`) ve Intranet SPA (`/ark-spa/intranet-spa`, Envanter + Geçişler sekmeleri), sunucu modülü `server/spa-report` (`/api/spa-report/*`), istemci bileşenleri / yardımcıları / `arkSpaApi.ts` ve testleri. Mevcut kurulumdaki menü kayıtları ve görünürlük kuralları `removeRetiredPages` ile silinir (`ArkSpaRaporu`, `ArkIntranetSpa`, `navgroup:arkspa`). Takvim CSV yükleme, tarih düzeltme ve set planı ekranı kalktı (kullanıcı kararı).
- **Veri korunur:** `intranet_spa_takvim`, `intranet_spa_set_plani`, `spa_paket_kurulum`, `nginx_migration_tracking`, `nginx_spa_location_in_use` tabloları ve verisi kalır (DROP / DELETE yok). Son ikisini Portal artık okumaz / yazmaz (katalogda "kullanılmıyor").
- **Taşınan, paket kurulumu:** `server/nginx-console/spa-paket-kurulum.cjs`, uçlar `/api/nginx-console/spa-discovery/paket/{adaylar,kur,is/:serverId/:jobId}` (sekme `spadiscovery` / `spa` görünürlüğü + her uç `requireAdmin`). Ekran: SPA Uygulamaları › Envanter › Intranet altında yalnız Admin'e çizilen "Nginx'e gelmeyenler (PROD) · paket kurulumu" bölümü (`SpaPaketKurulum.tsx`). Davranış aynı (yalnız ilk kurulum, plan → `PROD` onayı → uygula, 50 kalem / 8 sunucu, OCP sürümü `anaImajEtiketi`, `config_urls`). Aday kaynağı artık SPA Envanter Özeti: PROD, SPA, ağ sınıfı intranet ve intranet filosunun hiçbir ölçülen sunucusunda izi yok; hedef Nginx Hub dökümünde kurulumu "yok" olan sunucular, ölçülemeyen sunucu ayrı. Özet okunamazsa ya da intranet filosunun hiçbir sunucusu ölçülmediyse liste "aday yok" demez (`kaynakOkunamadi`); aday olup olmadığı ölçülemeyen PROD SPA'lar (ağ sınıfı ölçülemedi, örneğin networkDomain okunamayan karışık route'lu uygulama; ya da intranet sunucularında ölçülemedi) sebebiyle ayrı listelenir (`olculemeyen`), networkDomain okunamadıysa ekran ayrıca söyler (`ndOkunamadi`). Eski rapor karışık route'lu uygulamayı aday sayardı; sınıf artık networkDomain'den (beyansız internet).
- **Hata kodları:** paket uçlarında kullanıcıya giden hata 4xx: kaynak / AWX okunamadı 424 (eskiden 502; kurumsal ağ geçidi 5xx gövdesini HTML ile değiştirdiği için sebep ekrana ulaşmıyordu), playbook kaydı tanımsız 409 (eskiden 501); AWX'in 5xx'i 424. Portal'ın kendi kod hatası bağımlılık hatası gibi gösterilmez: 500 + genel metin, ayrıntı sunucu günlüğünde.
- **Taşınan, geçiş takvimi okuyucusu:** salt okunur `server/nginx-console/spa-gecis-takvimi.cjs`, uç `/api/nginx-console/spa-discovery/gecis`. Envanter › Intranet'e "Geçiş" sütunu: set + tarih (+ DC; birden çok set / DC hepsi), takvimde yoksa "takvimde yok", okunamazsa "okunamadı", set planı okunamazsa "DC okunamadı"; SPA özeti satırı yokken (yükleniyor / okunamadı / özette yok) Nginx dizin adı takvimde tutmazsa "eşlenemedi" (takvim OCP adıyla yüklü; "takvimde yok" denmez).
- **Sorumlu ekip:** SPA Envanter Özeti satırına `ekip` alanı (grup, kaynak, namespace sahibi işareti, okunamadı durumu; `ns-owners` `ownersForApp`). Ekran sütunu Uygulamalar'ın Ekip sütunu (yukarıdaki kayıt).
- **Temizlik:** yetim kalan `nginx-migration.cjs` `spaTrafik*` / `pencereSaat` yük kuralı ve testi (`spa-traffic-pencere.test.js`), `denetimApi.ts` `SpaYukOlcumu` tipi, `denetim/yukPencere.ts` ve `denetim/EkipKaynak.tsx` (testleriyle) ve tek tüketicisi kalkan `nginx-hosts.cjs` `intranetHosts()` silindi; `nginx-console` `spaKesfiPaylas` dışa aktarımı kalktı. Playbook kaydı açıklamasındaki "en çok 10 kalem" 50 oldu (eski metin birebir eşleşirse DB'de de güncellenir).
- Test: `spa-paket-kurulum.test.js` PK1-PK19 (PK18 4xx + kod hatası 500, PK19 özet okunamadı yeni), `spa-envanter-birlestir.test.js` EB44 (aday satırları, filo ölçülemedi) / EB44b (karışık route) / EB45 (ekip), `spa-envanter-ozet.test.js` SO3 (karışık route ND okunamayınca ölçülemedi), `spa-paket-kurulum.test.tsx` PK8 / PK8b, `spa-intranet-envanter.test.tsx` IN10 / IN10b / IN10c / IN10d / IN11, `spa-gecis-takvimi.test.js` GT1-GT4, `admin-kapisi.test.js` AK9 (geçiş Admin dışına açık, paket uçları yalnız Admin), `kaldirilan-sayfalar.test.js` KS1-KS3; `app-owners.test.js` AO14 yeni tüketiciyi kilitler (AO10 / AO11 sayfalarla kalktı).

### Fixed (Nginx Hub › SPA Uygulamaları › Envanter › Intranet: filo listesi boş görünüyordu, 2026-12-03)

- **Liste:** intranet Nginx filosundaki uygulamalar artık varsayılan olarak hepsi listelenir; sınıfı intranet olmayan satır etiketiyle sona eklenir, "gizle" ile yalnız intranet sınıfı kalır. Önceden sınıf dışı uygulamalar gizliydi; sahada 554 uygulamanın 540'ı "sınıfı internet" olduğu için ekranda tek satır kalıyordu.
- **Etiket:** networkDomain beyanı olmadığı için kural gereği internet sayılan uygulama ayrı yazılır ("sınıfı internet (networkDomain beyanı yok)") ve başlık sayacında ayrı sayılır; açıkça internet beyanlı uygulama "sınıfı internet" kalır.
- **Ölçülemeyen sunucu:** nedeni artık satırda yazılır (yalnız ipucunda değil): `HOST: neden`.
- Test: `spa-intranet-envanter.test.tsx` IN1 (yeni varsayılan, gizle / göster, beyansız etiketi), IN5 (satır sayısı), yeni IN9 (neden ekranda).

### Fixed (K19 güvenilirlik, sunucu tarafı: 86 bulgu, 2026-12-02, PR-R1)

- **Yüksek / orta:** SPA Özet'te `filter`'a işlev sarmalanarak verilir (S7727); CORS / no-cache ayrıştırıcısının üç düzenli ifadesi `locNorm` sonrası tek boşlukla, geri izlemesiz (S8786).
- **`replaceAll` (S7781, 54 yer):** `.replace(/sabit/g, …)` düz dizgiyle `.replaceAll(…)` (grup / sınıf / niceleyici olan desenlere dokunulmadı; kaçışlar dizgide aynı anlamda taşındı), `split().join()` da `replaceAll`.
- **`codePointAt` / `fromCodePoint` (S7758, 15 yer):** her yer tek tek denetlendi: karşılaştırmalar `≤ 0x9f` aralığında (vekil çiftte sonuç aynı), `fromCodePoint` yalnız sabit ya da 0–25 tam sayı alıyor.
- **`for-of` (S7731, 11 döngü):** indeks gövdede de kullanılıyorsa `entries()`; **blok içi işlev bildirimi** (S1530) `const` ok fonksiyonu (tanım kullanımdan önce).
- Davranış değişmez; mevcut testler (Nginx Hub 362, CORS ayrıştırıcısı bozuk deseni kırmızı yakalar) korur. Kaynak metnine bakan dört bekçi (smart metadata zinciri, SM2, C5, VC4) yeni yazımı arar; iddiaları aynı.
- **Kararsız test RE9 (Retirement canlı yoklama):** aralık ertelenmiş efektte kurulur; tam suit yükünde hemen bakan test ara sıra kırmızıydı (CI'da da). Artık kurulana kadar bekler; aralık silinirse yine kırmızı.

### Fixed (Server Hub › Kopya Durumu "Durdur + auto-start kapat": denetim bulguları, 2026-12-02)

- **Kilit:** durdurulan kopyada auto-start isteği belirsiz döndüğünde (iş numarası yok) kilit artık terminal durdurma işine bakıp kalkmıyor; auto-start adımının başlamasından itibaren 20 dakika kalır (KK25).
- **Prod sınıfı:** oluşturmadan sonra grubun prod sınıfı değişirse (ör. sunucunun envanter grubu bilinmez oldu → prod sayılır) önizleme / onay / öğe öncesi grup düşer ya da atlanır; kutu + ad yeniden istenmeden yazılmaz (KK26).
- **Grup bütün:** durdurulacak kopya başlamadan atlanırsa (kilit, yazma kapısı, ölçülemedi), durdurulan kopyanın doğrulaması tutmazsa (KAPANMADI / tarama yüklemedi) ya da plandaki kapalı kopya iş sırasında başlatılırsa grubun kalan kopyaları da atlanır (KK17, KK20, KK27).
- **Karar:** aynı sunucuda iki kayıt (harf farkı) eşik kararından önce bakılır; yanlış "eşitlik" nedeni yerine PASIF + doğru neden (KK5).
- **Panel:** yalnız atlanan / düşen kopyayla biten iş uyarı tonunda ve "hâlâ çalışan kopya olabilir" der; durdurulacak kopyada trafik ölçümü yoksa hücre tire yerine "ölçülemedi" yazar (KKP3, KKP10).
- **Testle kilitlenen kurallar:** kopya / eylem kümesi farkı (KK16, KK16b), YOK eşiğinde bilinmeyen + düşen terimleri (KK3), öğe öncesi eşitlik (KK16), durdurulan kopyada CALISIYOR dışı auto-start FAIL'inde kalanların atlanması (KK15). Denetçinin yaşayan beş mutantı (küme farkı, YOK eşiği, öğe öncesi eşitlik, durdurulan FAIL, kapanmadı tonu) ve dokuz yeni mutant kırmızı; dosyalar sha256 ile birebir geri.

### Added (Server Hub › Kopya Durumu: "Durdur + auto-start kapat" ekranı, 2026-12-02)

- **Satır düğmesi (`KopyaDurumuTab.tsx`, yeni "Eylem" kolonu):** yalnız sunucunun kararı okunur (kural istemciye kopyalanmaz). UYGUN → "Durdur + auto-start kapat" (durdurulacak kopya yoksa, 0/N grupta "Auto-start kapat"); PASIF → pasif düğme, neden ipucunda ve satırda (`aria-describedby`); YOK → düğme yok. Aktif kopya kapatma işi varken bütün satırların düğmesi pasif ("iş #n sürüyor"); sekme açılınca aktif iş paneli kendiliğinden açılır.
- **Panel (`KopyaKapatPaneli.tsx`):** plan önizlemesi (sunucu, kopya, şimdi, yapılacak, trafik, neden; dokunulmazlar dahil), "HİÇBİR kopyası çalışmayacak", DR ve sert durdurma (kill -9, Teams kartı) uyarıları. Trafik: VAR → kırmızı uyarı (engel değil), ölçülemedi → "ölçülemedi" (yok sayılmaz). Planla → önizleme taraması; PLAN_HAZIR'da kalan süre ve "Onayla ve uygula"; öğe öğe ilerleme (AWX plan / durdur / auto-start / tarama iş numaraları, stop_state / kill sonucu), sonuç özeti, iptal. Bitişte Kopya Durumu tazelenir. Sonucu belirsiz oluşturma isteğinde aktif iş okunur, yeniden gönderilmez.
- **PROD ek onay (`ProdOnayPenceresi.tsx`, ortak):** kırmızı onay kutusu + uygulama adı elle, birebir (boşluk, büyük / küçük harf dahil) yazılmadan düğme pasif; oluşturmada ve onayda ayrı ayrı istenir, pencere kapanınca sıfırlanır. Sunucu `prod_onay` / `prod_ad` döndürürse pencere sunucu mesajıyla yeniden açılır. Toplu Auto-Start host XML penceresi (`TopluXmlKapat.tsx` `XmlOnayPenceresi`) aynı ortak bileşene taşındı; davranışı değişmedi (ad alanı yok, kutu yeter).
- Test: `kopya-durumu-tab.test.tsx` KDT9-KDT11, `kopya-kapat-paneli.test.tsx` KKP1-KKP9; `toplu-xml-kapat.test.tsx` değişmeden geçiyor. Dokuz mutant (ad eşitliği, prod kutusu, 0/N metni, PASIF düğme, aktif iş kilidi, trafik VAR, ölçülemedi, onayda prodOnay, kapanışta sıfırlama) kırmızı; dosyalar sha256 ile birebir geri.

### Added (Server Hub › Kopya Durumu: "Durdur + auto-start kapat" sunucu tarafı, 2026-12-02)

- **Karar (saf, `kopya-durumu.cjs` `kapatKarari`):** `GET /kopya-durumu` yanıtında grup başına `kapat: { durum: YOK | PASIF | UYGUN, neden, prod, ozet, trafik, ogeler }`. Çalışan kopyalar **azınlıkta** (running < stopped) ise UYGUN: çalışan kopya `DURDUR_VE_KAPAT`, auto-start'ı açık (ya da ölçülemeyen) kapalı kopya `YALNIZ_AUTOSTART_KAPAT`, auto-start'ı kapalı kapalı kopya `ATLA` (dokunulmaz). Eşitlik (2/4) ve çoğunluk çalışıyorsa YOK; 0/N grup dahil (yalnız auto-start). Bilinmiyor / bayat / taramadan düşen kopya, filo bayat, şema okunamadı, aynı sunucuda iki kayıt, yazılamayan kopya (tanımsız süreç, domain kapalı, standalone, nesil / ad) ya da 20 JVM üstü PASIF + neden. Kopyaya gerçek JVM adı ve 7 günlük vhost trafiği (`VAR` / `YOK` / `OLCULEMEDI`; ölçülemedi ≠ yok) eklendi.
- **Motor `kopya-kapat.cjs` (tür `KOPYA_KAPAT`, Toplu çekirdeğin yaşam döngüsü):** `POST /kopya-kapat { anahtar, prodOnay?, onayAdi? }` (istemci hedef listesi göndermez; gönderirse 400), `GET /kopya-kapat`, `GET /kopya-kapat/:id`, `POST /kopya-kapat/:id/onayla { confirmed, prodOnay?, onayAdi? }`, `POST /kopya-kapat/:id/iptal`. Seçim taze değerlendirmeyle doğrulanır, önizlemede grubun **tüm** sunucuları yeniden taranır ve karar yeni taramayla yeniden hesaplanır (değiştiyse grup düşer); onayda ve her öğe öncesi yeniden bakılır. Her kopya için OpsX legacy `stop` → durdurma kanıtı (`stop_state=STOPPED` ya da `KILL_OK` / `KILL_YOK`; girdi yoksa kanıt yok) → `server_hub_fix jboss_autostart_off` (`force` yok; betik çalışan JVM'i reddeder) → tek sunucu doğrulama taraması (KAPANDI / KAPANMADI). Durdurma başarısızsa o kopyada auto-start'a dokunulmaz ve grubun kalan kopyaları atlanır. OpsX envanterinde app satırı olmayan çalışan kopya plandan düşer ("OpsX envanterinde yok"). Belirsiz launch / süre aşımı / Portal yeniden başlaması YARIM_KALDI, iş durur, JVM kilidi AWX işi bitene kadar kalır. Tek işte en çok 20 JVM (sabit).
- **PROD:** Smart yok. Oluşturmada ve onayda `prodOnay:true` + `onayAdi` (grup adına birebir) şart (400 `prod_onay` / `prod_ad`); OpsX tarafında yeni `kopyaDurdurBaslat` prod'u yalnız `prodOnay` ile başlatır (409 `prod_onay`), Smart bileti açmaz. `topluRestartBaslat` aynı ortak fonksiyonu kullanır, davranışı değişmedi. Denetim: `kopya_kapat_olustur` / `_onay` (prodOnay, onayAdi, prodHostlar) / `_durdur` / `_iptal` / `_bitti`, `opsx_operation` içinde `kaynak` ve `prodOnay`.
- **Kilit:** `surenIsKilidi` bu işin JVM'lerini de kilitler (tek satır auto-start, `/fix`, host XML, Toplu Auto-Start, Toplu Restart); bu modül kendi kapılarında kilidi okuyamazsa fail-closed.
- **İstemci tipleri:** `serverHubApi.ts` `ShKopyaKapatKarari`, `ShKopyaKapatOge`, `ShKopyaKapatGrup`, `kopyaKapatListe / Durum / Olustur / Onayla / Iptal` (ekran yukarıdaki girdide).
- Test: `kopya-durumu.test.js` KK1-KK7, `kopya-kapat.test.js` KK10-KK27, `toplu-restart-baslat.test.js` OB9-OB12. On üç mutant (eşitlik, bilinmiyor, düşen, oluşturma / onay prod kapısı, OpsX prod dalı, kanıtsız auto-start, KILL_FAIL kanıt, kalanları atlama, `force`, önizleme kararı, 20 limiti, envanter düşmesi) kırmızı, dosyalar sha256 ile birebir geri.

### Added (K19: "en katı" Sonar — her dilin bütün kuralları, 2026-12-02, PR-T0)

- `scripts/sonar-kapi.cjs --tum-kurallar`: CI `sonar` işinde üçüncü proje (`bmw-portal-tum`). Sunucudaki her dilin bütün (şablon olmayan) kuralları `Portal Tum Kurallar` profilinde etkin; etkin olmayan kural kalırsa kurulum hata verir. Çelişen kurallar kapatılmaz, `kalite/tum-kurallar.json`'da parametreyle bizim biçime ayarlanır: ok fonksiyonu parantezi Prettier'e (S3524), dosya başlığı `// <yol> — …` geleneğine (S1451). Sunucu bilinmeyen parametreyi sessizce yok saydığı için anahtar kuralın tanımıyla doğrulanır.
- İlk ölçüm (~298 bin satır): 59 470 koku, 15 bug, 0 zafiyet, 0 hotspot; güvenlik ve bakım A (borç %3,4), güvenilirlik D (310 etkili bulgu). Kapı bu değerlerden başlar (`kalite/esikler.json` `sonar.tumKurallar`), tavan yalnız düşer (KK16); hedef her puanda A.
- `--olc`: yalnız K19 ölçümü; `coverage/k19-olcum.json` kural / dizin / etki kırılımı ve güvenilirlik bulgularının listesi.

### Changed (undici 8, HTTP/1.1 korunarak, 2026-12-02, PR-P3)

- Çalışma zamanı `undici` 7.30.2 → 8.13.1 (2026-11-20; 7 gün). undici 8 HTTPS'te HTTP/2'yi varsayılan açar: OCO, OCO arama, SMART ve MCP / Dynatrace istemcilerinin dispatcher'ları artık tek yardımcıdan (`server/util/undici-h1.cjs`) `allowH2: false` ile kurulur; vekil tüneli de HTTP/1.1 (ProxyAgent seçeneği iç Agent'a geçer). Kurum vekili / TLS davranışı 7.x ile aynı.
- Bekçi UH2: bu yardımcı dışında `new Agent(` / `new ProxyAgent(` yazılamaz. SMART testi (SI8) HTTP/2'nin kapalı olduğunu da denetler.
- `dependabot.yml`'deki undici >= 8 erteleme kuralı kaldırıldı. Erteleme koşulu (kurumda vekil + TLS + AWX kanaryası) **sahada doğrulanmadı**; kullanıcı kararıyla (2026-12-04) kanaryasız birleştirildi; sorun çıkarsa geri alınır. CI (Node 22) bir uyumsuzluk yakaladı: undici 8 dispatcher'ı Node'un yerleşik `fetch`'ine verilemiyor (eski gömülü undici), Teams kartları sessizce düşüyordu. `undici-h1.fetch` (npm undici fetch) eklendi; uzun iş iptali / izleme, DB bakımı ve Splunk onu kullanır. UH4 bekçisi dispatcher verilen yerleşik `fetch`'i reddeder.

### Fixed (Application Hub: uygulama detayı 15-20 sn'de açılıyordu, 2026-12-02)

- **Ölçüm:** `GET /api/app-hub/uygulama/:tip/:ad` adım başına süreleri `Server-Timing` başlığında (DevTools › Network › Timing) ve gövdede `sureler` alanında taşır: JBoss `mw`, `discover` (filo okuması taze / ortak / önbellek), `retirement`, `assessment` (Server Hub değerlendirmesi önbellek / bayat / taze + yaşı), `kapasite`, `jvmAgir`; WAS `was`, `kapasite`, `uygulamaEnvanteri`, `web`; OpenShift `clusterKatalogu`, `envanter`, `route`, `kullanim`, `ocpOnbellek`, `canliVeFilo`. Toplam 2 sn'yi aşarsa sunucu logunda tek satır `[AppHub] yavas detay tip=… ad=… toplam_ms=… adimlar=…`. Başlıkta küçük "okuma N,N sn" (ipucunda adım dökümü); önbellekten gelen yanıt "önbellekten" der ve `okundu` artık verinin üretildiği anı yazar ("şimdi okundu" demez).
- **JBoss adımları paralel:** Server Hub değerlendirmesi, MWAppsInventory, web keşfi ve retirement okuması aynı anda başlar; kapasite yalnız envanteri, JVM argüman okuması yalnız envanter + değerlendirmeyi bekler. Eskiden dört aşama arka arkaya bekleniyordu (toplam = keşif + kapasite + değerlendirme + JVM okuması).
- **Server Hub değerlendirmesi App Hub'da beklenmez:** önbellek doluysa 15 dk'dan eski de olsa hemen kullanılır, arkada tek tazeleme başlar; JBoss ekranı "bayat Server Hub değerlendirmesinden (N dk önce hesaplandı)" der. Yalnız App Hub çağrısı (`getAssessment(..., { bayatSinirsiz: true })`); Server Hub ekranı ve yazma kapıları 15 dk sınırını aynen korur. Silinmiş önbellek (iş bitti) ve sunucu yeni başlamışsa tam okuma beklenir ve "taze" görünür.
- **Web keşfinin filo okuması paylaşılır (yalnız App Hub):** `discover(base, db, { filoOnbellek: true })` sertifika envanteri, en yeni vhost'lar ve IP'leri 60 sn tek uçuşla paylaşır; yalnız üçü de başarılı okuma tutulur (vhost okunamazsa trafik "okunamadı" kalır ve bir sonraki çağrı yeniden dener). Retirement kayıt / onay / tazeleme yolu her çağrıda taze okur (davranış değişmedi). İki şema sorgusu artık paralel.
- **OpenShift:** cluster kataloğu envanterle aynı anda; namespace başına `ocp_app_cache` okuması sıralı yerine en çok 6 paralel (sonuç satırına bağlı); canlı okuma / saatlik filo `ocpDetay` ile aynı anda; son koşu durumu istek başına bir kez okunur.
- Test: `app-hub-hiz.test.js` HZ1-HZ8, `discover-filo-onbellek.test.js` FO1-FO7, `onbellek-hiz.test.js` HZ10, `okuma-suresi.test.tsx` OS1-OS4. On iki mutant (bayatSinirsiz, kapasite / JVM okumasının keşfi beklemesi, OCP eşzamanlılığı, yavaş log eşiği, `okundu` anı, Server Hub seçeneği iki yönde, filo önbelleği açık / kapalı / eksik okumayı tutma, son koşu tekrar okuması) kırmızı, dosyalar sha256 ile birebir geri.
- **İnceleme düzeltmeleri (2026-12-02):**
  - Bayat Server Hub değerlendirmesinin App Hub'daki kullanımına **üst sınır** (4 saat) kondu; son tam okuma (ön plan ya da arka plan) düştüyse 15 dk'yı geçen değer artık gösterilmez, tam okuma beklenir ve o da düşerse bölüm "okunamadı" der. 15 dk içindeki bayat değer gösterilirken son tazeleme düştüyse JBoss ekranı bunu uyarı tonunda söyler ("Server Hub tazelenemedi" + hata). Not artık süre vaat etmez ("tamamlanınca Yenile güncel hali getirir").
  - Toplu JVM Karşılaştırma, bayat değerlendirmeyi uyarılarda yaşıyla söyler (eskiden sessizdi).
  - Envanterde olmayan JBoss uygulaması (404) yine Server Hub değerlendirmesini / keşfi beklemeden döner (paralelleştirmeyle gelen gerileme).
  - **WAS:** sertifika envanteri indeksi 60 sn tek uçuşla paylaşılır (yalnız başarılı okuma tutulur; okunamazsa "okunamadı" ve sonraki istek yeniden dener). Eşleşme sorgusu değişmedi. WAS yolunda bundan başka hızlandırma yok; diğer WAS adımları yalnız ölçülür.
  - Ölçüm kırılımı: `assessment` taze ise Server Hub `db` / `assess` süreleri, `discover` için şema / sorgu / buildTargets süreleri ve kullanılan filo okumasının kendi süresi Server-Timing açıklamasında ve yavaş log satırında.
  - Test: HZ9-HZ14 (app-hub-hiz), FO8-FO9, HZ11-HZ12 (onbellek-hiz), JK18, OS5. On yedi sunucu mutantı + bir UI mutantı kırmızı, dosyalar sha256 ile birebir geri.

### Fixed (Nginx Hub › SPA Uygulamaları › Envanter › Intranet: Dynatrace penceresi ve sınıf bilinmeyen başlık, 2026-12-02)

- **Dynatrace 35 gün, 7 günlük sayı gibi yazılmıyor:** OpenShift'te istek (7 gün) sütunu route trafiği yokken Dynatrace'e düşer; Dynatrace penceresi üretimde 35 gün. Pencere 7 günden uzun (ya da bilinmiyor) ve istek varsa hücre "35 günde var" (uyarı) der, sayı ipucunda; son 7 günde istek olup olmadığı bilinmez. 35 günde hiç istek yoksa 7 günde de yok: "0" kalır. Pencere bilinmiyor ve istek yoksa "kısmi".
- **Kısmi cluster kapsamı alt sınır:** Dynatrace'te cluster'ların yalnız bir kısmı ölçüldüyse (`olcum` örn. 1/2) sayı "≥ N" (uyarı), kapsam ipucunda; route yolundaki alt sınır davranışıyla aynı.
- **Başlık sayısı sınıf bilinmeden "intranet SPA" demiyor:** SPA özeti okunamazsa "N uygulama (ağ sınıfı ölçülemedi)", yüklenirken "N uygulama (ağ sınıfı yükleniyor)".
- Test: `spa-intranet-envanter.test.tsx` IN8 (yeni), IN1 ve IN5 başlık etiketini doğrular (sözleşme sıkılaştı). Üç mutant (uzun pencere, kısmi kapsam, hata etiketi) kırmızı, dosyalar sha256 ile birebir geri.

### Added (Nginx Hub › SPA Uygulamaları › Envanter: Intranet sekmesi, OpenShift'te istek, 2026-12-02; ADIM E)

- **Intranet sekmesi (`SpaIntranetEnvanter`, Internet'in yanında):** PROD intranet Nginx filosundaki intranet SPA'ları; satır = uygulama (servis sayfası yok; iki intranet vhost'unda tanımlı uygulama tek satır). Sütunlar Uygulama, Sürüm (sunucu başına; eşitse tek sürüm), Eşitlik, OpenShift sürümü, OpenShift'te istek (7 gün), CORS, NO_CACHE. Sınıf özet satırının `agSinifi` değerinden (networkDomain kazanır; Özet ve Uygulamalar ile aynı). Filoda olup sınıfı internet olan, sınıfı ölçülemeyen ya da SPA özetinde olmayan uygulama sessizce düşmez: başlıkta "filoda +N uygulama daha (…)" ve "göster" ile etiketiyle listelenir. Özet okunamazsa bütün uygulamalar listelenir, OpenShift sütunları ölçülemedi. CORS / NO_CACHE servis vhost'u başına ölçülür; servisler farklıysa "servislerde farklı". Non-PROD sekme notunda kapsam dışı (sayı yazılmaz). Eşitleme düğmesi yok.
- **OpenShift'te istek (sunucu `ocpIstegi`, özet satırında `trafik.ocp`):** uygulamanın TÜM uzun route'larının OpenShift router trafiği (S8'in ilgili route ayrımından bağımsız; kısa DNS hariç). Sayı yalnız ölçülen route'lardan; ölçülemeyen route, yalnız bağlantı sayacı ya da 7 günden kısa pencere varsa "≥ N"; 0 yalnız bütün route'lar 7 gün ölçüldüyse. Route düzeyi karar veremezse (uzun route yok ya da ölçülemedi) Dynatrace; ikisi de yoksa "ölçülemedi" ("0" ya da "yok" değil). Kaynak hücrede yazılır (OpenShift / Dynatrace), route'un ölçülemediği sebep ipucunda.
- **Ortak parçalar (`SpaEnvanterOrtak.tsx`):** Internet ve Intranet sekmeleri veri yüklemesini (servis envanteri + SPA özeti) ve hücreleri (sürüm, karar, OpenShift) paylaşır; Internet sekmesindeki kopyalar oraya taşındı (davranış değişmedi).
- Test: `spa-intranet-envanter.test.tsx` (IN1-IN7), `spa-envanter-ozet.test.js` SO48, `spa-envanter-birlestir.test.js` EB43; `spa-envanter-yerlesim` SY1 Envanter sekme listesini (Internet, Intranet, Servisler, Paketler) de doğrular (sözleşme sıkılaştı). On üç mutant (route `yok` hükmü, ilgili route süzgeci, alt sınır bayrağı, `trafik.ocp` bağlantısı, Dynatrace yedeği, sınıf süzgeci, bilinmeyen sınıfın düşmesi, servis birleşimi, eşitlikte en kötü karar, kısa pencere, alt sınır, Dynatrace kısa pencere, Dynatrace ölçülemedi) kırmızı, dosyalar sha256 ile birebir geri.

### Fixed (Nginx Hub › SPA Uygulamaları › Envanter › Internet: adım D doğrulama bulguları, 2026-12-02)

- **NO_CACHE ve CORS servis vhost'u başına:** ölçüm sunucudaki bütün conf dosyalarından uygulama başına yapılıyordu; uygulamanın kendi vhost'unda NO_CACHE / CORS varsa paylaşılan servis vhost'unun satırı da "var" / "Tüm originler" diyordu (paylaşılan vhost NO_CACHE'i yalnız nginx_ops create/update ya da no_cache_sync ile alır). Artık yalnız o servisin gezdiği dosyalar (servis vhost'u ve include ettikleri) sayılır. CORS map'i http düzeyinde kalır, ama hüküm yalnız servis vhost'u `$allowed_origin_<değişken>` başlığını gönderiyorsa verilir; map var ama başlık yoksa "yok" ("bu servis vhost'u CORS başlığı göndermiyor"). Kırık include servis başına; servise bağlanamayan tanım ölçülemedi ("yok" değil).
- **Sürüm sütunu ölçülemeyeni eşit göstermez:** bir sunucunun dökümü taze değilken (`surumKismi`) tek sürüm + onay işareti ve "Paket N sunucunun hepsinde aynı" yazıyordu. Tek sürüm artık yalnız filonun her sunucusu ölçülüp aynıysa; değilse sunucu listesi, ölçülemeyen kesik çerçeveli.
- **Eski .gz/.br ölçülmüş farktır:** paket aynı ama sıkıştırılmış dosyalar eskiyken Eşitlik "ölçülemedi" diyordu. Artık "N sunucuda sıkıştırma eski" (sunucu adları ipucunda; servis satırı `sikistirmaBayat` taşır); Sürüm listesinde o sunucu vurgulu. Ölçülmüş başka bir fark da ölçülemedi'ye düşmez ("farklı").
- **İstek alt sınırsa "≥ N":** istek varken sayı (kısa pencere, ölçülemeyen tanım, taranmayan RP sunucusu, kaynaksız / ayrılamaz tanım) tam sayı gibi yazılıyordu. Özet trafiği artık `rpPencereSa`, `rpOlcum` ve `rpIstekNeden` taşır (spa-rp nedenleri 'var' iken de yazar; Uygulamalar listesi değişmez); hücre "≥ N" ve nedenleri yazar. İstek uygulama toplamı olduğu için aynı sayfada aynı uygulamanın sonraki location satırları sayıyı tekrar etmez ("aynı uygulama").
- Test: `cors-nocache.test.js` CN7 (kendi vhost'unda NO_CACHE + CORS, paylaşılan vhost'ta yok), CN8 (tanımsız sunucu filo özetini kısmi yapmaz); `servis-envanter.test.js` SE2 (servise bağlanamayan tanım ölçülemedi), SE21; `spa-rp.test.js` SR52; `spa-envanter-birlestir.test.js` EB42; `spa-internet-envanter.test.tsx` IE8a-e. Mevcut CN1-CN4 yeni imzaya (`uygulamaHucresi(harita, servis, ns, app)`) ve ölçülemedi nedenine göre güncellendi (sözleşme sıkılaştı). On beş mutant kırmızı, dosyalar sha256 ile birebir geri.

### Added (Nginx Hub › SPA Uygulamaları › Envanter: Internet sekmesi, servis başına sayfa, CORS ve NO_CACHE, 2026-12-02; ADIM D)

- **Internet sekmesi (Envanter'in varsayılanı, `SpaInternetEnvanter`):** yeni PROD internet Nginx filoları (Glomo, Non-Glomo) için servis başına sayfa; servis listesi veriden (conf.d vhost adı, ortam ve -ARK eki atılmış; kendi vhost'undaki uygulamalar "Kendi vhost'u", servise bağlanamayan dizinler ayrı sayfa). Satır = servis vhost'undaki her location; sütunlar Location, Uygulama, Sürüm, Eşitlik, OpenShift, İstek (7 gün), CORS, NO_CACHE. Sürüm eşitse tek sürüm + onay işareti, değilse sunucu:sürüm listesi (çoğunluktan farklı olan kırmızı); Eşitlik "Tüm sunucularda eşit" / "N sunucuda farklı" / ölçülemedi (ölçülemeyen sunucu varken eşit denmez). OpenShift ve İstek `/spa-discovery/envanter/ozet` satırından (Uygulamalar ile aynı hesap; istek Nginx_Spa_Traffic, kısmi ölçüm "kısmi", hata / kaynak yok "ölçülemedi", hiçbiri 0 yazmaz); özet okunamazsa yalnız bu iki sütun ölçülemedi. Non-PROD sekme notunda kapsam dışı (sayı yazılmaz). Eşitleme düğmesi yok (kullanıcı kararı).
- **CORS ve NO_CACHE ölçümü (sunucu, `server/nginx-console/cors-nocache.cjs`, saf):** dökümdeki conf içeriğinden. CORS kanıtı uygulamanın `map $http_origin $allowed_origin_<app>_<ns>` bloğudur: `default` boş değilse "Tüm originler (*)", origin listesi "N origin" (localhost satırı sayılmaz, `null` origin ayrı bayrak), map yoksa ya da izin yoksa "yok"; şablondaki `add_header Access-Control-Allow-Origin` satırı kanıt sayılmaz (yanlış pozitif). NO_CACHE: uygulama dizinini gösteren, deseni `(...)\.js$` ile biten ve `Cache-Control 'no-cache'` taşıyan location (genel statik blok eşleşmez). Eksik conf içeriği ya da kırık include varken "yok" denmez, ölçülemedi. Servis satırı (`/spa-discovery/envanter/servis`) hücre başına `cors` / `noCache` ve filo özeti (aynı / farklı / kısmi / ölçülemedi) taşır.
- **Servisler ve Paketler kaldı:** Internet sekmesinde olmayanları taşıyorlar (Intranet filosu, Kural A "intranete dönüştürülmeli" listesi, networkDomain uygunluğu, dosya içeriği / config / sıkıştırma farkı, tanımsız dizin); Intranet sekmesi sonraki adımda.
- Test: `cors-nocache.test.js` (CN1-CN6, gerçekçi conf parçaları ve add_header yanlış pozitifi dahil), `spa-internet-envanter.test.tsx` (IE1-IE7); `spa-envanter-yerlesim` SY1 ve `servis-envanter.test.tsx` SV6 yeni varsayılana (Internet) göre güncellendi. On mutant (no-cache başlık denetimi, kırık include, `*` hükmü, kısmi bayrağı, add_header yanlış pozitifi, servis satırı bağlantısı, farklı sürüm vurgusu, kısmi isteğin 0 yazılması, varsayılan sekme, tanımı olmayan sunucunun farklı sayılması) kırmızı.

### Fixed (Nginx Hub › SPA Uygulamaları: adım C doğrulama bulguları, 2026-12-02)

- **"+N SPA olup olmadığı ölçülemedi" seçili ortamı sayar:** sayaç bütün taramayı sayıyordu; Prod seçiliyken Test'teki satırı vaat edip tıklayınca boş liste açıyordu. Artık listeyle aynı ortamı sayar; o ortamda ölçülemeyen yoksa düğme görünmez. "N uygulama SPA değil" veri notu tarama düzeyinde kalır.
- **Tarama var, SPA yok ise "Keşif verisi yok" denmiyor:** satırların hepsi SPA değil ya da SPA'lığı ölçülemedi ise boş tablo "SPA bulunamadı: N uygulama SPA değil, M uygulamanın SPA olup olmadığı ölçülemedi." yazar; "Keşif verisi yok." yalnız tarama hiç satır getirmediyse.
- **OpenShift cluster'ları farklıysa Nginx suçlanmıyor:** PROD cluster'ları farklı etiketle koşuyorsa hücre "2 etiket" + "Nginx'ten farklı" (ya da paket yoksa soluk "—") yerine uyarı tonunda "clusterlar farklı" yazar; cluster başına etiketler ipucunda. CSV OpenShift sütununa etiketler " / " ile yazılır.
- **Ağ adı tek:** hücre, ipucu ve ayrıntı paneli süzgeçle aynı adı yazar (Internet / Intranet / Diğer); süzgeç seçeneği "Diğer (sınıf ölçülemedi)" yerine "Diğer" (açıklama seçenek ipucunda), hücrede sınıfı ölçülemeyen yine kesik "ölçülemedi".
- Test: eşlenik "N sunucuda yok" rozeti, networkDomain okunamadı bandı (geçiş / kalıcı / okundu), OpenShift "karşılaştırılamadı" ve "clusterlar farklı", ortama göre ölçülemedi sayacı ve boş sonuç metni için yeni testler; ağ hücresi ve süzgeç etiket beklentileri yeni ada çevrildi. Sekiz mutant (sayaç ortamsız, boş sonuç dalı, eşlenik rozeti, okunamadı bandı, karşılaştırılamadı rozeti, clusterlar farklı dalı, route yedeği rozeti, ağ adı) kırmızı.

### Changed (Nginx Hub › SPA Uygulamaları: Uygulamalar listesi sadeleşti, Paket ve OpenShift sütunları, 2026-12-02; ADIM C)

- **Özet matrisi kalktı:** Uygulamalar'ın üstündeki ortam matrisi ve "Reverse proxy · internet SPA'ları" bloğu silindi (sayılar Özet bölümünde). `SpaOzetMatrisi.tsx` ve testleri (`spa-ozet-matrisi`, `spa-ozet-rp`) aynı commit'te silindi; matristen süzme (eşlenik süzgeci dahil) kalktı. Eşlenik eksiği artık Tanım hücresinde "N sunucuda yok" rozeti.
- **Liste yalnız SPA:** SPA olmayan route'lu uygulamalar listelenmez (sayısı veri notlarında: "N uygulama SPA değil"); SPA olup olmadığı **ölçülemeyenler** sessizce düşmez: sayaç yanında "+N uygulamanın SPA olup olmadığı ölçülemedi · göster" bağlantısı onları listeler. SPA süzgeç kutusu kalktı.
- **Ağ = Özet ile aynı sınıf:** Ağ sütunu ve süzgeci `agSinifi`'ni (networkDomain kazanır) okur; süzgeç yalnız Tümü / Intranet / Internet / Diğer. Sınıfı ölçülemeyen ya da alanı olmayan uygulama "Diğer"de ve hücrede kesik "ölçülemedi" (internet sayılmaz); route yedeğiyle gelen sınıf "route'tan" rozeti taşır. Route TLS sınıfı ipucunda ve ayrıntı panelinde. Ağ sütunu Reverse proxy grubundan çıktı (grup: Tanım / İstek). networkDomain okunamazsa üstte bant.
- **Glomo kapsam seçicisi kalktı:** servis süzgeci veriden (normalize servis adları); "servisi yok ya da bilinmiyor" kovası. Kullanılmayan `rpFilo` alanı (sunucu `spa-rp.cjs`, tanımın `filo` alanı ve istemci tipi) silindi; SR-RS4 yeni sözleşmeye göre (alan yanıtta yok) güncellendi.
- **Yeni sütunlar — Paket ve OpenShift (`spaUygulamaPaketSaf.ts`):** veri `/spa-discovery/envanter/ozet` satırlarının `surum` (S3, paket-tutarlılık) ve `ocpSurum` (V) alanı; Bulgular ile aynı hesap. Paket: "Tüm sunucularda eşit (sürüm)", "N sunucuda farklı" (filo başına çoğunluktan sapan sunucu; yalnız filolar arası farkta "filolar arasında farklı"), "N sunucuda eksik", "sıkıştırma eski", "yeni Nginx'te yok", **ölçülemedi** (bayat / okunamayan döküm, özet okunamadı, özette satır yok) ve **kapsam dışı** (non-PROD). OpenShift: PROD imaj etiketi; Nginx geride / ileride / farklı ise ikinci satırda işaret, karşılaştırılamadıysa kesik "karşılaştırılamadı". Özet okunamazsa liste yine çizilir, iki sütun ölçülemedi + bant. Eşitleme düğmesi yok (kullanıcı kararı). CSV'ye `ag_sinifi`, `paket`, `paket_surumu`, `openshift_surumu`, `openshift_nginx` eklendi; route TLS kolonu `route_tls_agi` adını aldı.
- Test: `NginxSpaDiscovery.test.tsx` yeni sözleşmeye göre güncellendi (yalnız SPA listesi, dört seçenekli ağ süzgeci, kolon düzeni, Paket / OpenShift / CSV / özet hatası yeni testler); `nginx-console.test.js` GS17 / GS19-21 / GS27 bekçileri yeni düzene (silinen matris dosyası geri gelemez, Glomo seçicisi yok, ağ süzgeci `agSinifOf`) çevrildi. Dokuz mutant (ağ süzgeci route TLS'e dönerse, SPA olmayan listelenirse, eksik / kapsam dışı / özet hatası / OpenShift farkı / ölçülemedi yanlış yazılırsa, `rpFilo` geri gelirse) kırmızı.

### Changed (Nginx Hub › SPA Uygulamaları: yeni Özet ekranı, eski kartlar Bulgular'a, 2026-12-02; ADIM B)

- **Yeni Özet (varsayılan bölüm, `SpaOzetGenel`):** dört kart (SPA, Internet, Intranet, Ad kalıbına uymayan; alt satırda uyan) ve "+N uygulamanın SPA olup olmadığı ölçülemedi" notu; tek ortam tablosu (Production, QA, Test, Development, Education × Internet | Nginx'te | Intranet | Nginx'te). Nginx'te hücresi kurulu sayıyı yazar; eksik olan uyarı notu, ölçülemedi ve kapsam dışı soluk not. Ölçülmeyen hücre **0 yazmaz**: SPA keşfinin taramadığı ortam (ör. EDU) "Kapsam dışı" + sebep, hiç taranamayan ortam "Ölçülemedi", sınıfın tüm SPA'ları ölçülemedi / kapsam dışıysa hücre metindir; kısmi taranan ortamda "sayılar en az" notu. Veri: `/spa-discovery/envanter/ozet` `dagilim` alanı (adım A).
- **Bulgular (dördüncü bölüm, `?bolum=bulgular`):** eski Özet ekranı (sınıflama matrisi, S1-S8 kartları, satır tablosu) davranışı değişmeden taşındı; sıra Özet, Uygulamalar, Envanter, Bulgular. Kart / süzgeç linkleri artık `bolum=bulgular` yazar. **Eski derin linkler çalışır:** `bolum=ozet` ya da bölümsüz adres Bulgular süzgeç parametresi (`soru`, `sorun`, `ac`, `ortam` ...) taşıyorsa Bulgular açılır; Bulgular'dan çıkınca bu parametreler silinir.

### Fixed (Nginx Hub › SPA Uygulamaları: adım B doğrulama bulguları, 2026-12-02)

- **Özet ortam satırı ölçülen SPA'yı gizlemiyor:** satır sayısı namespace ekinden gelir (DEV namespace'leri test / qa cluster'ında); ortamın kendi cluster'ı hiç taranmasa da başka cluster'da bulunan SPA varsa satır artık "Ölçülemedi" yazmaz, sayıları "kısmi: 0/N cluster, sayılar en az" notuyla gösterir (satır yoksa yine Ölçülemedi).
- **Eksik ölçüm tam ölçüm gibi yazılmıyor:** keşif kapsamı bilinmeyen ortam ("keşif kapsamı bilinmiyor, sayılar en az") ve SPA keşfinin taramadığı ama başka cluster'dan satırı olan ortam ("SPA keşfi bu ortamın cluster'ını taramıyor; yalnız başka cluster'da bulunanlar") sayılarını notla gösterir.
- **Keşif sağlığı notu:** SPA keşfi bayat / kısmi / ölçülmedi ise Özet kartlarının üstünde kısa not (ör. "SPA keşfi 2 cluster'da güncel değil; sayılar eski olabilir.") ve Bulgular bölümüne bağlantı.
- Kullanılmayan `SPA_BOLUMLERI` dışa aktarımı silindi.

### Fixed (Nginx Hub › SPA Uygulamaları: adım A doğrulama bulguları, 2026-12-02)

- **Tek sınıf (networkDomain her yerde):** geçiş kipinde networkDomain ile uzun route çelişince sınıf artık `uyumsuz` olup hükümler route sınıfıyla verilmiyor; sınıf, hüküm sınıfı (`isSinifi`: beklenen filo, S2, S4 / S5, np4 / np5, S8, Servisler Kural B) ve `agSinifi` aynı değer (networkDomain). Çelişki yalnız `uyumsuzluk` + `route-uyumsuz` uyarısı olarak taşınır ve S1 bulgusudur (iki kipte de). Geçiş / kalıcı kip yalnız networkDomain ölçülemezken ayrışır (geçiş: route yedeği; kalıcı: belirsiz). `agSinifi` sınıf kararından türetilir; aynı `/ozet` yanıtında `dagilim` ile `matris` aynı kovaları sayar (test kilitler). Özet matrisinden ve sınıf süzgecinden `uyumsuz` kolonu kalktı; S8'in `uyumsuzRoute` sayacı, Servisler'in `hukumKaynagi` alanı ve route'a özgü sebep kodları (`kuralB-route-intranet`, `intranet-filo-route-internet`) artık oluşmadığı için silindi.
- **Non-PROD "Nginx'te değil" yanlışı:** sınıfın kendi tarafında Nginx sunucusu yoksa (intranet SPA için intranet sunucusu; internet SPA için ne internet Nginx'i ne RP sunucusu) dağılım **kapsam dışı** sayar, sebebiyle (`kapsamDisiSebep`: `ortamda-intranet-nginx-yok` / `ortamda-internet-nginx-yok`); sınıfı bilinmeyen satırda bir taraf boşsa ölçülemedi.
- **Glomo dışı kapsam:** yeni PROD Glomo dışı dizin tanımının servis adı boş olduğu için uygulama "Glomo dışı" kapsamından düşüyordu. Yeni `rpFilo` alanı (`glomo` / `nonglomo`, taşıma grubundan) servis adından ayrı taşınır; kapsam bunu okur.
- **SPA olmayan satırın açıklaması:** yerleşim ve 404 riski "Ölçülemedi." yerine "Uygulanamaz (SPA değil)." yazar; SPA olup olmadığı ölçülemeyen satırda sebebiyle ölçülemedi.
- Eskimiş yorum (networkDomain yalnız Admin'e) ve Glomo dışı ipucundaki "Openbanking, Saklama, Webforms" metni düzeltildi.

### Changed (Nginx Hub › SPA Uygulamaları: sınıf herkese, ağ sınıfı Özet ve Uygulamalar'da aynı, servis adları normalize, 2026-12-02; ADIM A: sunucu + istemci bağlantısı)

- **Yetki kalktı (kullanıcı kararı):** networkDomain, ondan türeyen sınıf, sınıfa bağlı hükümler (beklenen filo, S2 durumu, S4 / S5, np4 / np5 / np45, S8, S7'nin networkDomain parçası), route'suz SPA adayı ve **OCP sürümü (V)** artık herkese açık. `/spa-discovery/envanter/ozet`, `/ozet/uygulama`, `?sunucular=1` ve `/spa-discovery/envanter/servis` yanıtı rolden bağımsız ve tek; Admin dışı kırpma (`yetkiyeGoreKirp`, `YETKI_KARTLARI`, `yetkiYok`, `yetki-yok`, istemci `SINIF_SORULARI` / `yetkiyeGore`) silindi. Ekranda "yetki gerekir" yazmaz; sınıf süzgeci ve OCP ↔ Nginx sütunu herkese görünür.
- **Ağ sınıfı (networkDomain kazanır):** her özet satırı ve Uygulamalar listesinin (`GET /spa-discovery`) her uygulaması `agSinifi` taşır: networkDomain `internet` ya da anahtar yok → internet, `intranet` → intranet; networkDomain ölçülemedi / bayatsa route sınıfı yedek (kaynak `route`, kalıcı kipte yok), o da yoksa **ölçülemedi** (internet sayılmaz). Sunucuda ikisi aynı fonksiyondan geçer. **Ekran henüz okumuyor:** Uygulamalar'ın ağ süzgeci ve üst matrisi hâlâ route TLS sınıfını (`ag`) sayar; ekran sonraki adımda `agSinifi`'na geçer (o zamana kadar Özet ile Uygulamalar'ın internet / intranet sayıları farklı olabilir). Liste networkDomain okunamazsa yine döner, sebep `agSinifiKaynak.okunamadi`'da. Route TLS sınıfı (`ag`) ayrıntı olarak kalır.
- **Özet dağılımı (yeni alan `dagilim`):** ortam (Production, QA, Test, Development, Education) × ağ sınıfı başına SPA sayısı ve kaçının Nginx'te olduğu (PROD: filo dökümü; non-PROD: dizin taraması + kendi ortamının internet RP tanımı); Nginx'te değil / **ölçülemedi** / kapsam dışı ayrı sayılır. SPA keşfinin kapsamında cluster'ı olmayan ortam (ör. EDU) **kapsam dışı**, sayıları null (0 değil). Üst kartlar: SPA, internet, intranet, sınıfı ölçülemeyen, ad kalıbına uyan / uymayan, SPA olup olmadığı ölçülemeyen. Ekranda gösterimi sonraki adımda.
- **Servis adları normalize (tek kaynak `nginx-migration.cjs servisAnahtari`):** ortam eki ve `-ARK` alt eki atılır, büyük harf (`ORNEKDIGITAL-ARK-DEV` → `ORNEKDIGITAL`); Servisler sayfası ve RP servisi aynı kuralı kullanır, aynı servisin iki yazımı tek servise iner. `NON-GLOMO` sunucu etiketi servis sayılmaz (servis tanımdan çözülür). Yeni PROD dizin kurulumunda Glomo dışı grubun "Openbanking / Saklama / Webforms vb." etiketi servis adı gibi yazılmaz (ad bilinmiyorsa boş); `rpServisGrup` alanı kalktı.
- Veri kataloğu (`server/katalog/tablolar.json`) satır başvuruları güncellendi.

### Security (repoda sıfır parola: testler dahil tüm ağaç taranır, 2026-12-02, PR-G3)

- **Sorun:** kurumsal Sonar'da 8 güvenlik bulgusu açıktı; K15 taklidi aynı kodda 0 zafiyet gösteriyordu (kurumun ticari sürümü, sır ifşası ve sabit kimlik bilgisi kurallarını da koşar). Sır taraması test dosyalarını muaf tutuyor ve yalnız eklenen satırlara bakıyordu; testlerde ~180, kaynakta 5 sabit parola / belirteç satırı vardı.
- **Bekçi (`scripts/sir-tarama.cjs`):** test muafiyeti kalktı, desenler Sonar'ın sabit parola (S2068), sabit sır (S6418) ve sır ifşası kurallarına yaklaştı: parola adlı ad / özellik / bayrak, `ad=değer`, `--password <değer>`, XML `<password>`, `name="…Password" value=`, `Basic` başlığındaki base64 kimlik, `kullanıcı:parola@`. Yeni **K18** (`--tum`) izlenen tüm dosyaları tarar (push öncesi ve CI); K0 eklenen satırları test dosyasında da tarar. Satır içi bastırma işareti yok.
- **Testler:** sır biçimli girdiler çalışma anında üretilir (`server/__tests__/fixtures/sahte-sir.cjs`, Vitest `src/test/sahteSir.ts`); JSON fikstürde `{{SIRn}}` işareti. Testler sırrın çıktıda olmadığını değerin kendisiyle denetler (sabit değerden güçlü). ~65 test dosyası.
- **Kaynak:** yerel SonarQube'un taze konteyner fabrika parolası koddan çıktı (`SONAR_ILK_PAROLA`, CI'da depo sırrı); maskeleyici yorumlarındaki örnek parolalar `<parola>` oldu; `docs/SETUP-SIMPLE.md` artık engellenen `admin/admin` girişini önermiyor.

### Changed (çalışma zamanı bağımlılıkları: Dependabot #381'in yerine, 2026-12-02, PR-G2b)

- `ldapts` 9.3.6, `react-router-dom` / `react-router` 7.18.7 (2026-11-24 / 25; 7 gün, yayımcı aynı, kurulum betiği yok). #381 de kök manifest türetilmediği için K5'te kırmızıydı; burada `npm run manifest` ile türetildi.

### Security (LogX maskesi: `Authorization: Basic` kimlik bilgisi dış AI'ya açık gidiyordu, 2026-12-02, PR-G4)

- **Sorun:** log satırları dış AI servisine gönderilmeden önce maskelenir. `AUTH_HDR` kuralı (`Authorization:\s*\S+`) yalnız şemayı (`Basic`) siliyordu; base64 kimlik bilgisi (`kullanıcı:parola`) açık kalıyordu (`Authorization: [REDACTED] dXNlcjo…`).
- **Düzeltme:** kural şemayı ve değeri birlikte maskeler (`Authorization: [REDACTED]`); `ApiKey`, yalın değer ve Bearer de tek parça. Sabit (DB'siz) kural, ilk kurulum seed'i ve var olan DB kaydı güncellendi. DB kaydı **yalnız** birebir eski desenle kaldıysa güncellenir; admin'in düzenlediği desene dokunulmaz.
- **Test:** düzeltmeden önce kırmızıydı (değer çalışma anında üretilir). Sabit kurallar seed'le birebir eşit (MD9); bu eşitlik BEARER'in yazım farkını da buldu, yeni kurulum seed'i sabit kuralın yazımına çekildi (`gi` ile davranış aynı).

### Changed (bağımlılıklar: Dependabot #372 ve #379'un yerine, 2026-12-02, PR-G2)

- `@tanstack/react-virtual` 3.14.28, `ldapts` 9.3.1, `mssql` 12.8.1, `react-router-dom` 7.18.6. Alt paketler: `@tanstack/virtual-core` 3.19.13, `@tediousjs/connection-string` 1.1.3, `react-router` 7.18.6. Hepsi 7 günü doldurmuş (en yenisi 2026-11-22), yayımcı aynı, kurulum betiği yok.
- Geliştirme (#379): `@types/node` 22.20.7, `@types/react` 19.3.2, `@typescript-eslint/*` 8.74.0, `vitest` / `@vitest/coverage-v8` 5.1.2, `eslint-plugin-sonarjs` 4.2.3, `fast-check` 4.11.0, `lint-staged` 17.6.2. En yenisi 2026-11-25 (7 gün); alt paketler `--before` ile pencere dışında.
- Dependabot yalnız `gelistirme/` manifestini günceller; kök kilide de giren paket varken (#372'de çalışma zamanı paketleri, #379'da `@types/node`) kök manifest türetilmediği için `verify` K5'te kırmızıydı. Burada `npm run manifest` ile türetildi; `main` bu sürümleri içerince Dependabot iki PR'ı da kendisi kapatır.

### Fixed (main kapıları: cross-spawn kritik zafiyeti ve Nginx Hub Sonar bulguları, 2026-12-02, PR-G1)

- **K6 (0 zafiyet):** `cross-spawn` 7.0.6 → 7.1.0 (GHSA-ghv9-86vm-4v8m, kritik; çalışma zamanında `@modelcontextprotocol/sdk` üzerinden). 7 gün dolmadan güvenlik istisnasıyla alındı: en düşük düzelten sürüm, aynı yayımcı, alt paketler aynı, kurulum betiği yok, tarball farkı yalnız Windows `cmd.exe` kaçışı; OSV'de temiz. Taban `guvenlik-tabanlari` bekçisinde (GT1), kilit geri düşemez.
- **Sonar (K13 / K15), Nginx Hub:** sekiz düzenli ifade geri izlemesiz yazıldı (S8786): `include` / `location` argümanı `locNorm` sonrası tek boşluktan sonra okunur, yorum ilk `#`'den `indexOf` ile atılır, Nginx öneki sondaki `/`'ları döngüyle atar (`nginxOneki`, üç kopya tek yardımcıda). `filter`'a işlev sarmalanarak verilir (S7727), `reduce` başlangıç değeri alır (S6959), sürüm karşılaştırmasında boş denetimleri ayrı (K15 S6582). Davranış değişmez; çok `/` / `#` içeren girdide doğrusallık testli (SO49, SE22).

### Fixed (AWX token: 401'de yenileme + AAP 2.5+ gateway token'ı, 2026-12-02)

- **Belirti:** "AWX3: AWX HTTP 401: Authentication credentials were not provided." Sunucu başına AWX isteğinde 401 token önbelleğini düşürmüyordu: AWX'te erken iptal edilen / reddedilen token, önbellekteki bitiş tarihine kadar her istekte gönderiliyordu.
- **401'de tek yenileme:** Portal'ın kullanıcı adı/parola ile aldığı token 401 alırsa önbellekten düşer, yeni token alınır ve istek **bir kez** tekrarlanır (401 isteğin işlenmediği demek; launch için de güvenli). Döngü yok; yine 401 ise mesaj token kaynağını (uç) ve yenilendiğini söyler. JSON istekleri ve düz metin stdout aynı kuralda; eş zamanlı 401'ler tek token alımına iner. Statik token (Admin > AWX sunucuları > Token / `AWX_<no>_TOKEN`) yenilenmez, mesajı alanı değiştirmeyi ya da boşaltmayı söyler; çağıranın verdiği token (uzun iş iptal token'ı) aynen kalır.
- **AAP 2.5+ gateway token'ı (sahada doğrulanmadı):** API tabanı `/api/controller/...` olan sunucuda token önce gateway'in `POST /api/gateway/v1/tokens/` ucundan (Basic) istenir; başarısızsa eski zincir (OAuth2, `<taban>/tokens/`) aynen çalışır, hata denenen her ucu HTTP koduyla yazar. Varsayılan `/api/v2` sunucularında davranış ve istekler değişmez. Önbellekten düşen token'lar da hata metinlerinde maskelenir.
- **Token birikmesi yok:** yenilenen token da 401 alırsa sunucu 5 dk boyunca 401'de yeni token almaz (mesaj kalan süreyi söyler); ilk başarılı istekte ya da token önbelleği temizlenince bu bekleme kalkar. Önceden kalıcı 401'de her istek (iş izleyici 1,5 sn'de bir) AWX'te yeni bir token bırakıyordu. Çağıranın elinde kalan eski Portal token'ı, önbellekte geçerli yenisi varsa istekten önce onunla değişir (sayfalı / çok adımlı akışta her istek 401 + tekrar ödemez).
- **Gateway 401/403'te tekrar giriş yok:** gateway JSON ile 401/403 dönerse (kimlik bilgisi reddi) aynı parolayla controller / OAuth2 ucu denenmez (servis hesabı kilidi riski); 404/405, JSON dışı yanıt, 5xx ve ağ hatası eski zincire düşer.

### Fixed (Nginx Hub › SPA Uygulamaları › Özet: ölçülemeyen "uygun / yok / eşit" yazılmaz, 2026-12-02)

- **Route'suz SPA (N1):** SPA keşfi bugün düşen cluster'ın eski (7 güne kadar) NoRoute çapası artık satır / kart üretmez; kart sayısı, route'suz kapsamı ve veri sağlığı aynı cluster kümesinden. Route'suz satırda internet RP tanımı bir route host'una bağlanamadığı için **ölçülemez** (non-PROD S4 "uygun" denmez; PROD eski RP "tanım yok" denmez, beklenen filo sebebi "eski RP ölçülemedi").
- **Non-PROD S4:** spa-rp kararı hangi sebeple ölçülemediyse (belirsiz, hedef çözülemedi, upstream tablosu yok / okunamadı) internet RP tanımı "yok" sayılmaz, S4 **ölçülemedi**.
- **Ortam düzeyi RP bilinmezi:** spa-rp yalnız internet SPA için karar verir; intranet SPA'da (RP "uygulanamaz") da ortamın çözülemeyen takma adlı proxy tanımı (upstream tablosu yok / okunamadı), PROD'da proxy kolonlarının yokluğu ya da uygulamanın belirsiz (çok adaylı) bir tanıma aday olması RP tanımını "yok" yapmaz: non-PROD S4 **ölçülemedi**, PROD eski RP **ölçülemedi**. PROD internet SPA'da spa-rp kararı hangi sebeple ölçülemediyse (yalnız "belirsiz" değil) beklenen filo sebebi "eski RP yok" değil "eski RP ölçülemedi".
- **Non-PROD yerleşim:** dizin taraması düz (flat) kurulumu görmez; yanlış tarafta paketli kurulum yoksa hüküm "uygun" değil **paketli-uygun** ("düz kurulum bu taramada görünmez"). CSV'de de bu kod yazılır.
- **S8 route düzeyi:** host'u okunmayan route'un DNS geçişine girip girmediği bilinmez; uygulama route isteği "yok" değil **ölçülemedi** (sebep "host okunmadı"), S8 Dynatrace'e düşer ve 404 riski kaybolmaz.
- **V (Nginx ↔ OCP):** paketi olup `.version`'u boş / okunmayan PROD sunucusu varken "OCP ile aynı" denmez (ölçülemedi, `nginx-kismi`); kanıtlanan fark kalır.
- **Route bağlantı toplamı:** `conn_total` NULL günler 0 sayılmaz; bağlantı toplamının etiketi kendi ölçülen gün sayısıyla ("3 ölçülen gün bağlantı N"), tam pencere sanılmaz.

### Added (Nginx Hub › SPA Uygulamaları › Özet: non-PROD yanlış Nginx (S4 / S5), 2026-12-02; YENİ KART, PROD SAYILARI DEĞİŞMEZ)

- **Non-PROD yerleşim hükmü:** DEV / TEST / QA / EDU SPA'ları için "intranet uygulaması bu ortamın internet Nginx'inde" (S4) ve "internet uygulaması bu ortamın intranet Nginx'inde" (S5). Sunucuyu yalnız kurum ayarının listeleri sınıflar (`nginx.intranetSunuculari` non-PROD kısmı, `nginx.internetRpNonprod`); kanıt gece dizin taraması `dbo.Nginx_Intranet_Audit` (sunucu başına son tarama, uygulama dizini ya da conf) ve bu ortamın internet RP tanımı. Yalnız `/hysdeploy` izi sayılmaz ("iz", bilgi). Eşleşme birebir (namespace + uygulama).
- **Ölçülmedi ≠ uygun:** yanlış taraftaki sunucu taranmadıysa, taraması 2 günden eskiyse, okuma kesildiyse, tablo yoksa / okunamadıysa, sunucu iki listedeyse ya da kurum ayarı okunamadıysa hüküm **ölçülemedi** + sebep; yanlış tarafın listesi yoksa (EDU internet RP) **uygulanamaz** ("liste yok"). Kullanıcı kararıyla non-PROD "ölçülemedi" **puan almaz** ve "Yalnız sorunlu"ya düşmez; ölçülemeyen sunucular veri sağlığı şeridinde tek yerde (**Non-PROD dizin taraması**, 9. kaynak: "Veri: x/9 kaynak taze").
- **Yeni kart "Yanlış Nginx (non-PROD)"** (Risk bandı; yalnız Admin, sınıftan türer): `?soru=np45`, alt süzgeç `np4` / `np5`, ortam kırılımı, internet RP'de tanımlı, doğrulanmalı, hüküm verilmeyen (liste yok) ve yalnız iz sayıları. PROD "Yanlış filoda" (S4 + S5) kartı ve PROD sayıları değişmez; non-PROD ihlali PROD yerleşimiyle aynı önem ağırlığındadır (ortamlar ayrık).
- **Herkese:** tablonun PROD Nginx sütunu non-PROD satırda "Int k/n · Intra k/n" (kurulu / listedeki sunucu; ölçülemeyen "?", "0" değil; liste yoksa "—"); satır ayrıntısında **Non-PROD Nginx** sekmesi (sunucu, taraf, tarama, tarih, H / A / C, durum, RP tanımı; ölçülmeyen sunucuda "?"); CSV'de `Non-PROD kurulum` sütunu (Intranet'ten sonra). Yanıt başlığında `npFilo` (ortam başına sunucu sayısı, uyarılar).
- Okuma: yeni `server/nginx-console/spa-np-dizin.cjs` (yalnız kurum ayarındaki non-PROD sunucular; `OBJECT_ID` yoklaması, `TOP 50001` + belirli sıra, kesilme tespiti). Kurum ayarında doldurulacaklar: [docs/KURUM-AYARI.md](docs/KURUM-AYARI.md) "Non-PROD yerleşim". Sahada doğrulanmadı.
- **Düzeltme (inceleme):** kartın ortam kırılımı ve `np4` / `np5` alt sayıları ölçülemeyen satır varken "0" yazmaz (ortamda ihlal yoksa "TEST ? (ölçülemedi N)", varsa "+ölçülemedi N"; yön bilinmiyorsa "?"). Veri sağlığında non-PROD dizin taraması, listedeki hiçbir sunucu taranmadıysa artık **ölçülmedi** + sebep der (tablonun genel son tarihi taze olsa da "bayat" demez; "bayat" yalnız son taraması eski sunucu varken). Ölçülemeyen sunucu dökümü ilk 50 ile sınırlıysa "ilk 50 / N" yazar (`taranmayanToplam`). Test: EB35-EB36, OZ23c.
- Test: `filolar` FL6-FL7, `spa-np-dizin` ND1-ND4 (yeni), `spa-envanter-ozet` SO39-SO42 ve SO26 (ayrık katman çifti açıkça ilan edilir ve ayrıklığı denetlenir; daha sıkı), `spa-envanter-birlestir` EB31-EB34 ve EB5 (9 kaynak) / EB8 (non-PROD okuyucusu kurum ayarındaki sunucularla, tek hesap), `servis-envanter` SE20 (non-PROD okuyucusu da sahte), `sinirsiz-db-okumalari` DB12, ekran OZ23-OZ23b ve OZ17 / OZ20 (9 kaynak). `server/katalog/tablolar.json`: `Nginx_Intranet_Audit` okuyanı Özet; `index.cjs` satır başvuruları kaydırıldı.

### Added (Nginx Hub › SPA Uygulamaları › Özet: route'u olmayan SPA, kesin tespit, 2026-12-02; MATRİS / S1 SAYILARI ARTABİLİR)

- **Route objesi olmayan SPA'lar artık Özet'te satır:** `spa_discovery` işinin 2026-12-01'den beri yazdığı `dbo.BMW_Spa_Discovery_NoRoute` (route'a bağlanmayan, nginx sinyalli iş yükleri) okunur; her (namespace, iş yükü) tabloda **route yok** çipli tek satır olur. Sınıf yalnız networkDomain'den (ölçülmediyse "belirsiz": matrise ve S1'e girer, bu yüzden PROD SPA ve belirsiz sayıları artabilir); PROD hükümleri (deploy, sürüm, konfig, yerleşim) verilir, uzun route olmadığı için 404 riski (S8) üretilmez. Aynı uygulamanın başka cluster'da route'u varsa ikinci satır açılmaz; route'lu satırın ayrıntısı "şu cluster'larda route'u yok" der.
- **Yeni bilgi kartı "Route’suz SPA (tüm ortamlar)"** (Sınıflama bandı, S1'in yanında; Admin olmayana da açık, networkDomain'den türemez): `?soru=rs` route'suz satırları süzer; **puansız** (satırı "sorunlu" yapmaz, önem sırası ve öteki kartlar değişmez). Kart sayısı = kartın süzdüğü satır.
- **Ölçülmedi ≠ 0:** tablo yoksa (Ansible ZIP'i dağıtılmadı) kart "ölçülmedi (keşif yükleyicisi güncel değil)" + sebep, `Run.routesuz` / `routesuz_kapsam` kolonu yoksa ya da hiçbir taranan cluster saymadıysa "ölçülemedi", okunamadıysa "okunamadı"; bir cluster'da yalnız route'lu namespace'ler okunduysa (`route_ns`), satır tavanı listeyi kestiyse ya da bir taranan cluster ölçülmediyse **"en az N"**. "0" yalnız tüm taranan cluster'lar tam ölçüldüyse yazılır. Okuma cluster başına **son başarılı koşunun** gününe çapalanır (NoRoute'un kendi en yeni günü değil: bugün 0 route'suzla koşan cluster'ın dünkü satırı geri gelmez).
- **Doğrulanmalı:** aynı (cluster, namespace)'te iş yüküne bağlanamayan route varsa (servis / iş yükü okunamadı) o route'un gerçek hedefi eşleşenlere girmemiş olabilir: satır zayıf kanıtlı "route yok (doğrulanmalı)" olur, kırmızı hüküm üretmez.
- Altta **Route’u olmayan SPA** bölümü: cluster başına tarama günü, iş yükü sayısı ve kapsam (tam / kapsam eksik / liste kesildi / ölçülmedi). Eski **Route’suz SPA adayı** sezgisi (Admin, networkDomain'i olup keşifte olmayan) artık yalnız route'suz kapsamı eksik cluster'larda ve kesin keşifte bulunmayan uygulamalar için; her taranan cluster tam ölçüldüyse gizlenir. Veri sağlığı şeridine 8. kaynak **Route’suz SPA keşfi** ("Veri: x/8 kaynak taze"); satır ayrıntısı › Route'lar "Route objesi yok: <cluster> (<tür>)"; CSV'de `Route` sütunu (`var` / `yok` / `yok (doğrulanmalı)`, SPA kanıtı'ndan sonra).
- Okuma: yeni `server/nginx-console/routesuz.cjs` (yalnız kurum ayarındaki ARK cluster'ları; `OBJECT_ID` / `COL_LENGTH` yoklaması, tablo / kolon yoksa sorgu atılmaz; `TOP 5001` satır + `TOP 201` çapa ve kesilme tespiti, cluster başına "kesildi"). Uygulamalar ekranı (`/spa-discovery` gövdesi) değişmedi. Sahada doğrulanmadı: Ansible ZIP'i dağıtılana kadar kart "ölçülmedi" der.
- Test: `routesuz` RZ1-RZ9 (yeni), `sinirsiz-db-okumalari` DB11, `spa-envanter-ozet` SO37-SO38, `spa-envanter-birlestir` EB27-EB30 ve EB5 (8 kaynak) / EB8 (beş okuyucu tek hesap) / EB14 (`spaGirdisi` eşleşmeyen namespace ve ölçüm indeksi taşır), `servis-envanter` SE20 (route'suz okuyucusu da sahte), ekran OZ21-OZ22 ve OZ5 (Route sütunu) / OZ17 / OZ20 (8 kaynak): sözleşme genişledi, gevşeme değil. `server/katalog/tablolar.json`: `BMW_Spa_Discovery_NoRoute` okuyanı Özet, `BMW_Spa_Discovery_Run` okuyanlarına route'suz çapa eklendi; `index.cjs` satır başvuruları kaydırıldı.

### Fixed (Nginx Hub › SPA Uygulamaları › Özet: route'suz SPA inceleme düzeltmeleri, 2026-12-02; ROUTE'SUZ KART SAYISI ARTABİLİR)

- **Route'suz SPA, aynı adlı SPA olmayan route'lu satırın altında kaybolmuyor:** aynı (namespace, iş yükü) anahtarında route'lu ama SPA kanıtı olmayan bir satır varsa (servisi / iş yükü okunamayan route: "ölçülemedi"; ya da nginx sinyali yok) route'suz SPA artık o satırın yerine "route yok" satırı olur; kart "0" yerine gerçek sayıyı yazar. Route'lu satırın SPA kanıtı ölçülemediyse satır **doğrulanmalı** (zayıf kanıt, kırmızı hüküm yok). Bilgi olarak route'lu satıra yazma yalnız SPA (güçlü / zayıf) route'lu satır için.
- **Eksik liste "tam ölçüldü" demiyor:** bir cluster'da okunan satır `Run.routesuz` sayısından azsa (yükleyici satır düşürmüş olabilir) ya da satırın günü çapa gününden farklıysa (iki sorgu arasında yeni koşu yazıldı) cluster yalnız satır tavanı kestiğinde değil **her zaman** "liste kesildi" olur: kart "en az N", özet "kısmi" (sessizce "0" / "tam ölçüldü" değil).
- İmaj yolu (`NoRoute.image`) artık okunmuyor (ekran göstermiyordu; tam registry yolu yanıta girmez).
- Test: `routesuz` RZ8 (eksik okunan cluster tavan kesmese de kesildi; sözleşme sıkılaştı) ve RZ10 (yeni: çapa farkı iki yönde, imaj okunmaz), `spa-envanter-birlestir` EB28b (yeni), `sinirsiz-db-okumalari` DB11 (koşullu `if (okuma.kesildi)` yerine koşulsuz cluster eksikliği işareti aranır). `server/katalog/tablolar.json` `routesuz.cjs` satır başvuruları kaydırıldı.

### Fixed (Nginx Hub › SPA Uygulamaları › Özet: S8 route düzeyi istek, eksik gün ve takvim, 2026-12-02 inceleme; S8 SAYILARI DEĞİŞEBİLİR)

- **Eksik gün artık "yok" değil:** route "istek yok" ancak cluster'ın son 7 günde tarandığı **her** günde route satırı varsa ve passthrough'ta **her** satır gününde bağlantı sayacı ölçüldüyse denir. Aksi halde route "ölçülemedi" (yeni sebep **eksik-gun**: cluster'ın taranan bir gününde route satırı yok; ya da **baglanti-olculmedi**: `conn_total` eklenmeden önceki NULL günler). Böyle satırlarda S8 Dynatrace'e düşer; route "yok" diyerek Dynatrace "var"ı çelişkiyle ezmez.
- Toplamlar gerçek gün sayısıyla yazılır: cluster pencerenin tamamını taramadıysa "7 gün istek 0" yerine "**n ölçülen gün** istek 0" (yanıtta `olculenGun`).
- Veri sağlığı › **OCP route trafiği**: beklenen PROD cluster'ın penceresinde taranmayan gün varsa **kısmi** ("n cluster'ın 7 günlük penceresinde taranmayan gün var"; bugünün koşusu henüz yoksa eksik sayılmaz). Kurum ayarında `ocp.ortamKumeleri.ark.prod` boşsa artık "taze 0/0" değil **kısmi** + sebep.
- Pencere takvimi: `@bugun` yükleyicinin `scan_date` takvimiyle aynı kurum günü (Europe/Istanbul; TR 00:00-03:00 arası UTC günü bir gün geride kalıp pencere 8 gün oluyordu) ve pencere iki uçlu (`BETWEEN bugün-6 AND bugün`): tam 7 gün. Gün sayıları `COUNT(DISTINCT scan_date)`.
- Test: `route-trafik` RT4 (iki uçlu pencere, DISTINCT gün sayıları) ve RT7 (yeni, gece yarısı kurum günü), `sinirsiz-db-okumalari` DB10 (pencere iki uçlu ve kurum günü kilidi; daha sıkı), `spa-envanter-ozet` SO33 (n)-(r) / SO34 `olculenGun`, `spa-envanter-birlestir` EB26 (yeni) ve EB24 (`eksikGunlu` alanı), UI OZ20 (gün etiketi, sebep metni). Fikstürler yeni sözleşmeyle cluster / route gün sayısı taşır.

### Changed (Nginx Hub › SPA Uygulamaları › Özet: 404 riski (S8) istek kanıtı OCP route düzeyinden, 2026-12-02; S8 SAYILARI DEĞİŞEBİLİR)

- **S8'in "istek alıyor mu" kanıtı artık önce OCP router route düzeyinden** (`dbo.BMW_Openshift_Route_Traffic`, son 7 gün; passthrough route yalnız router bağlantı sayacıyla `conn_total` görünür), ölçülemediyse eskisi gibi Dynatrace uygulama düzeyinden (kullanıcı kararı). İlgili route: uzun (kısa DNS hariç) ve passthrough ya da host'u DNS geçiş kapsamında. Route düzeyi "yok" derken Dynatrace "var" diyorsa hüküm `istek-yok` olur ve **çelişki** olarak işaretlenir (Dynatrace kısa DNS, küme içi ve eski RP proxy trafiğini de sayar). Bu yüzden bazı satırlar 404 riskinden "istek almıyor"a geçebilir ya da tersi.
- **Ölçülemedi ≠ yok:** route'un satırı yoksa (router seri üretmedi; passthrough'ta bağlantı sorgusu düştü), bağlantı sayacı NULL ya da kolon yok, cluster son 7 günde taranmadı, veri 2 günden eski, satır tavanı kesti, tablo yok ya da okunamadı ise route "ölçülemedi" + sebep; bir route bile ölçülemediyse uygulama "yok" denmez ve S8 Dynatrace'e düşer. Toplamlar yalnız ölçülen route'lardan (yoksa "—", 0 değil). Bağlantı istek değildir: ekranda "bağlantı" diye ayrı yazılır.
- Ekran: S8 kartında **İstek kaynağı** (route / Dynatrace), bağlantı alan uzun passthrough route sayısı, route düzeyi ölçülemedi (seri yok) ve çelişki sayıları; tabloda Trafik hücresinde route çipi; satır ayrıntısı › Route'lar'da **İstek (route)** sütunu (ipucunda cluster/route başına sayılar), › Trafik'te **OCP route (router)** satırı (var / yok / ölçülemedi / ilgili, son gün ve 7 gün istek-bağlantı, geniş pencere notu) ve **404 hükmünde istek kaynağı**; neden cümlesi kaynağı söyler. Veri sağlığı şeridine 7. kaynak **OCP route trafiği** (okunamadı / ölçülmedi: tablo yok ya da son 7 günde satır yok, son koşu günüyle / bayat / kısmi: bir ARK PROD cluster'ı taze değil ya da son gününde bağlantı ölçülmedi, kolon yok, tavan / taze); "Veri: x/7 kaynak taze". CSV: `Route isteği`, `İstek kaynağı` (Sorunlar'dan sonra, Dynatrace isteği'nden önce).
- Route düzeyi veri networkDomain'den türemez: `trafik.route`, satır ayrıntısı route istekleri ve veri sağlığı kaynağı Admin dışına da gider (Admin dışı yanıt farklı networkDomain ile birebir aynı kalır); S8 hükmü ve kartı yine yalnız Admin.
- Okuma: yeni `server/nginx-console/route-trafik.cjs` (yalnız kurum ayarındaki ARK cluster'ları, `-prod` namespace, pencere günü Portal'ın saatinden `@bugun`; `OBJECT_ID` / `COL_LENGTH` yoklaması; `TOP 20001` / `TOP 201` + kesilme tespiti). `uygulamalar()` sunucu içi `routeAnahtarlari` taşır (`/spa-discovery` gövdesi değişmez). İşin zamanlaması sahada doğrulanmadı: şerit gösterir. Passthrough bağlantı serisinin `route` etiketi taşıdığı sahada doğrulanmadı: taşımıyorsa bu route'lar "seri yok" görünür ve S8 Dynatrace'e düşer (kart sayısı teşhis eder).
- Test: `route-trafik` RT1-RT6 (yeni), `sinirsiz-db-okumalari` DB10, `spa-envanter-ozet` SO33-SO36, `spa-envanter-birlestir` EB22-EB25 ve EB5 (7 kaynak) / EB8 (dört okuyucu tek hesap), `servis-envanter` SE20 (route okuyucusu da sahte), ekran OZ20 ve OZ17 (7 kaynak). `server/katalog/tablolar.json`: `BMW_Openshift_Route_Traffic` artık kullanılıyor (okuyan: Özet; "TRUNCATE adayı" notu kaldırıldı); `index.cjs` satır başvuruları kaydırıldı.

### Added (Nginx Hub › SPA Uygulamaları › Özet: Nginx sürümü ↔ OCP PROD imaj etiketi, 2026-12-02; yalnız Admin, bilgi kartı)

- **Yeni bilgi kartı "Nginx sürümü OCP’den farklı (bilgi)"** (PROD Nginx bandı, 5. kart) ve tabloda **OCP ↔ Nginx** sütunu: PROD SPA'nın Nginx'teki paket `.version`'u, OCP PROD cluster'larında koşan imaj etiketiyle karşılaştırılır: OCP ile aynı / Nginx geride / Nginx ileride / farklı / ölçülemedi / Nginx'te paket yok. Kart sayısı = kartın süzdüğü satır (`?soru=ocp`); **puansız**: satırı "sorunlu" yapmaz, önem sırası ve öteki kart sayıları değişmez. Sıralama (geride / ileride) yalnız iki taraf da aynı ekli `X.Y.Z[-N]` biçimindeyse (MAKUL); ek farkı, `latest`, git sha "farklı".
- **Yalnız Admin** (kullanıcı kararı): App Hub verisi olduğu için Admin olmayana sütun gösterilmez, kart "yetki gerekir", `?soru=ocp` derin linki uygulanmaz; yanıtta `ocpSurum` null ve veri sağlığı kaynağı `yetki-yok`. Admin dışı yanıt OCP verisinden bağımsız (birebir aynı).
- **Ölçülemedi ≠ aynı:** OCP okunamadı, uygulamanın PROD cluster'ı keşifte yok, beklenen PROD cluster'ının okuması yok (satır tavanı kestiyse sebep `kesildi`), imaj yolu `<namespace>/<uygulama>` değil, digest / etiketsiz, birden çok etiket ya da okuma 2 × tarama aralığından eski (bayat: hüküm yok, etiket ipucunda) ise "ölçülemedi" + sebep. Bir PROD cluster'ı ya da Nginx sunucusu ölçülemediyse "aynı" denmez; kanıtlı fark (geride / ileride / farklı) kalır.
- **Düzeltme (inceleme):** Nginx tarafının eksikliği artık filo başına okunur: bir filoda bayat / dökümsüz / paketi okunamayan sunucu ya da ölçülemeyen filo varken, toplu Sürüm etiketi "içerik farklı" / "sürüm farklı" olsa da satır "OCP ile aynı" demez (`nginx-kismi`). Satır ayrıntısındaki sunucu başına **OCP ile** hücresi (ve sunucu CSV'si) de beklenen bir PROD cluster'ı okunmamışken "aynı" yerine "ölçülemedi" der; kanıtlı fark kalır. Bu satırlarda "OCP ile aynı" sayısı azalabilir. Test: SO31, EB21 genişledi.
- Kaynak: App Hub saatlik filo taraması (`app_hub_ocp_filo`), yalnız kurum ayarındaki ARK PROD cluster'ları (`ocp.ortamKumeleri.ark.prod`) ve `-prod` namespace'ler; tam tarama JSON'u Portal'a taşınmaz (OPENJSON, `TOP 50001` + kesilme tespiti). Yeni okuyucu `server/app-hub/ocp-surum.cjs`. "Koşan etiket" kuralı Intranet SPA paket kurulumuyla **ortak** (`anaImajEtiketi`; paket kurulumu davranışı aynı).
- Veri sağlığı şeridine 6. kaynak **OCP sürümü (App Hub)** (okunamadı / ölçülmedi / bayat / kısmi / taze); "Veri: x/6 kaynak taze". Satır ayrıntısı › Sunucular: **OCP PROD imajı** tablosu (cluster, etiket, durum, okuma zamanı, tam imaj yolu) ve sunucu başına **OCP ile** sütunu. CSV: `OCP PROD sürümü`, `Nginx ↔ OCP` (Sürüm'den sonra); sunucu CSV'sinde `OCP ile`.
- Test: `app-hub-ocp-surum` OS1-OS4 (yeni), `sinirsiz-db-okumalari` DB9, `spa-envanter-ozet` SO30-SO32, `spa-envanter-birlestir` EB20-EB21 ve EB5 (6 kaynak: kapsam genişledi, gevşeme değil) / EB8 (üç okuyucu tek hesap), `servis-envanter` SE20 (OCP okuyucusu da sahte), ekran OZ19 / OZ19b ve OZ17 (6 kaynak). `server/katalog/tablolar.json`: `app_hub_ocp_filo` okuyanlarına Özet eklendi; `index.cjs` ve `paket-kurulum.cjs` satır başvuruları kaydırıldı.

### Fixed (Nginx Hub › SPA Uygulamaları › Özet: conf içerik imzası düzeltmeleri, 2026-12-02; S6 / S7 SAYILARI DEĞİŞEBİLİR)

- **Kendi host adı tire / nokta komşuluğunda da normalize edilir** (`orngxp40-access.log`, `server_name kart-orngxp40...`): aynı iki sunucu artık yanlış `CONF_FARKLI` almaz (önce yalnız `_` sınırdı).
- **Beraberlikte suçlanan sunucu sha sırasına kalmaz:** üstteki varyantlar eşit sayıdaysa (2 sunuculu filoda her `CONF_FARKLI`) çoğunluk yok; S6 sorunlu sunucu ve Sunucular tablosundaki conf vurgusu ayrı varyanttaki TÜM sunuculardır.
- **Dökümün kapsamında boş glob include kanıtlı boştur:** `<prefix>/conf/` ya da `conf.d/` altında hiçbir dosyaya eşleşmeyen `*.conf` glob'u (nginx'te geçerli) artık o sunucudaki tüm uygulamaları `kirik-include` ile "ölçülemedi" yapmaz; kapsam dışı glob, `.conf` ile bitmeyen glob ve eksik açık `*.conf` kırık kalır.
- **Conf imzası hatası Servisler'i düşürmez:** imza ayrı hesaplanır; hata olursa servis haritası (Servisler ekranı, kurulum) kalır, Özet'te conf hücresi "ölçülemedi" ve sebebi `conf imzası hesaplanamadı: <mesaj>`.
- Sunucu CSV'si ölçülemeyen conf'u sebebiyle yazar (`ölçülemedi: <sebep>`). S7 kartı "Karşılaştırılan" metni sunucunun alan listesinden gelir ve eksik iki alanı da gösterir (içerik, config).
- Test: `conf-imza` CI8 (tire, server_name), CI12-CI13; `spa-envanter-ozet` SO27 (beraberlik), SO29; `spa-envanter-birlestir` EB15 (S7 alan listesi), EB16 (1-1 beraberlikte iki sunucu da işaretli: sözleşme açıkça değişti), EB18-EB19; ekran OZ18 (CSV sebebi: daha sıkı sözleşme). `server/katalog/tablolar.json` `index.cjs` satır başvuruları kaydırıldı.

### Added (Nginx Hub › SPA Uygulamaları › Özet: conf içerik imzası, 2026-12-01; S6 / S7 SAYILARI DEĞİŞİR)

- **S6 Konfig ve S7 Eşlenik artık conf içeriğini de karşılaştırır.** Aynı filonun sunucularında uygulamanın normalize conf imzası farklıysa S6'ya `CONF_FARKLI` ("conf içeriği sunucular arasında farklı"; çoğunluktan ayrılan sunucu sorunlu sayılır), S7'ye `conf` alanı ("conf içeriği") eklenir. Kaynak dökümün mevcut `@@FILE` bölümleri (dump betiği ve Ansible değişmedi, ZIP gerekmez); imza Portal'da, Servisler haritasıyla aynı ayrıştırmadan sunucu başına bir kez hesaplanır (`server/nginx-console/conf-imza.cjs`).
- **Normalizasyon** (meşru sunucu farkları imzayı değiştirmez): yorum / CRLF / girinti, `listen <adres>:<port>` → `*:<port>`, sertifika yolunun dizini (dosya adı sayılır), sunucunun kendi host adı, application-confs dosyasının `-N` eki (içerik sayılır). Paylaşılan servis vhost'unda yalnız sunucu düzeyi ve uygulamanın location ağacı sayılır; başka uygulamanın location'ı ve http düzeyindeki glob'un uygulamasız kardeş vhost'ları (status, default) sayılmaz.
- **Ölçülemedi ≠ eşit:** yüklenen bir conf'un içeriği dökümde yoksa (512 KB üstü, `*private*` adlı, okunamayan) o sunucudaki tüm uygulamalar, kökte kırık include ya da include döngüsü varsa o uygulama, döküm çok büyükse sunucu "ölçülemedi" (sebebiyle); S6 "yapı sorunu yok", S7 "eşit" demez. Daha önce S7'si "eşit" olan bazı satırlar artık "ölçülemedi" ya da "farklı" görünür.
- Satır ayrıntısı › Sunucular: yeni **Conf imzası** kolonu (kısa sha; çoğunluktan farklıysa vurgulu; ipucunda uygulamaya giden conf dosyaları ve dosya başına imza; ölçülemediyse "ölçülemedi" + sebep, tanım yoksa "conf yok"). Sunucu CSV'sinde "Conf imzası" kolonu. Alanlar networkDomain'den türemez: Admin dışına da gider.
- Test: `conf-imza` CI1-CI11, `spa-envanter-ozet` SO27-SO28, `spa-envanter-birlestir` EB16-EB17 ve EB10 (g)-(i), ekran OZ18. `servis-envanter` `includeCoz` saf `includeHedefleri`'ne ayrıldı (davranış aynı). `server/katalog/tablolar.json` `index.cjs` satır başvuruları kaydırıldı.

### Removed (Nginx Hub › SPA Uygulamaları › Ortamlar, 2026-12-01; yerini Özet aldı)

- **"Ortamlar" bölümü kaldırıldı** (eski Kapsam: Dev/Test/QA/Prod kapsam barları, Internet / Intranet katmanı, servis matrisi, OpenShift route istatistikleri ve PROD taşıma özeti). SPA'yı ad kalıbıyla (`-app-`) sınıflıyordu, internet hücresi de ad kalıbından geliyordu; açıklaması bayattı. Yerini aynı sayfanın ilk bölümü **Özet** (SPA Envanter Özeti) aldı. Eski yer imi `?tab=spadiscovery&bolum=kapsam` varsayılan Özet'e düşer. Bu, yukarıdaki Özet girdisindeki "Ortamlar (Kapsam) görünümü yerinde; `tab:nginx:spa` eşlemesi değişmedi" notunun yerine geçer.
- **Yetki:** `tab:nginx:spa` görünürlük anahtarı silinmedi (yalnız ona yetkisi olan kullanıcı erişimini sessizce kaybetmesin). Artık `tab:nginx:spadiscovery` ile VEYA'lanır ve **Özet / Uygulamalar / Envanter**'i açar: ekranda `NginxConsolePage` `spaGorunur`, sunucuda `/api/nginx-console/spa-discovery/*` (envanter, özet dahil) iki anahtardan birini ister (`SEKME_YOLLARI`; `requireVisible` artık anahtar dizisi alır, biri yeter). networkDomain ve ondan türeyen sınıf yine yalnız Admin'e gider. Admin › Nginx Hub Erişimi'nde `spa` etiketi "SPA (eski yetki: SPA Uygulamaları'nı açar)".
- Ekranı olmayan uçlar ve ölü kod: `GET /api/denetim/nginx-spa`, `/nginx-spa-coverage`, `/route-stats`, `/route-stats/cluster`, `/route-stats/ip`, `/nginx-migration` (sıcak önbelleği ve `migrationToken` dahil); istemci `denetimApi.nginxSpa / spaCoverage / routeStats / routesOfIp / routesOfCluster / nginxMigration` ve tipleri; `NginxSpaAudit`, `NginxSpaSummary.tsx`, `OwnerCell.tsx`, `HacCell.tsx`, `server/audit/intranet-kapsam.cjs`, `server/audit/nginx-intranet.cjs`; `nginx-migration.cjs`'ten `buildMigration`, `loadMigration`, `deriveFromName`, `spaTrafikBirlesik`; `route-stats.cjs`'ten route istatistikleri (yalnız `appFromAddress` kalır, ters çözücü `nginx-app-routes.cjs` kullanır).
- Kalanlar (canlı tüketicisi var): `spa-pattern.cjs` (Self Servis seçenek kaynakları, SPA keşfi), `nginx-migration.cjs` göç grupları / `resolveTarget` / `servisOfVhost` / yük ölçümü kuralı (`spa-rp`, `servis-envanter`, ARK SPA Raporu, `nginx-hosts`, Self Servis), `nginx-app-routes.cjs` (Self Servis, App Hub). Veri silinmedi; AWX'in yazdığı tablolar katalogda kalır, yalnız silinen okuyucular `server/katalog/tablolar.json`'dan çıktı (satır başvuruları güncellendi).
- Test: silinen ekran / uç testleri kaldırıldı (`KapsamIntranet`, `KapsamOrtamSuzgeci`, `NginxSpaSummaryRoute`, `app-owners-uctan`, `denetim-nginx-spa-paralel`, `intranet-kapsam`, `nginx-intranet`, `nginx-migration-tum-location`, `spa-traffic`, `spa-traffic-proxy`; `nginx-migration` buildMigration / deriveFromName vakaları, `spa-traffic-pencere` PW8 / PW10, `EkipKaynak` OwnerCell vakaları, `app-owners` AO12, `nginx-audit-token` NT4, `denetim-env-normalize` B4, `ui-production-round` G9). Yeni / güncellenen: `spa-eski-yetki` SE1-SE3 (yalnız `tab:nginx:spa` ile Özet açılır; VEYA kaldırılınca kırmızı), `visibility-cascade` çok anahtarlı `requireVisible` (VEYA, boş dizi, fail-closed), `admin-kapisi` AK5 / AK8, `spa-envanter-yerlesim` SY1-SY5 (`bolum=kapsam` → Özet), `nginx-hub-access` NH-A3-NH-A5, `seen` SEEN6, `nginx-audit-page` kaldırma bekçisi, `spa-yalniz-ark` YA3 (eski NP4), `route-stats` RS1-RS3 (`appFromAddress`).

### Added (Nginx Hub › SPA Uygulamaları › Özet, 2026-12-01; kural tarihi 2026-12-01, SAYILAR DEĞİŞİR)

- **SPA Uygulamaları'nın ilk ve varsayılan bölümü "Özet"** (SPA Envanter Özeti): üstte tek satır veri sağlığı (SPA keşfi, networkDomain, Nginx dökümü, Dynatrace, RP denetimi; "5 kaynaktan k'si taze", açılınca ayrıntı), kural rozeti ("Kural 2026-12-01 · geçiş/kalıcı") ve üç bant:
  - **Sınıflama:** ortam × internet / intranet / uyumsuz / belirsiz matrisi (hücre tabloyu süzer; kapsam dışı ortamda 0 yerine "—", taranmayan cluster varsa "kısmi").
  - **PROD Nginx sağlığı** (ortam süzgecinden bağımsız, hep PROD): Deploy (S2; servis edilebilir = paket dizini + conf + intranette `conf.d/<app>-<ns>.conf`), Sürüm (S3; sürüm farklı / aynı sürüm farklı içerik-config / bayat sıkıştırma), Konfig (S6), Eşlenik (S7).
  - **Risk:** Yanlış filoda (S4 + S5; eski internet RP'de yayında alt sayısı) ve 404 riski (S8: networkDomain internet + uzun passthrough route; ikinci küme intranet filosunda eksik intranet uygulaması; yalnız DNS geçiş kapsamında, aşağıda).
- Tablo 7 sütun (Uygulama · Ortam · Sınıf · PROD Nginx G/NG/I k/n · Sürüm · Sorunlar · Trafik), önem puanına göre sıralı (404 > yerleşim > konfig > deploy > sürüm/eşlenik > uyumsuz > doğrulanmalı > ölçülemedi). "Yalnız sorunlu" varsayılan açık; süzgeçler ortam, sınıf, sorun türü (çoklu), arama; SPA kanıtı ve ad kalıbı "Ayrıntılı süzgeç" çekmecesinde. Kart tıklaması tabloyu süzer ve adrese yazar (`?soru=`), ikinci tık kaldırır; kart sayısı ile süzülen satır sayısı aynı kaynaktan. Satır açılınca sekmeler: Sunucular (filo + site gruplu, çoğunluktan farklı hücre vurgulu; sunucu adı Konfigürasyon'da açılır) · Route'lar (uzun / kısa DNS / özel alan adı) · Trafik · Neden (her hüküm için bir cümle). CSV: görünen satırlar + uygulama × sunucu uzun biçim. Admin için route'suz SPA adayı listesi (zayıf kanıt: networkDomain'i olup SPA keşfinde olmayan).
- Bölüm adreste: `?tab=spadiscovery&bolum=ozet|kesif|envanter|kapsam`; Özet'in süzgeçleri de adreste (`soru`, `ortam`, `sinif`, `sorun`, `ara`, `sorunlu`, `kanit`, `kalip`, `ac`), derin link sayfayı geri yükler. Ortamlar (Kapsam) görünümü yerinde; `tab:nginx:spa` eşlemesi değişmedi.
- Uçlar: `GET /api/nginx-console/spa-discovery/envanter/ozet` (`?fresh=1`, `?sunucular=1` CSV uzun biçim) ve `GET .../ozet/uygulama?ns=&app=`. Hesap saf modüllerde (`server/nginx-console/spa-envanter-birlestir.cjs` + `spa-envanter-ozet.cjs`); 60 sn bellek önbelleği, aynı anda gelen istekler tek hesabı bekler; networkDomain yalnız ARK cluster'larından okunur. Okunamayan kaynak yanıta sebebiyle yazılır (SPA keşfi okunamadıysa matris ve kartlar "ölçülemedi", 0 değil).
- **Yetki:** uçlar `tab:nginx:spadiscovery` (Admin dışı okuma kapısı). networkDomain ve ondan türeyen sınıf yalnız Admin'e: Admin olmayana yanıt sınıfsız ayrı hesaplanır (sıra ve puan networkDomain'i ele vermez); sınıf hücresi ve sınıfa bağlı kartlar (S2 durumu, S4/S5, S8, uyumsuz/belirsiz) "yetki gerekir" yazar; sürüm, paket, konfig (uygulamanın bulunduğu filolarda) ve route herkese açık.
- **Sayılar değişir:** Özet 2026-12-01 kuralını uygular (networkDomain anahtarı yoksa internet; kısa DNS route'u sınıfa katılmaz; geçiş kipinde çelişkide yerleşim ve 404 hükmü route sınıfıyla). Uygulamalar ekranının ağ kolonu ve Servisler'in Kural A/B sayıları da aynı kurala geçti (aşağıdaki "SPA sınıflama kuralı"); 2026-12-01 öncesi ekran görüntüleriyle karşılaştırılmaz.
- **Ölçülemedi ≠ yok / uygun (denetim düzeltmeleri, 2026-12-01):**
  - S8 önce intranet filosuna, sonra isteğe bakar: istek almayan internet uygulaması 404 riski sayılmaz (`istek-yok`); hiçbir intranet sunucusunda servis edilemeyen (kurulum eksik) uygulama "kısmi" değil `404-riski`; intranet uygulamasının intranet filosu ölçülemediyse `intranet-filo-olculemedi` (kartın ölçülemedi sayısına girer). "Yalnız route'tan sınıflanan" yalnız networkDomain'i ölçülemeyenler; networkDomain'i ölçülüp route ile uyumsuz olanlar ayrı sayılır.
  - Eski PROD RP ölçülemediyse (RP denetimi okunamadı / eski RP sunucusu taranmadı / tanım belirsiz) "tanım yok" denmez: intranet uygulamasında yerleşim `olculemedi`, beklenen filo sebebi `eski-rp-olculemedi`, ekranda "ölçülemedi".
  - Conf içeriği okunamayan sunucuda S6 "yapı sorunu yok" demez; dökümde olmayan include varken conf'suz dizin `CONF_YOK` / kısmi kurulum / 404 değil `olculemedi` (`KIRIK_INCLUDE`). Hiç döküm yokken S6 / S7 `uygulanamaz` değil `olculemedi`, veri sağlığı "bayat" değil "ölçülmedi". networkDomain ölçülemediyse S7 "eşit" demez.
  - SPA keşfi hiç koşmadıysa matris ve kartlar "ölçülemedi"; keşfin taramadığı cluster'daki uygulama route'suz SPA adayı sayılmaz (kapsam dışı ayrıca sayılır); kurum ayarındaki bir cluster taranmadıysa keşif "kısmi".
  - Düz (flat) paket dizini yalnız işaretlenir, S2 / S4 / S5 sayısına girmez (S2 kartında "düz paket n (sayıma girmez)"). S7 yalnız beklenen filoda (yanlış filodaki artık dizin yalnız S4 / S5).
  - Zayıf kanıtlı satır hiçbir rozette kırmızı değil (konfig, sürüm, eski RP, uyumsuz dahil; önem puanında "doğrulanmalı" katmanı). Uyumsuz sınıf güçlü kanıtta kırmızı. Önem puanı katmanları ayrı 2'nin kuvveti (sözlüksel sıra). networkDomain ham değeri (büyük/küçük harf) listede ve CSV'de korunur.
  - Yalnız kısa DNS route'u olan uygulama (ağ `yok`): Servisler › Kural A'da `rp-olculemedi` değil eskisi gibi dönüştürülmeli kovası; internet RP'de tanımı varsa ağ çelişkisi uyarısı eskisi gibi kalır.
  - Ekran: matris hücresi öteki süzgeçleri sıfırlar (hücre sayısı = satır sayısı); Admin olmayana sınıfa bağlı süzgeç çipleri gösterilmez, derin linkteki sınıfa bağlı süzgeç uygulanmaz ve söylenir; dar ekranda veri sağlığı satırı sarar.
- **S8 404 riski DNS geçiş kapsamıyla (kullanıcı kararı 2026-12-01; SAYILAR DEĞİŞİR):** route'ların wildcard DNS tanımının üstüne ilk etiketinde `-app-` geçen host'lar için ayrı tanım yazılarak hepsi birden intranet Nginx'e geçirilecek; geçiş uygulama / sınıf bazlı değil, host adına göre (passthrough internet uygulamaları dahil). 404 riski artık yalnız kapsamdaki (ilk etiketinde kalıp geçen uzun host'u olan), intranet Nginx'te servis edilemeyen ve istek alan uygulamaya verilir; kapsam dışı uygulama `dns-gecis-disi` (bilgi, risk değil), host'u okunmayan `dns-kapsami-olculemedi` (ölçülemedi; uygulamanın bir uzun host'u ölçülüp geçmese de başka bir uzun route'unun host'u okunmadıysa; keşif bunu Ağ sayılarında `hostOkunmadi` ile taşır). Geçiş sınıftan bağımsız olduğu için kapsamdaki, sınıfı belirsiz (networkDomain ölçülemedi, route sınıfı karar vermedi) uygulama internet koluyla aynı hükmü alır: istek alıp intranet Nginx'te servis edilemiyorsa (yok / kısmi kurulum) `404-riski`, kısmen servis edilebiliyorsa `intranet-filoda-kismi`, istek yoksa `istek-yok`, istek ya da intranet filosu ölçülemediyse kendi ölçülemedi hükmü; intranet Nginx'te tamsa hüküm yok. DNS kapsamı ölçülemediyse (uzun route'unun host'u okunmadı) sınıfı belirsiz ve passthrough'suz internet uygulaması da sessizce "aday değil" kalmaz: `dns-kapsami-olculemedi` alır ve kartın ölçülemedi sayısına girer. Neden sekmesinde sınıf cümlesi belirsiz satırda "hüküm verilmez" demez; yalnız sınıfa bağlı hükümlerin (yerleşim, beklenen filo) verilmediğini, S8'in sınıftan bağımsız olduğunu söyler. Ayrı `dns-sinif-belirsiz` (ölçülemedi) hükmü kaldırıldı: sınıfın bilinmemesi 404 riskini ölçülemez yapmaz. S8 kartında ayrı "sınıfı belirsiz" sayısı (`kirilim.sinifBelirsiz`; internet uygulaması sayısına karışmaz); kart sayısı ile `SORU_SUZGECI.s8` aynı predikat. Kapsamdaki internet uygulaması passthrough'suz da olsa adaydır. Kalıp namespace'ten de gelebilir (ayrı sayılır); kısa DNS geçmez; büyük/küçük harf duyarsız. Kalıp kurum ayarında: `nginx.spaEnvanter.dnsGecisKalibi` (varsayılan `-app-`; [docs/KURUM-AYARI.md](docs/KURUM-AYARI.md)). S8 kartında alt sayılar: kapsamdaki uygulama, namespace'ten eşleşen, geçmeyecek SPA, kapsam dışı (risk değil); satır ayrıntısının Route'lar sekmesinde host bazında "geçer / geçmez"; Neden cümlesi kapsamı söyler. Test: `spa-envanter-ozet` SO22-SO25, `spa-envanter-birlestir` EB12 (yeni; EB1 fixture'ında 404 örneğinin host'u kapsama alındı), EB13 (yeni), vitest OZ15 / OZ16 (yeni).
- Test: `spa-envanter-birlestir` EB10 / EB11 (yeni; ölçülemedi ≠ yok, keşif kapsamı), `spa-envanter-ozet` SO8-SO19 genişledi, vitest OZ8b / OZ12-OZ14c (yeni), `servis-envanter` SE9 ve `spa-rp` SR6 kısa DNS durumu.
- Test: `spa-envanter-birlestir` EB1-EB9 (yeni; Admin / Admin dışı kırpma, farklı networkDomain'le Admin dışı yanıtın birebir aynı kalması, fail-loud, önbellek ve tek hesap, 400 / 404, uzun biçim), `spa-envanter-ozet` SO11 / SO15 genişledi; vitest `spa-envanter-ozet` OZ1-OZ11 (yeni), `spa-envanter-yerlesim` SY1 / SY2 Özet varsayılanına güncellendi, SY5 yeni (bölüm adreste).

- **Servisler › Kural B ile Özet aynı yerleşim hükmünü verir (kullanıcı kararı 2026-12-01, seçenek a):** geçiş kipinde (`nginx.spaEnvanter.kuralKipi` = `gecis`, varsayılan) networkDomain ile uzun route sınıfı çelişen ("uyumsuz") satırın Kural B hükmü route sınıfıyla verilir; kalıcı kipte bugünkü gibi yalnız networkDomain. Sınıf tek kaynaktan (`spa-envanter-ozet.cjs` `sinifKarari`); route sınıfı SPA keşfinin `ag` alanı (Özet ile aynı girdi), Servisler ucu kural kipini yanıtta `kural` alanıyla taşır. Satırda küçük "uyumsuz: ND x / route y" işareti ve hükmün route'a (ya da kalıcı kipte networkDomain'e) göre verildiği yazar; Admin olmayana çelişki bilgisi gitmez. Route'a göre verilen ihlalin sebep kodu da route'a özgüdür (`kuralB-route-intranet`, `intranet-filo-route-internet`; ekran "uzun route sınıfı ..." der, ölçülen networkDomain'e ters düşen gerekçe yazmaz). Aynı hüküm için aynı girdi: Servisler ucu networkDomain'i Özet ile aynı kümeden okur (yalnız ARK cluster'ları, `ocp.platformKumeleri.ark`; eskiden tüm platformlar okunuyordu, ARK dışı kopya satır ya da TOP 50000 kesilmesi iki ekranı ayırabilirdi). Pratikte ND ile route uyuşmazlığı beklenmiyor: bu bir tutarlılık güvencesi, sayılar değişmemeli. Test: `servis-envanter` SE18 / SE19 (yeni; SE19 aynı girdiyle Özet yerleşimi ile Servisler hükmünü çaprazlar), SE20 (yeni; iki uç networkDomain'i aynı süzgeçle okur), SE7 / SE11 genişledi; vitest SV10 (yeni; route'a göre gerekçe metni).
- Test: `spa-envanter-ozet` SO24 / SO25 ve `spa-envanter-birlestir` EB13 sınıfı belirsiz DNS kapsamı kuralına (ve DNS kapsamı ölçülemedi + sınıf belirsiz / passthrough'suz internet durumuna) güncellendi; vitest OZ15 / OZ16 genişledi; `NginxSpaDiscovery` Ağ sayıları etiketleri testi (yeni; "host okunmadı" etiketi kilitli).

### Changed (SPA sınıflama kuralı, 2026-12-01; SAYILAR DEĞİŞİR)

- **networkDomain anahtarı yoksa uygulama artık internet sayılır** (eskiden intranet). Kural okuma anında uygulanır (`server/app-hub/network-domain.cjs`), veritabanındaki eski `etkin` değerine güvenilmez. Değer büyük/küçük harf duyarsız karşılaştırılır (`Internet` artık "bilinmeyen" değil); ham değer gösterilir. Etkisi:
  - App Hub networkDomain ucunda `yok` satırlarının etkin değeri `internet`. Bir PROD cluster'ında `yok`, ötekinde `internet` olan uygulama artık `farkli` değil; `yok` + `intranet` olan `farkli` olur.
  - Envanter › Servisler (Kural B): Glomo / Non-Glomo'da anahtarı olmayan uygulamanın "varsayılan intranet" ihlali kalkar; Intranet filosunda anahtarı olmayan uygulama `intranet-filo-varsayilan` ihlali olur.
  - Kural A: anahtarı olmayan PROD uygulamaları artık aday (dönüştürülmeli listesi büyür).
- **Kısa DNS route'ları (noktasız host) ağ sınıfına katılmaz.** Uygulamalar ekranının "Ağ" kolonu yalnız uzun route'lardan hesaplanır; kısa DNS ayrıca sayılır (`agSay.kisaDns`), özel alan adlı uzun route bilgi olarak sayılır (`agSay.ozel`). Yalnız kısa DNS route'u olan uygulamanın ağı `yok` ("uzun route yok"). Etkisi: uzun passthrough + kısa reencrypt route'u olan uygulama `karisik` değil `internet` olur; bu uygulamalar Intranet SPA aday listesinden düşer ve internet RP kontrolüne `internet` olarak girer.
- SPA Envanter Özeti için tek sınıflayıcı ve PROD Nginx hükümleri: `server/nginx-console/spa-envanter-ozet.cjs` (saf modül; ekran ayrı işte). Kural kipi kurum ayarında: `nginx.spaEnvanter.kuralKipi` = `gecis` (varsayılan) | `kalici` ([docs/KURUM-AYARI.md](docs/KURUM-AYARI.md) "Davranış ayarları"). networkDomain okuyucusu isteğe bağlı cluster süzgeci alır (önbellek anahtarı süzgeci içerir). Admin dışı okuma kapısına özet uçlarının yolu eklendi (`/spa-discovery/envanter/ozet`, `/ozet/uygulama`; sekme `spadiscovery`).
- Test: `spa-envanter-ozet` SO1-SO21 (yeni; SO3 Uygulamalar ağ kolonu, RP araması ve Intranet SPA aday listesinin kısa DNS kuralını uçtan sınar); `app-hub-network-domain` ND1 güncellendi, ND2b/ND3b yeni; `app-hub-filo` AF21 güncellendi, AF21c yeni; `servis-envanter` SE7/SE10 güncellendi, SE9b yeni; `admin-kapisi` AK2/AK8 özet uçlarını kapsar. Eski kurala dönüş mutasyonları (yok → intranet, kısa DNS'in yeniden sayılması, Kural A'nın `yok`'u atlaması, büyük/küçük harf, DB `etkin` alanının yeniden okunması, kural kipinin tersine çevrilmesi) her biri kırmızı.

### Changed (Nginx ARK SPA › Intranet SPA, 2026-12-01; iki sekme: Envanter + Intranet SPA Offload Geçişleri)

- Intranet SPA sayfası iki sekmeli: **Envanter** (varsayılan) ve **Intranet SPA Offload Geçişleri**. Envanter, 2026-11-27'de kaldırılan canlı Intranet SPA raporunu aynen geri getirir: ortam düğmeleri (varsayılan PROD), özet kutuları, Dynatrace / kurulum / beyan / değerlendirme / ekip süzgeçleri, arama, satır içi ekip beyanı ve açıklama, satır açılınca sunucu başına kurulum ayrıntısı, bantlar ve CSV. Geçişler sekmesi geçiş takvimi, set planı ve set ilerlemesidir; davranışı ve Admin yazma yetkisi değişmedi.
- Derin link: sekme adresten seçilir, `/ark-spa/intranet-spa?tab=gecisler` (Geçişler) ve `?tab=envanter`; `?sekme=` de okunur. Parametre yoksa ya da bilinmeyen bir değerse Envanter açılır. Sekme değişince adres `?tab=` ile güncellenir (geçmişe eklenmez, öteki parametreler korunur). Yalnız açık sekme çizilir.
- Paket kurulumu bölümü (yalnız Admin) kurulum durumuyla birlikte Envanter sekmesine, listenin altına taşındı.
- `GET /api/spa-report/intranet` geri geldi (önbellekli, `?fresh=1`; hata 502, ham mesaj sızmaz). Yetki `/intranet` altındaki öteki uçlarla aynı (`ArkIntranetSpa`). İstemci `arkSpaApi.intranet` ve `Intranet*` tipleri geri geldi.
- Test: `IntranetSpaEnvanter` IK1-IK5 (sekmeler, derin link, URL güncellemesi, paket kurulumunun yeri) ve IU1-IU9, IU-EK (eski envanter testleri), IU10 (rapor alınamadı, Yenile); takvim testleri `?tab=gecisler` ile girer, IT10 paket kurulumunun bu sekmede olmadığını sınar; `intranet` IS8 rapor ucunu yeniden uçtan okur, IS8b (önbellek, `?fresh=1`, 502); `arkSpaTakvim` AT5.

### Changed (Nginx Hub › SPA Uygulamaları › Envanter, 2026-11-30; Servisler ve Paketler Tutarlılık'tan taşındı)

- Tutarlılık'taki "Servisler" ve "Paketler" görünümleri SPA Uygulamaları altında yeni "Envanter" alt sekmesine taşındı (iç seçici: Servisler varsayılan, Paketler). Hesap, filolar, ölçülemedi/yok ayrımı, networkDomain kuralı ve Kural A/B değişmedi. Bölümün kaynağı (Nginx Hub dökümü, `nginx_console_fetch`) Envanter içinde ayrıca yazar.
- Tutarlılık sekmesinde yalnız Konfigürasyon karşılaştırması kalır; iç seçici kaldırıldı.
- Uçlar `/api/nginx-console/drift/paket` ve `/drift/servis` → `/api/nginx-console/spa-discovery/envanter/paket` ve `/spa-discovery/envanter/servis`; eski yollar kaldırıldı. Yetki artık `tab:nginx:spadiscovery` (SPA Uygulamaları): Tutarlılık'ı görüp SPA Uygulamaları'nı göremeyen bu veriyi görmez; yalnız eski `tab:nginx:spa` (Ortamlar) yetkisi olana Envanter gösterilmez. networkDomain ve Kural A Admin dışına yine kırpılarak gider.
- Test: `admin-kapisi` AK8 (yeni uçlar `spadiscovery`'ye bağlı, eski yollar Admin dışına 403, eski rota yok), `spa-envanter-yerlesim` SY1-SY4, `seen` ve `nginx-hub-access` yerleşim/yetki kilitleri; `paket-tutarlilik` PK1-PK6 ve `servis-envanter` SV1-SV9 yeni yerden render edilir, PK4 Tutarlılık'ta yalnız Konfigürasyon kaldığını kilitler.

### Removed (Nginx Hub › SPA › Kapsam, 2026-11-30; Production Taşımaları ve Glomo dışı paket kurulumu)

- "Production Taşımaları" katmanı tamamen kaldırıldı: Tanım oluştur, Eski tanımı kaldır, Geçiş takibi, Taramayı tazele ve tüm `/api/nginx-migration/*` uçları (`server/nginx-migration/`). Kapsam artık yalnız Internet / Intranet katmanlarını gösterir; ortam süzgeci her katmanda görünür. Alt sekme adı "Ortamlar ve Taşıma" yerine "Ortamlar".
- Glomo dışı SPA paket kurulumu kaldırıldı: `/api/denetim/nginx-migration/paket/*` uçları, `nonglomo` paket filosu, kurum ayarı `nginx.paketKurulumEk` ve okuyucusu (`uygulamaListesi`, `UYGULAMA_ALANLARI`, kayıttaki `gecersiz-uygulama` denetimi). Intranet SPA paket kurulumu (Ark SPA › Intranet SPA) aynen çalışır; kodu Glomo dışı filo eklenmeden önceki haline döndü.
- `GET /api/denetim/nginx-migration` ve PROD taşıma özeti (SPA › Ortamlar) kalır. Yalnız kaldırılan ekranı besleyen hesaplar çıktı: grup başına "Tüm location'lar" listesi (`group.locations`; location sayımı `totals.locations` aynen sürer) ve yol başına yük ölçümü (`paths[].traffic`; `loadMigration` artık `Nginx_Spa_Traffic` okumaz).
- Veri silinmedi: `nginx_migration_tracking` (in_use beyanı SPA Raporu'nda sürüyor) ve `portal_config_blobs` içindeki `nginx-prod-migration` satırı DB'de kalır. `nginx_migration_path_jobs` artık seed'de oluşturulmaz; DB'deki tablo DROP edilmez. `nginx_config_audit` kayıt açıklaması "Taramayı tazele"yi anmaz (birebir eski metinse güncellenir); günlük AWX zamanlaması aynen sürer.
- Test: silinen ekran / uç testleri kaldırıldı; `nginx-audit-page` kaldırma bekçisi, `KapsamOrtamSuzgeci` KS3, `nginx-migration-tum-location` sayım odaklı TL1-TL9, uygulama sahibi davranış testi (eski `nginx-migration-traffic` MT14) TL10 olarak taşındı; mutasyon hedefi `spa-paket-nonglomo` kaldırıldı, intranet için geçerli spec'leri yeni `spa-paket-intranet` hedefinde (5/5).

### Fixed (Ansible › SPA paket kurulumu, 2026-11-28; reload yarışı)

- Kurulum sonrası doğrulama reload'dan hemen sonra eski nginx worker'larına gidip `/ HTTP 404` alıyor ve kurulumu geri alıyordu (AWX job 3614133, 52/52). Doğrulama artık geçici kodları (`000`, `404`, `502`, `503`) 60 sn boyunca 2 sn arayla yeniden dener; başka kod hemen hatadır; süre dolarsa eskisi gibi geri alınır. Dış süre sınırına 2 × 60 sn eklendi.
- Test: `spa-package-install` SPI59 (yeniden deneme kaldırılınca kırmızı), SPI8 ve SPI19 yeni süre/mesaja uyarlandı.

### Fixed (Nginx Hub › Production Taşımaları, 2026-11-28; çok location'lı uygulamada tanım oluştur)

- Satırdaki "Tanım oluştur" her zaman uygulamanın ilk location'ını gönderiyordu; ilk location zaten tanımlıyken ikincisi hiç açılamıyor, iş tekrar tekrar ilkini oluşturuyordu. Artık ilk tanımsız location seçilir ve uygulama birden çok location'dan sunuluyorsa pencerede hangisinin oluşturulacağı seçilir (tanımlı olanlar işaretli).
- Test: `NginxProdMigrationEylemler` NM9 (eski davranışa dönüş mutasyonu kırmızı).

### Added (Application Hub › OCP taraması, 2026-11-28; networkDomain)

- Saatlik filo taraması (`app_hub_fleet.sh`) uygulamanın mount ettiği ConfigMap'teki `application.json` / `config.json`'dan yalnız `common.networkDomain` değerini okur (ham içerik sonuca ve loga yazılmaz; namespace başına ek oc çağrısı yok, tek `get configmap -A`). Portal `GET /api/app-hub/network-domain` (Admin + AppHub) uygulama başına `internet` / `intranet` / `yok` (varsayılan intranet) / `configmap_yok` / `okunamadi` / `belirsiz` / `farkli` (PROD cluster'lar arasında) / `olculmedi` (eski biçim) döner.
- Test: `app-hub-filo` AF20-AF21, `app-hub-network-domain` (ND1-ND4).

### Added (Ansible › SPA paket kurulumu, 2026-11-28; paket vekili)

- `spa_package_install` şablonuna isteğe bağlı `spi_https_proxy` (`http://<vekil>:<port>`, port zorunlu): doluysa yalnız paket HEAD ve indirmesi vekilden gider; `/config` çekimi ve doğrulama her zaman doğrudan. Boşsa paket de doğrudan; sunucudaki `*_proxy` / `no_proxy` ortam değişkenleri hiçbir isteği etkilemez. Glomo dışı Pendik sunucuları Artifactory'ye yalnız vekille çıkabiliyor (AWX job 3613959: 36/36 `curl rc=28`). Geçersiz değer (kimlik bilgisi, `https://`, portsuz, yol, metin olmayan) girdi kapısında reddedilir.
- Test: `spa-package-install` SPI52-SPI58, `spa-package-install-kosum` SK5.

### Added (Nginx Hub › Production Taşımaları, 2026-11-28; Glomo dışı paket kurulumuna elle ekleme)

- Kurum ayarı `nginx.paketKurulumEk` (`namespace/uygulama` listesi): eski sunucuların conf'unda adı değişmiş (ör. `-v0` yerine bugün `-v1`) ya da SPA ad kalıbına uymayan uygulamalar Glomo dışı paket kurulumuna doğrudan aday olarak eklenir; ekranda "elle eklendi" rozeti. Sürüm, `/config`, kısmi kurulum, taranmamış sunucu ve filo kapıları aynen geçerli; OpenShift'te PROD'da doğrulanamayan girdi kurulmaz (`elle-ekleme-ocp-yok`). Liste yalnız kurum ayarından okunur, istemciden gelmez; Admin > Kurum Ayarı geçersiz girdiyi kaydetmez (`gecersiz-uygulama`).
- Test: `paket-kurulum-nonglomo` NG15-NG25, `kurum-ayari-fark` KF10, `kurum-ayari-duzenle` KA16b, `IntranetPaketKurulum` PK9; mutasyon hedefi `spa-paket-nonglomo` 26/26.

### Added (Nginx Hub › Production Taşımaları, 2026-11-28; Glomo dışı paket kurulumu)

- Glomo dışı grupta yalnız Admin'e görünen "Paket kurulumu" bölümü: eski sunucularda olup yeni Glomo dışı sunucularda `/hysdeploy`, `/usr/nginx/applications` ve conf'u hiç olmayan uygulamanın OCP PROD'da koşan sürümü Artifactory'den çekilip kurulur (intranet zinciriyle aynı kod yolu, filo `nonglomo`). Kısmi kurulumun ya da `-prod` eksiz/ekli öbür yazımla kurulmuşun üzerine yazılmaz; taranmamış ya da 3 günden eski taramalı sunucu hedef değildir.
- Addan çıkarılan (route ve OpenShift envanterinde olmayan) hedefler, Application Hub OCP taramasında PROD ark cluster'ında aynı namespace'te o adla Deployment/Rollout ve `<ns>/<app>:<etiket>` imajıyla doğrulanırsa aday olur ("addan çıkarıldı · OpenShift'te doğrulandı"); doğrulanamayan ya da belirsiz olan aday değildir, sebebiyle listelenir.
- Güvenlik: uçlar yanıt önbelleğinden önce ve Admin kapısının arkasında; istemcinin gönderdiği sürüm/sunucu kullanılmaz; uygula plana bağlı; filoların planı birbirine geçmez; kalem sunucusu filonun izinli listesinde olmalı. Portal `spi_allowed_hosts` göndermez, AWX şablonundaki liste ikinci kapı olarak kalır.
- Test: `paket-kurulum-nonglomo` (NG1-NG14), `nginx-migration` perHostAlt, `NginxProdMigrationEylemler` NM8, `IntranetPaketKurulum` PK8; mutasyon hedefi `spa-paket-nonglomo` 16/16.

### Added (Server Hub › Bulgular, 2026-11-28; sunucu bazında retire)

- Yeni bulgu `SUNUCU_RETIRE_ADAYI` (alan **Sunucu**, uyarı). Makinenin kendisinin kapatılıp silinebileceği JBoss 7 ve IHS sunucularını gösterir: yalnız JBoss 7, yalnız IHS ya da ikisi birden. Koşullar:
  - JBoss 7 kurulum satırı var, CLI OK ya da domain kapalı. Tüm JVM'ler JBoss 7, kapalı, 7 gündür trafiksiz ve retire engeli yok; eşli vhost'lar IHS kuralıyla aynı ölçütte (tam log, 7 gün kapsam, tekrar eden istek ölçülmüş).
  - Uygulama Envanteri taze ve host taraması TAM; kullanımda EAR, taramada olmayan JVM'e bağlı EAR ya da yalnız komut satırından denetlenen root süreci yok.
  - Tüm IHS vhost'ları ölçülmüş (tam log, 7 gün kapsam, istek ve tekrar eden istek yok). Web katmanı ölçülmüş; üst katmandan bu sunucuya aktif ya da ölçülmemiş proxy yok (üst katman vhost'u da aynı ölçütle).
  - Tarama taze ve tam, süreç görünürlüğü FULL, web satırları yalnız IHS. IP envanteri ölçülmüş (birincil IP satırı var); birincil olmayan IP kullanılmıyor.
  - Tek bir koşul ölçülemediyse bulgu yazılmaz. Eylem önerilmez. Metin LB sağlık kontrolü sürüyorsa sayısını ve "JBoss / IHS dışı süreçler taranmaz" notunu taşır; katalog IHS ana sunucu (VirtualHost dışı) logunu ve süreç dökümünü elle kontrol listesine koyar.
- Bulgular'da hazır görünüm "Retire edilebilir sunucular (JBoss 7 / IHS)". Kodlar kapalıyken (varsayılan) kodla süzen hazır görünümler boş kalıyordu; süzgeç artık okunur ada çevrilir.
- Sunucu panelinde bulgunun altında "Sunucu retire kanıtı" (ürünler, kapalı JVM / boş vhost sayısı, LB sağlık kontrolü, ürüne göre kontrol listesi).
- Test: `sunucu-retire` (SR1-SR4h; her kapı kendi engel metniyle), `ui-v2` EK-6.13 DAVRANIŞ fikstürü, `retire-arayuz` RA11 hazır görünüm ve kanıt paneli.

### Fixed (Denetim › Uygulama Ortamları ekranı, 2026-11-28; PR-2 testlerinin bulduğu hata)

- Yenile başarısız olunca ekranın tamamı yalnız hata metniyle değişiyor, Yenile düğmesi ve kaynak seçimi de kayboluyordu; yeniden denemek için sayfayı yenilemek gerekiyordu. Hata artık ortak `LoadError` ile gösterilir: ne okunamadı, sunucunun iletisi ve "Tekrar dene".
- Test: `AppEnvs` (AU1-AU8). Düzeltmeden önce AU7b kırmızıydı.

### Fixed (Envanter › Custom SQL paneli, 2026-11-28; PR-2 testlerinin bulduğu hata)

- Kaydet, sil, canlıya at ve varsayılan yap sunucunun ret yanıtını yok sayıyordu. Kaydetme başarısız olsa da (geçersiz SQL, DB hatası) "Sorgu kaydedildi." yazıyor; silme başarısız olsa da sorgu listeden kalkıp "Sorgu silindi." yazıyordu. Canlıya at / varsayılan yap ise hiçbir şey demiyordu. Açılışta kayıtlı sorgular okunamazsa liste sessizce boş kalıyordu.
- Artık yerel liste yalnız sunucu onaylarsa değişir; başarısızlıkta sunucunun iletisi hata kutusunda gösterilir, girilen ad ve açıklama korunur.
- Test: `QueryPanel` (QP1-QP6). Düzeltmeden önce QP5 ve QP5b kırmızıydı.

### Fixed (kalite › ASCII kapısı, 2026-11-28; PR-2 testlerinin bulduğu iki hata)

- `npm run fix:ascii` yalnız `.cjs` / `.mjs` dosyalarını geziyordu. Node testleri `*.test.js` adına geçince `lint:ascii`'nin test dosyalarında bulduğu ihlalleri düzeltmiyor, "0 satır dönüştürüldü" diyordu. Dosya kümesi ve yorum / log bölümü tespiti artık iki betikte ortak (`scripts/ascii-kurali.cjs`); eskiden kopyaydı ve ayrışmıştı.
- Blok yorumunu kapatan satır `ascii-ok` taşırsa iki betik de yorumu açık sayıyordu. Sonraki koddaki Türkçe dizgi ihlal görünüyor, düzeltici "yorum DIŞINA taştı" deyip hiçbir şey yazmıyordu.
- Test: `ascii-kurali` (AK1-AK6); düzeltmeden önce AK2, AK4 ve AK5 kırmızıydı. `check-server`, `paket-duman` ve `kanca-kur` betikleri de ilk kez gerçek koşuyla sınanıyor.

### Fixed (Denetim › Uygulama Ortamları, 2026-11-28; PR-2 testlerinin bulduğu hata)

- `GET /api/denetim/app-envs` `source` parametresi olmadan çağrılınca (ya da boş verilince) kaynak anahtarı `'undefined'` oluyor ve uç 500 dönüyordu. `source=toString` gibi prototip adları da geçerli kaynak sayılıyor, sorgu tanımsız tabloya gidiyordu. Artık yalnız tanımlı kaynaklar (`mw`, `was`) kabul edilir, diğer her değer `mw`'ye düşer. Ekran parametreyi hep gönderdiği için kullanıcıya yansımamıştı.
- Test: `uygulama-ortamlari` (AE1-AE7) ve `nginx-location-detayi` (NL1-NL6). Düzeltmeden önce AE6 kırmızıydı.

### Fixed (LogX › OCP periyodik besleme, 2026-11-27; PR-2 testlerinin bulduğu hata)

- Periyodik besleme her bastion grubu için bir teknik istek satırı açıp tur sonunda siliyor. Satırın girdisini yazan adım (`updateRequest`) silmeyi yapan bloğun dışındaydı; bu adım düşerse satır silinmeden kalıyor ve her turda bir tane birikerek Admin istek listesini dolduruyordu. Artık satır oluştuktan sonraki her adım silmenin güvencesinde. Test: `ocp-sync-tur` OS3.

### Fixed (Admin › DB tam yedeği, 2026-11-27; PR-2 testlerinin bulduğu hata)

- **Aynı anda iki yedek:** "Şimdi Çalıştır"a iki hızlı tıklama (ya da zamanlayıcıyla çakışan elle çalıştırma) iki tam yedeği birden başlatıyordu. Durum havuz bağlantısı beklenene kadar `running` olmuyordu; "zaten çalışıyor" koruması ve ucun 409 yanıtı bu arada etkisizdi. Aynı saniyeye düşen iki akış aynı CSV dosyasına yazıyordu. Durum artık bağlantı beklenmeden önce `running`.
- **Havuz istisnası:** bağlantı istisnayla düşerse durum `error` olur ve "Portal DB bağlantısı yok." yazar, `running`'de takılı kalmaz. Zamanlayıcı eskisi gibi sonraki tikte yeniden dener.
- Test: `tam-yedek` (DY1-DY8). Düzeltmeden önce DY3, DY4 ve DY7 kırmızıydı.

### Fixed (AI Analist › Splunk aracı, 2026-11-27; PR-2 testlerinin bulduğu hata)

- `portal_splunk_search` aramayı en çok 60 dakikayla yapıyor, başlığa ise istenen pencereyi yazıyordu ("son 500 dk"). AI, 60 dakikalık sonucu 500 dakikalık sanıp yanlış sonuç çıkarıyordu. Artık başlıkta aranan pencere yazıyor (1-60 dk, varsayılan 15). Negatif değer istemciye de 1 olarak gidiyor. Test: `portal-araclari` AT7.

### Fixed (LogX › indirme bağlantısı, 2026-11-27; PR-2 testlerinin bulduğu hata)

- Toplama / aktarım işi arşiv ürettiği halde hiçbir arşiv için indirme bağlantısı üretilemezse (ör. disk dolu) istek yine "hazır" yapılıyordu. Sihirbaz "indirilecek arşiv bulunamadı (temizlenmiş olabilir)" diyor, gerçek sebep yalnız denetim kaydında kalıyordu. Artık istek başarısız olur ve kullanıcı "Arşiv hazırlandı ama indirme bağlantısı üretilemedi" mesajını görür. Bir arşivin bağlantısı üretildiyse ya da eş zamanlı ikinci yoklama arşivleri önceden bağlantılı bulduysa istek hazır kalır.

### Fixed (üst üste pencerelerde ESC, ikinci adım, 2026-11-28)

- #354 ESC dinleyicisini çizimden önceye aldı, ama dinleyicinin çağırdığı kapatma işlevini tutan ref hâlâ çizimden sonra tazeleniyordu. Bileşen yeniden kurulmadan yalnız açılıp kapanan bir katmanda ilk karedeki ESC, bir önceki çizimin işlevini çağırıyor ve katman kapanmıyordu. Retirement kayıt penceresinde onay katmanı buna örnek; CI'da RE8 bu yüzden yeniden kırıldı (#348).
- `useEscIleKapat` ve `Modal`'ın ref'i de artık layout efektinde, kayıttan önce tazeleniyor. Test: `katman-esc-ilk-kare` EK4 / EK5. Her dosyanın eski hali kendi testini kırmızı yapıyor.

### Fixed (LogX › OpenShift sihirbazı, 2026-11-27; PR-2 testlerinin bulduğu üç hata)

- Kayıtlı namespace listesinden "Geri" cluster seçimine dönmüyordu. İstemci yalnız listeyi temizliyordu, istekte seçili cluster'lar duruyordu; adım "Namespace listesi hazırlanıyor…"a düşüyor ve hiçbir şey başlamadığı için kullanıcı sonsuz bir bekleme ekranında kalıyordu. Artık geri dönüş sunucuda geri sarılır.
- Cluster seçimine dönüp aynı cluster'ları yeniden seçen kullanıcıda namespace listesi bir daha hazırlanmıyordu (tekrar tetikleme koruması aynı anahtarı görüyordu). Koruma geri dönüşte sıfırlanır.
- Bir uygulama taraması yapıldıktan sonra "Geri" ve "sepete ekle" uygulama ekranından çıkmıyordu; kullanıcı başka namespace seçemiyordu. Sayfa yenilenince taranan namespace'e dönülmesi için konan geri düşüş, kullanıcı açıkça geri döndüğünde de çalışıyordu. Artık yalnız henüz seçim yapılmamışken çalışır.

### Fixed (Denetim › Init / Deployment script sapması, 2026-11-27; PR-2 testlerinin bulduğu hata)

- Veri okunamayınca ekranın tamamı tek bir hata kutusuna dönüyordu; kök seçimi ve "Yenile" de kayboluyordu. Okunamayan bir köke (ör. `/vhosting8`) geçen kullanıcı sayfayı yenilemeden önceki köke dönemiyordu. Artık araç çubuğu yerinde kalır; özet ve tabloların yerine "okunamadı" ve sebebi gösterilir ("Tekrar dene"). Önceki kökün verisi yeni kökün altında gösterilmez.

### Fixed (Otomasyon › servis formu, 2026-11-27; PR-2 testlerinin bulduğu iki hata)

- İş geçmişi penceresi, geçmiş okunamayınca ("ok: false" yanıtı ya da düşen istek) "Son 30 günde iş yok." diyordu; düşen istek ayrıca yakalanmıyordu. Artık "okunamadı" ve sebebi gösterilir, yeniden denenebilir.
- "Formu Temizle" dokunulmamış formda da açık gelebiliyordu. Şablonun varsayılan değeri ya da AWX'in kapalı çalışma zamanı seçeneklerindeki mevcut değer (ör. verbosity 1, job type check) "doldurulmuş" sayılıyordu; basınca aynı değerler geri geliyor, ekranda hiçbir şey değişmiyordu. Düğme artık yalnız form açılıştakinden farklıysa açık.

### Fixed (Nginx Hub › Konfigürasyon, 2026-11-27; PR-2 testlerinin bulduğu beş hata)

- Dashboard, Instances, Kullanılmayan, Tutarlılık ve CIS'ten "Konfigürasyon'da aç" sunucuyu seçmiyordu; sekme boş açılıyordu. 2026-11-14'teki lint düzeltmesinde `useEffect` "önceki değer" kalıbına çevrilmiş, kalıp yalnız değişimi yakalıyor, ilk açılışı yakalamıyordu. Gelen sunucu artık ilk değer.
- Sunucu ağacı okunamazsa ekranda önceki sunucunun ağacı kalıyor, tıklanan dosya yeni sunucudan isteniyordu. Artık ağaç boşalır; "okunamadı" ayrı gösterilir ve yeniden denenebilir.
- Sürüm geçmişi okunamayınca "Henüz kayıt yok" yazıyordu. Geçmiş ucu "Değişiklikler" sekmesine bağlı; o sekmesi kapalı kullanıcı 403 alıyordu. Ağ hatasında da ekran yükleniyor'da kalıyordu. Artık "okunamadı" ve sebebi gösterilir, yeniden denenebilir.
- "Diğer sunucularda" karşılaştırması okunamazsa düğme hiçbir şey yapmıyordu; artık hata bildirilir.
- Salt okunur kullanıcı ağaç panelinde "Yenile" görüyordu; sunucu `/refresh`'i Admin dışına 403 ile kapattığı için her seferinde reddediliyordu. Düğme artık yalnız Admin'de; sol paneldeki döküm araçlarıyla aynı.

### Fixed (üst üste pencerelerde ESC, 2026-11-27)

- Bir pencerenin içinden açılan onay katmanı ya da ikinci pencere, ESC dinleyicisini çizildikten sonra kaydediyordu (`useEffect`). Açıldığı ilk karelerde basılan ESC alttaki pencereyi kapatıyordu: kullanıcı onayı kapatmak isterken bütün kayıt penceresini kaybediyordu. CI'da Retirement RE8 testi yük altında tam bu araya düşüp `main`'i kırmızı yaptı.
- `useEscIleKapat` (`common/pencereKlavye.ts`) ve `Modal` yığına ve klavyeye artık layout efektinde, çizimden önce giriyor. Test: `katman-esc-ilk-kare` (EK1-EK3; ESC'yi yeni katmanın ilk karesinde basar; her düzeltme geri alınınca kendi testi kırmızı).

### Changed (Intranet SPA: geçiş takvimi, 2026-11-27)

- Intranet SPA sayfası (`/ark-spa/intranet-spa`) yalnız geçiş takvimini gösteriyor: `set`, `gecis_tarihi`, `sira`, `ekip`, `ekip_eposta`, `namespace`, `uygulama`, `route_adresleri`, `dynatrace_durumu`, `dynatrace_istek`, `aciklama`, bu sırayla (Pilot, Set 1..N; set içinde sıra). Süzgeç: set, ekip, metin; CSV aynı 11 sütun. Kaldırılan bölümler: ekip beyanı, değerlendirme, özet kutuları, intranet sunucu kurulumu ve ayrıntı satırı. Paket kurulumu bölümü (`IntranetPaketKurulum`, yalnız Admin) takvim listesinin altında kalıyor (kullanıcı kararı: zincir geri kondu).
- Takvim Portal DB'de (`intranet_spa_takvim`, anahtar set + namespace + uygulama; `server/spa-report/intranet-takvim.cjs`). Her uygulama DC başına bir satırdır: önce bir DC'nin setlerinde, sonra diğer DC'nin setlerinde geçer (aynı uygulama farklı setlerde yer alır, aynı sette iki kez yer alamaz). Satır anahtarı, tek satır düzeltme, açıklama, takvimde yok, canlı eşleşme ve önizleme farkı (yeni / çıkacak / tarihi değişen / elle düzeltme kaybı) bu anahtarla. Admin CSV yükler: sunucuda önizleme (set özeti, mevcut takvime göre fark, satır hataları, uyarılar), onayla mevcut takvimin yerine geçer (set planını silmez); hatalı dosya reddedilir. Aynı uygulamanın aynı DC'de iki sette olması satır hatası değil uyarıdır (DC set planından; plan yoksa denetlenmez); set planı tarihinden farklı satırlar ve planda olmayan setler de uyarı olarak sayılır. Admin tek uygulamanın geçiş tarihini düzeltir; satır sürümüyle 409 kilidi, her değişiklik `auditPortal`'a yazılır. Elle düzeltme kaybı yalnız tek satır düzeltmesini sayar (`elle_tarih`; set tarihi yayılımı ve yükleme işareti kaldırır, `guncelleyen` yalnız son değiştirendir). Admin olmayan salt okur: takvim ve set planı yazımı sunucuda Admin'e kapalı. Açıklama kutusu yalnız Admin'e görünür; bu bir ekran tercihidir, yetki sınırı değil: not mevcut beyan ucundan (`PUT /api/spa-report/intranet/declare`) gider ve o uç SPA Raporu ile aynı kuralla sayfayı gören herkese açıktır (değiştirilmedi).
- Set planı (`intranet_spa_set_plani`, `server/spa-report/intranet-set-plani.cjs`): set başına geçiş tarihi, DC, eski / yeni IP (IPv4 doğrulanır, boş olabilir). Admin "Set ilerlemesi" satırından düzenler (`PUT /api/spa-report/intranet/takvim/set`) ya da CSV yükler (`set;gecis_tarihi;dc;eski_ip;yeni_ip`, tarih "gg.aa.yyyy GünAdı"; önizle → onayla). Setin tarihi değişince o setteki uygulamaların tarihi de aynı transaction'da değişir (önce "Set N: X uygulamanın geçiş tarihi … olacak" onayı; setin her satırının sürümü denetlenir); set toplu tarihin tek yolu budur. Plan yüklemesi planın yerine geçer, takvimi silmez; tarihi değişen setlerin uygulama satırlarını taşır ve önizlemede set başına kaç uygulamanın (elle düzeltilmiş olanlar dahil) değişeceğini söyler. Aynı uygulamanın aynı DC'de birden fazla sette olması plan önizlemesinde ve set düzeltmesinin yanıtında da DC başına özetle uyarılır (yazımı engellemez; DC kırpılmış, harf duyarsız). Plan satırı sürümü ve plan + takvim yükleme kilidi (409), audit `intranet_spa_set_plani_duzelt` / `intranet_spa_set_plani_yukle` (yüklemede değişen, yeni ve kalkan setlerin eski ve yeni değerleri). GET takvim yanıtı planı da taşır.
- "Set ilerlemesi" tablosu (uygulama listesinin üstünde; set kartlarının yerine tek set görünümü): DC başına grup (plan sırasıyla), Set | Tarih | DC | Eski IP | Yeni IP | Uygulama | Setin payı | Toplam geçmiş olacak | Toplamın yüzdesi | Durum. Uygulama sayısı, pay ve yüzde sabit değil, DC'deki takvim satırlarından hesaplanır; setin payı kullanıcının tablosundaki gibi oran, üç ondalık (0,156; `utils/datetime.ts` `fmtOran`), toplamın yüzdesi bir ondalık (%17,5; `fmtYuzde`), Türkçe virgül. DC grubu kırpılmış ve harf duyarsız (sunucunun aynı DC uyarısıyla aynı kural). Durum bugüne göre (`PORTAL_TZ`, `portalGunu`): Geçti / Bugün / Planlı; setin uygulamaları farklı tarihteyse "N uygulama farklı tarihte". Plansız set "plan yok" ve "DC belirtilmemiş" altında, uygulaması 0 olan plan seti de görünür. Satıra tıklamak set süzgecini açar / kapatır; tablo CSV indirilir (formülsüz).
- Yükleme doğrulaması: yalnız başlıklı dosya (planı silerdi), UTF-8 olmayan dosya (Excel cp1254 kaydı), tekrar eden başlık, Kubernetes adı olmayan namespace / uygulama ve gün adı tarihe uymayan satır reddedilir. Metin sınırı 600 000 karakter (gövde global 2 MB ayrıştırıcıya sığar; takvime özel ayrıştırıcı gereksizdi, kaldırıldı).
- Kilit: yükleme yeni satırları eski planın en büyük sürümü + 1 ile yazar (yeniden yüklemeden sonra eski ekranın sürümü tutmaz) ve yükleme kilidi sürüm toplamını içerir (önizlemeden sonra yapılan tarih düzeltmesi yüklemeyi 409 yapar; önizleme kaybolacak elle düzeltmeleri sayar). Tek satır düzeltmede okuma ve yazım tek transaction'da satır kilidiyle.
- CSV indirmede =, +, -, @ ile başlayan hücre etkisizleştirilir (formül enjeksiyonu).
- Repo hijyeni bekçisi (`scripts/repo-hijyeni.cjs`) üretilen `kalite/teslim.json`'u referans saymıyor: imza her izlenen dosyanın yolunu taşıdığı için her modül "anılmış" sayılıyor, ölü kod kuralı hiç tetiklenmiyordu. RH2 mutasyonla sınandı.
- Alan önceliği: uygulama canlı Intranet SPA raporunda eşleşirse route canlıdan, Dynatrace yalnız ölçüm varsa canlıdan, açıklama uygulama notundan (boşsa listeden); ekip / e-posta listeden (sıra set içindeki ekip sırası; listede boşsa canlıdan); eşleşmezse hepsi listeden. Takvimde olmayan canlı PROD uygulamaları ayrı sayılır. İstemcisi kalmayan `GET /api/spa-report/intranet` ucu kaldırıldı; `loadIntranet` (kurulum hesabı dahil) takvim, paket kurulumu ve Nginx Hub › Kapsam & Taşıma için aynen kalır.
- Paket kurulumu zinciri (ekran, sunucu ucu, AWX playbook'u, `arkSpaApi` paket uçları) değişmedi; sayfa testi bölümün bağlı olduğunu sınar (IT10).

### Fixed (Denetim › Nginx PROD taşıması, 2026-11-27; PR-2 testlerinin bulduğu hata)

- Toplu geçiş takibinde bazı uygulamalar yazılamadığında (kısmi başarı) pencere yine kapanıyordu; yazılamayanların listesi ve sebebi hiç görünmüyor, kullanıcı hepsinin yazıldığını sanıyordu. Artık pencere yalnız tam başarıda kapanır ve seçim o zaman temizlenir; yazılan satırlar yine hemen tabloya işlenir.

### Fixed (main kirmizi: Kurum Ayari testleri, 2026-11-27)

- PR'sız `5f222cb5` (Admin › Kurum Ayarı) `main`'i iki yerden kırmızı yaptı. Düzeltme yalnız testte; üretim kodu değişmedi.
  - **CI'da (TY1):** yeni uç testi sunucuyu host'suz `listen(0)` ile açıyordu (macOS'ta aralıklı yanlış süreç). Sunucu artık `127.0.0.1`'e bağlanıyor.
  - **Yerel kapıda (K8, macOS):** fikstürün geçici dizini çözülmemiş yoldu. `os.tmpdir()` macOS'ta `/var` → `/private/var` sembolik bağı; modül dosyayı `realpath` ile çözdüğü için yol karşılaştıran sahteler hiç tetiklenmiyor, KA12 / KA19 / KA23 düşüyordu. Linux CI bunu görmez. Fikstür dizinleri artık gerçek yol.

### Added (Admin › Kurum Ayarı, 2026-11-27; PR'sız `5f222cb5`, bu girdi sonradan)

- `KURUM_AYAR_DOSYASI` Portal'dan düzenlenir (yalnız Admin): bölüm ya da tüm dosya, kaydetmeden önce zorunlu fark ön izlemesi, son 30 yedekten geri dönüş.
- Uç `/api/admin/kurum-ayari`:
  - sha kilidi (409);
  - atomik yazma;
  - 0700 / 0600 yedek;
  - silme onayı (428);
  - geçersiz sunucu adı reddi;
  - boyut ve derinlik sınırı, kullanıcı başına yazma sınırı;
  - repo içindeki dosyaya yazmaz;
  - denetim kaydı (anahtar yolları, değer yok).
- Belge: [docs/KURUM-AYARI.md](docs/KURUM-AYARI.md).

### Security (kurum ic adi: LDAP DN korlugu, 2026-11-26)

- K17 kurum alan adını LDAP DN biçiminde (`DC=<ad>,DC=com,DC=tr`) görmüyordu: noktalı desen bileşenlere bölünmüş adı yakalamıyor, kurum adı da `,DC=` ayırıcısı yüzünden bileşik sayılmıyordu. Bu yüzden kurumun AD alan adı yedi dosyada duruyordu: üretim LDAP servis hesabı ve grup DN'leri (`server/ansible/NEEDS.md`), iki ekran örneği (`TabAccessPanel`, ortam değişkenleri) ve dört test. Bekçi iki biçimi de yakalıyor (mutasyonla sınandı); geçişler kurgusal `DC=ornek,DC=invalid`'e çevrildi. Değerler git geçmişinde duruyor; geçmişin yeniden yazımı ayrı (onay bekliyor).

### Changed (kalite: kapsam esik merdiveni, PR-2, 2026-11-26)

- Kapsam eşikleri sıkılaştı: yerel satır kapsamı (K9) %80 → %85, Sonar kapsam koşulu (K13 / K15) %75 → %78. #329-#333'ün davranış testleri sonrası main: yerel satır %86,6, dal %71,9; kurumsal Sonar kapsamı 81,4 (K13 80,6). Taban (`server/__tests__/kalite-kapilari.test.js`) aynı değerlere çekildi; eşikler yalnız sıkılaşır.
- Yeni davranış testleri (PR-2b..2f): AWX runner Self Service / Smart / OCO / AWX sunucu uçları gerçek `initAnsibleRunner` ile koşuyor (önceki "handler'ı kaynaktan çıkar" testleri kapsam saymıyordu); Retirement, ScaleX, envanter, DB kurulum / bakım, Nginx CIS / Audit uçları; ekranlar: AI Analist, Nginx Audit / API / CIS / kullanılmayan dosyalar / sunucu sayfası, Crypto Hub işlemleri ve ön onay, Telnet ve OpsX sihirbazları, Ansible, Admin › ScaleX, Self Servis taşıma detayı ve pencereleri.
- SPA paket kurulumu aday satırı `memo`: seçimde yalnız değişen satır çiziliyor (52 satırlık tabloda 50 tık 0,7 sn → 0,135 sn; davranış aynı).

### Fixed (yerel kapi kararliligi, 2026-11-24)

- Yerel HTTP testleri sunucuyu `127.0.0.1`'e bağlıyor ve `listening`'i bekliyor (29 dosya). `listen(0)` çift yığın `::` dinliyordu; macOS'ta aynı port `127.0.0.1`'de başka bir süreçte açıksa istek o sürece gidiyor, BN3 / AH14 aralıklı düşüyor ve kapı yeniden koşturuluyordu. Bekçi TY1/TY2 host'suz `listen(0)`'ı yasaklar.

### Fixed (PR'siz commit'lerin incelemesi, PR-R, 2026-11-24: Intranet SPA paket kurulumu)

- Dış süre sınırı betiğin iç bütçesinden kısaydı; dolarsa bash adım bitmeden trap'i çalıştırmıyor, KILL ile geri alma yapılmadan PROD Nginx'te yarım kurulum kalıyordu. Sınır artık iç bütçeden türetiliyor; adımlar arka planda + `wait` ile koşuyor, TERM/INT'te adım durup geri alınıyor; SIGPIPE/SIGHUP yok sayılıyor (okuyan taraf gidince kurulum yarım kalmıyor).
- Tek sunucuda temizlik sırasında bağlantı koparsa sonuç hiç yayınlanmıyordu (kurulum başarılı olsa da); girdi kapısı düşünce de. Artık iki durumda da yayınlanıyor (`cleanup_errors`, `error`), Portal kapı hatasının sebebini gösteriyor.
- Paket indirmede boyut sınırı Content-Length'siz yanıtta da uygulanıyor; paket adresinde kimlik bilgisi (`@`) reddediliyor; `-v` çıktısı komut / ortam yerine temiz özetten basılıyor.

### Changed (kalite: kopya %1, kapsam ölçümü kurumla aynı; PR-2 ilk dilim, 2026-11-24)

- Kapsam raporu (`kalite/kapsam/lcov.info`) kurumsal Sonar'ın kaynak saydığı her kod dosyasını taşıyor: `scripts/` ve `__tests__` yardımcıları da (kurum yalnız `*.test.js` / `*.test.tsx`'i test sayar). Önceden kurum testlerin çalıştırdığı ~12 bin satırı %0 sayıyordu. Sunucu tip denetimi `shared/` ve `scripts/`'i de kapsıyor.
- Kopya (Sonar CPD) kurumsal taramada %1,9'dan %1'in altına indi: davranış değişmeden ortak modüllere taşındı. Toplu Auto-Start / Restart çekirdeği (`server/server-hub/toplu-cekirdek.cjs`) ve sekmeleri; OpsX sonuç / iş açılış / pod hedefi / Legacy keşif uçları ve OpsX-Telnet-FileX katalog uçları; Telnet / FileX / OpsX sihirbaz adımları; Retirement ve Yük Testi iş çıktısı görüntüleyicisi; AWX runner bayt kapısı ve şablon listesi; iş kaydı (`server/ansible/is-kaydi.cjs`); 5xx yanıtı (`hataYanitlayici`); halka grafik; Crypto Hub test düzenekleri.
- Kaynak metnine bakan güvenlik bekçileri taşınan kuralları yeni yerlerinde ve modüllerin onları çağırdığını arıyor; her biri mutasyonla sınandı.

### Fixed (PR'siz commit'lerin incelemesi, PR-R, 2026-11-23: Nginx)

- Nginx Hub › Tutarlılık › Paketler: symlink içeriği özete ve parmak izine girmiyordu; farklı kütüphanelere giden aynı adlı bağ iki sunucuyu "eşit" gösteriyordu. Bağ artık izleniyor (kullanıcı kararı); kırık bağ, döngü, girdi sınırı ve `find` zaman aşımı `okunamadi`; bağsız uygulamada iz ve önbellek değişmez. Fetch parmak izi bağları da kapsıyor; parmak izi ve döküm görevlerinin Ansible zaman aşımı var (asılan tek sunucu tüm dökümü bekletmez).
- Yük Testi ön kontrol: hidepid altında master 0 kanıt sayılıyordu; çalışan nginx pid dosyasını görünmeyen bir yola yazıyorsa hedef "nginx'siz" ölçülürdü. Artık belirlenemedi (`-`), README'deki fail-closed sözüyle uyumlu; hidepid=1 (pid 1 görünür ama okunamaz) de yakalanıyor.

### Changed (PR'siz commit'lerin incelemesi, PR-R, 2026-11-23: EAR kullanım kanıtı)

- EAR Temizliği: izin yüzünden okunamayan **uygulama hesabı** süreci (uid ≥ `UID_MIN`; ya da sahibi ayrılmamış okunamayan, eski tarama) artık "kullanılmıyor" sayılmıyor; silme reddediliyor (kullanıcı kararı). Tarayıcı `was` ile koşar ve başka kullanıcının `cwd` / `fd`'sini göremez; o süreç dizini kullanıyor olabilir. Tarayıcı okunamayanları `/proc/<pid>/status` Uid'ine göre ayırır (`okunamayan_diger`); root, sistem hesapları ve taramanın kendi oturum zinciri (Ansible sshd) uyarı olarak kalır. Eski taramalar yeniden taranana kadar okunamayan süreç varsa silme kapalıdır.
- EAR envanter taraması: kesin zaman aşımı yumuşak bütçeden ve bağlantı örneklerinin uykusundan geniş; kullanım ölçümü bütçenin dışında koştuğu için büyük `ear_sure`'de görev zaman aşımına düşüyordu. Görev zaman aşımı artık `ZAMAN_ASIMI` yazıyor (eskiden rescue `HATA` yazıyordu; 2.16 ve 2.21 iletileri).

### Fixed (PR'siz commit'lerin incelemesi, PR-R, 2026-11-22: Application Hub saatlik filo taramasi)

- Paylaşılan dizine yazılamayan tarama "ok / written" yayınlanıyor ve iş yeşil bitiyordu (copy eylemi modül düşse de `checksum` ekliyordu). Artık `written:false`, sebep metni, cluster `ok` değil; hiçbir cluster yazılamazsa iş FAILED.
- OCP parolası Ansible `environment:` ile uzak komut satırına ve `-vvv` AWX çıktısına gidiyordu; artık 0700 koşu dizininde tek seferlik 0600 dosyayla gidiyor, betik okuyup siliyor (`stdin:` değil: ansible-core 2.16 onu async iş dosyasına düz yazar). Kubeconfig betiğin 0700 iş dizininde, koşu dizini `tempfile` ile açılıyor (tahmin edilebilir `/tmp` yolları kalktı; güvensiz dizin ya da parola dosyası reddediliyor).
- Bastion'da geçici dosya silinemeyince ya da yazıcı ulaşılamayınca sonuç artık yine yayınlanıyor (`cleanup_errors`, "writer host unreachable"); yazma anında ulaşılamayan yazıcı `written:true` sayılmıyor.
- Ulaşılamayan bastion "oc binary is missing" yerine "bastion unreachable" raporlanıyor; `terminal_host`'u boş / `null` cluster'lar ilk bastion'da taranıyor (önceden hiç taranmıyordu); giriş kapısı düşünce de sonuç yayınlanıyor ve Portal koşuyu sebebiyle HATA yazıyor.
- Tarama yükü yazma döngüsünde yeniden gömülmüyor (denetleyici belleği); `until: fleet_wait is finished` (2.16 DEPRECATION uyarısı); README'deki süre varsayılanı düzeltildi (1800 sn).

### Fixed (main kırmızı, 2026-11-23)

- Nginx Hub SPA keşfi ekran testi (gidiş-dönüş) `main`'de kırmızıydı: PR'sız `bd14d224` / `c58f4b4d` sunucu satırına yalnız sunucu içi `routeDetay` alanını ekledi ve gövdeden sildi; test tam satırın her alanını ekranda bekliyordu. Sunucu içi alanlar artık tek sabitte (`YANIT_SUNUCU_ICI`); gövde kurulumu ve test oradan okur, test bu alanların gövdeye sızmadığını da sınar.

### Fixed (PR'siz commit'lerin incelemesi, PR-R, 2026-11-22)

- Server Hub EAR Temizliği: Production / ortamı bilinmeyen sunucuda silme artık yalnız açık bir OCO değişiklik penceresinde (tekli ve toplu silmede OCO numarası; kuyrukta bekleyen iş açılmadan önce pencere yeniden denetlenir, kapanmışsa kayıt sebebiyle iptal; OCO okunamazsa silme yok). Kullanıcı kararı; ScaleX gibi diğer yıkıcı üretim işlemleriyle aynı kapı.
- Server Hub host XML ile auto-start kapatma (tekli): Production onayı yalnız ekrandaydı; doğrudan API çağrısı prod host XML'ini onaysız değiştirebiliyordu. Sunucu artık `prodOnay` ister (toplu yolla aynı kural, `400 prod_onay`).

### Added

- K17 kurum iç adı (`scripts/ic-ad-bekcisi.cjs`; commit öncesi, commit mesajı, push öncesi, CI tüm ağaç + aralıktaki mesajlar): kurum önekli sunucu adı ve kalıbı, `.com.tr` alan adı (kaçışlı biçim dahil), kurum adı (sözcük özetleri) ve bilinen kurum iç ağı adresi (ağ özetleri) repoya giremez; ad ya da ağ listesi repoda değil, bulunan değer yazdırılmaz (testi `server/__tests__/ic-ad-bekcisi.test.js`, mutasyonla sınandı).
- Kurum ayarı `KURUM_AYAR_DOSYASI` (`server/util/kurum-ayari.cjs`, biçimi `deploy/kurum-ayari.ornek.json`): nginx filosu, göç grupları, API kümeleri, RVP, OCP kümeleri ve tohumu, Crypto Hub kiracı altyapısı, OpsX ve self servis kurum değerleri koddan çıktı. Dosya yok ya da bozuksa ilgili bölüm boş döner ve ekranda uyarı çıkar; örnek değere düşülmez.
- Playbook kurum değerleri AWX template Variables'ta (`portal_yazici_host`, `portal_envanter_sql_sunucusu`, `portal_edu_hostlari`; pod silme postası `mail_vars.yml`): varsayılan yok, tanımsızsa iş açıkça durur ve sonuç yine yayınlanır (`docs/AWX-KOPYALAMA-HARITASI.md` "Kurum değerleri"; gerçek Ansible bekçisi `server/ansible/__tests__/kurum-degiskenleri-kosum.test.js`, core 2.21 ve 2.16).
- K16 `main` geçmişi (`scripts/gecmis-denetim.cjs`, CI `verify`): `main`'e giden her first-parent commit birleşmiş bir PR'dan gelmeli, konu satırı 8–120 karakter; `commit-msg` kancası konu kuralını aynı yerden okur (bekçi GD1-GD5).
- K15 kurum kural profili: "Portal Kurumsal" her dilde `kalite/kurumsal-sonar.json` `profil`den kurulur (kurumsal iş #52 bulguları + Sonar way bug / zafiyet / hotspot); K15 inceleme kaydı uygulamaz, inceleme bekleyen hotspot mutlak 0 (bekçi KK14). K13 / K15 kapısında kod kokusu mutlak (0).
- ESLint'te kurumun Sonar kuralları (`eslint-plugin-sonarjs`, `KURUM_JS` / `KURUM_TS`); kurumsal iş #52'nin 1597 kod kokusu ve HTML yorum bulgusu kapandı (bekçi KK13: kurumun HTML "yorumlanmış kod" sezgisi).
- `scripts/arac-yolu.cjs`: geliştirme betiklerinin çalıştırdığı dış araçlar (git, npm, npx, docker, zip, gitleaks, cygpath) PATH'te aranmaz; yalnız sabit sistem dizinlerinden ve Node'un kurulum dizininden mutlak yolla çalışır (Sonar S4036; bekçi AY1-AY3).
- Kurumsal Sonar taklidi (K15): CI `sonar` işi, kurumun sınıflandırmasıyla (`kalite/kurumsal-sonar.json`) ayrı bir projeye de tarar ve aynı kapıyı uygular (`node scripts/sonar-kapi.cjs --ci --kurumsal`, bekçi KK12).
- Kurumsal teslim imzası `kalite/teslim.json` (`scripts/teslim.cjs`, `.github/workflows/teslim-imzasi.yml`): main'deki her dosyanın git blob sha'sı, her main push'undan sonra tazelenir. `kurumsal:derle`'nin ilk adımı kodu bununla karşılaştırır ve yarım aktarımı dosya dosya söyler (bekçi TS1-TS8).
- Kurumsal iş provası `npm run kurumsal:prova` (`scripts/kurumsal-prova.cjs`, CI'da `kurumsal` işi, K14): temiz ağaçta, groovy'deki Node sürümüyle groovy'nin komutları aynen; paket ve 10 dk süre sınırı denetlenir. `sonar` işi provayı bekler (bekçi KJ7/KJ8).
- `npm run kapsam:kurumsal`: CI'ın ürettiği kapsam raporunu kurumsal Sonar adımının aradığı `coverage/lcov.info`'ya koyar (bayatsa Sonar koşusunu düşürür).
- Repo hijyeni bekçisi `scripts/repo-hijyeni.cjs` (`server/__tests__/repo-hijyeni.test.cjs`): hiçbir yerden ulaşılamayan belge/betik ve yalnız testlerin yüklediği modül CI'da kırmızı. Kural tüm talimat dosyalarında (AGENTS, CLAUDE, GEMINI, `.agent/rules`, CONTRIBUTING, PR şablonu).
- Kurumsal Jenkins iş tanımı `deploy/jenkins/DVL_JAVASCRIPT_GAR_BMW_PORTAL.groovy` (test + kapsam adımıyla) ve bekçisi `server/__tests__/kurumsal-pipeline.test.cjs`.
- Proje ajanlarının tanımları (`.claude/agents/*.md`) repoda; her biri zorunlu kalite kapılarına bağlı (KK9).
- `server/util/guvenlik-yardimci.cjs`: `TRUST_PROXY` env çözümleyici (`resolveTrustProxy`) ve `correlationId` tabanlı global hata yanıtı (`formatGlobalError`, `globalErrorMiddleware`).
- `scripts/lcov-birlestir.cjs`: `node:test` ve `vitest` LCOV çıktılarını tek `coverage/lcov.info` altında birleştiren araç ve birim testleri (`server/__tests__/lcov-birlestir.test.cjs`).
- `sonar-project.properties`, `.editorconfig`, `SECURITY.md`, `CONTRIBUTING.md`, `docs/STANDARTLAR.md` ve `docs/adr/0001..0003`.
- İstemci URL doğrulama birim testleri (`src/utils/__tests__/url.test.ts`).

### Fixed (OpsX WAS sonuc satiri, 2026-11-21)

- OpsX WAS: `>-` blok içindeki `split('\t')` sekmeye bölmüyordu (Ansible Jinja ifadesindeki ters bölüyü çiftler). Her başarılı restart/stop/start OLCULEMEDI ile bitiyor, AWX işi FAILED oluyor, `dbo.WASAppsInventory` hiç güncellenmiyordu; keşif de her hostu "ölçülemedi" sayıyordu. Sekme çift tırnaklı değişkende (`opsx_was_sekme`). Aynı tuzak OpsX Legacy dump'ta (`split('\n')[-1]`, çok satırlı çıktıda yanlış dosya adı) da düzeldi. Gerçek `ansible-playbook` bekçisi `opsx-was-gercek-kosum.test.js` (düzeltme öncesi 4/4 kırmızı) ve genel metin kuralı `playbook-jinja-traps.test.js` TUZAK 5.

### Fixed (kurumsal Jenkins, 2026-11-18)

- Kurumsal sınıflandırmada görünen bulgular (K15'in ilk koşusu: 8 bug, 28 zafiyet, `scripts/` ve test yardımcılarında) kodda düzeltildi; bastırma ya da dışlama yok:
  - geri izlemeli düzenli ifadeler doğrusal yazıldı; eski ve yeni sonuçlar 1675 repo metninde ve kötü girdilerde aynı (S8786);
  - sıralamalar `varsayilanSira` ile (S2871); beklenmeyen promise (S9383);
  - test yardımcılarında `http` / sabit parola / özel IP (S5332, S2068, S1313).
  - `ear_regex_esdeger.py` eski desenleri tutmuyor: eşdeğerlik, eski desenin aynı ~15 bin deterministik girdideki çıktı özetiyle (sha256) kanıtlanıyor.
- Kurumsal Sonar (iş #49, kapsam %50, güvenlik F): kurumun `scanOnSonar` adımı testleri yalnız `*.test.js` / `*.test.tsx` adından tanıyordu; 511 Node testi (`*.test.cjs`) üretim kodu sayıldı. Node testleri `*.test.js` oldu (`server/` ve Node testi olan `src/**/__tests__/` altında `"type": "commonjs"`); `npm test` eski adı reddeder (KK11). Biçim kapısı yeniden adlandırmayı tanır: HEAD biçimi eski yoldan okunur (KK3b).
- Kurumsal iş #50 (`teslim butunlugu`, 37 eksik dosya): `.github/`, `.claude/`, `.agent/` ve `sunum/` kurumsal depoya gitmiyor. Teslim imzası bu dizinleri iki yönde de yok sayar (`scripts/teslim.cjs` `KURUMA_GITMEYEN`, bekçi TS1/TS4b).
- Kurumsal iş #48 (`Missing script: "kurumsal:derle"`): kurumsal dal main'in yarım bir kopyasıydı (ZIP üzerine kopyalama: `scripts/kurumsal-derle.cjs` gelmiş, aynı commit'teki `package.json` satırı gelmemişti). Aktarım yöntemi (`git rm -r -q .` + ZIP içeriği) `docs/KALITE-KAPILARI.md` "Kurumsal aktarım"da; yarım kopya artık derlemenin ilk adımında yakalanır.
- Kurumsal iş #46 (`Missing script: "kapsam:kurumsal"`): groovy, kurumsal daldaki eski kodda olmayan bir betiği çağırıyordu. Groovy artık yalnız `install` + `run kurumsal:derle` çağırıyor; adımlar `scripts/kurumsal-derle.cjs`'te kodla birlikte sürümleniyor (bekçi KJ5/KJ6).
- TST ve PRD iş tanımları (`deploy/jenkins/TST_…`, `PRD_…`): derleme DVL ile birebir aynı; TST deployment `BMWPORTAL-T`, PRD'de deploy yok (bekçi KJ4).
- Kurumsal iş tanımı kurumdaki çalışan işler ve `standart_pipeline` koduyla hizalandı: `tools: [nodejs]` (Linux ajanı), `npm run kur`, paket `build/` altında, war `BMWPORTAL.war`, deployment `BMWPORTAL-D` (SI kaydı). `scripts/paket.cjs` repo içinde yalnız `build/` altına yazabilir.

### Removed

- Glomo Geçiş Planı sayfası (2026-11-23, kullanıcı: artık ihtiyaç yok): menü, `/api/spa-report/gecis/*` uçları ve kurum ayarındaki `spaRapor` bölümü kalktı; eski menü kaydı açılışta silinir (`removeRetiredPages`). `spa_gecis_*` tabloları ve verisi DB'de olduğu gibi kalır.
- Kullanılmayan dosyalar (2026-11-18): `docs/archive/` (QUICK-SOLVER, TOPOLOGY, deploy-legacy.sh), iki yol haritası ve MINDMAP, OpenShift arayüz önizlemesi (`docs/UI-OPENSHIFT.md`, `docs/ui-onizleme.html`), tek seferlik betikler (`fix-username-case`, `oco-arama-dene`, `standardize-src`) ve SQL (`2026-07-27-envanter-navgroup.sql`).
- İş kaydı niteliğindeki üç belge (`docs/PBI-2026-09-19-*`, `docs/NETWORK-HARDENING-BACKLOG.md`, `docs/OCO-SMART-CHAOS-SCALE-IHTIYAC.md`) repodan çıkıp git dışındaki backlog'a taşındı.
- Ölü kod: `src/utils/url.ts`, `src/utils/safeUrl.ts` (Linkler sayfası 2026-10-02'de kalktı; sunucu kapısı duruyor) ve `server/opsx/ocp-target.cjs` (2026-08-11'den beri çağrılmıyordu). Mutasyon kapısında `url.ts` hedefinin yerini app-hub sahiplik doğrulaması aldı.

### Changed

- Repodaki kurum sunucu, alan ve kişi adları kurgusal karşılıklarına çevrildi (ad kuralı korunur: önek `OR`, alan adları `*.invalid`); ScaleX yedek kataloğu repoda yalnız kurgusal biçim (`openshift_inventory_scalex.ornek.yaml`), gerçeği AWX'te.
- Ad kalıpları önek bağımsız (`^[A-Z]{2}NG…`, `^([A-Z]{2}RVP|[A-Z]{2}NG[WX]A?P)`): kod ve playbook kurum önekini bilmez.
- Kurum adı repodan çıktı: Crypto Hub values yolu ve dosya adı (`resValuesPath`, `valuesDosyasi`) ve Smart login domain'i (`smart.domain`, `SMART_DOMAIN` önce gelir; ikisi de yoksa talep açılmaz) kurum ayarında; ekran metinleri nötr; LICENSE telif satırı `BMW Portal`. Depo sahibinin adı testlerde kurgusal.
- Glomo geçiş planının Excel verisi (210 uygulama) ve Set 7 talep listesi kurum ayarında (`spaRapor.glomoGecis`); repoda kurgusal örnek. Ayar yoksa plan tablodaki satırlarla açılır, sebep yalnız Admin'e (GG12, GG13).
- Gerçek iç ağ adresleri (DNS, LB, test makineleri) testlerde ve ekran metninde kurgusal ağlara çevrildi; Web Uygulaması DNS açıklaması artık `WEB_APP_DNS_SUNUCULARI` ayarına dayanır.
- `server/auth/guvenlik-basliklari.cjs`: Tam `Content-Security-Policy`, `Permissions-Policy` ve production varsayılan `Strict-Transport-Security` (`includeSubDomains`) eklendi.
- `server/auth/oturum-cerezi.cjs` & `server/auth/index.cjs`: `COOKIE_SECURE` env desteği bağlandı.
- `server/log.cjs` & `server/service.cjs`: `Bearer`/`Basic`, `JWT`, `Cookie`/`Set-Cookie`, hassas sorgu/JSON alanları loglarda maskelendi; `sessionOrIpKey` kimlik spoofing'ine karşı doğrulamalı hale getirildi.
- `server/nobetci/index.cjs`: `/api/nobetci/today/avatar` yanıtında `Cache-Control: private, max-age=300` uygulandı.
- `server/admin/branding.cjs` & `server/server-hub/notlar.cjs`: Zayıf `sha1`/`md5` özetleri `sha256` ile değiştirildi.
- `src/utils/url.ts`: `new URL()` tabanlı sıkı `http:`/`https:` izin listesi uygulandı.
- `.gitignore`: `coverage/`, `*.har` ve yerel çalışma artıkları eklendi.

### Fixed

- `server/index.cjs`: Sabit iç proxy IP adresi kaldırıldı ve production hata yanıtlarından `detail: err.message` sızıntısı engellendi.
