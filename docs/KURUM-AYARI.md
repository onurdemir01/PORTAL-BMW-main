# Kurum ayarı (`KURUM_AYAR_DOSYASI`)

Kodun çalışmak için bildiği kurum listeleri tek bir JSON dosyasındadır: nginx filosu, OpenShift
cluster'ları, Crypto Hub kiracıları, Self Servis uyarıları, varsayılan hedef sunucular. Repo public
olduğu için bu adlar koda yazılmaz ([KALITE-KAPILARI.md](KALITE-KAPILARI.md) K17).

- Okuyan: `server/util/kurum-ayari.cjs`. Dosya her erişimde değişiklik zamanına, boyutuna ve inode/ctime değerine göre yeniden
  okunur; değişiklik yeniden başlatma istemez.
- Biçim: [`deploy/kurum-ayari.ornek.json`](../deploy/kurum-ayari.ornek.json) (kurgusal değerler; testler
  ve yerel geliştirme bunu kullanır).
- Üretimde dosya repo dışındadır. Yolu Portal'ın ortam dosyasındaki `KURUM_AYAR_DOSYASI` verir.
- Fail-loud: dosya tanımsız, okunamaz ya da bozuksa uygulama düşmez, örnek değere de düşülmez. Bölümler boş
  gelir, ekranlar "kurum ayarı yok" der ve üstte uyarı bandı görünür.

## Davranış ayarları

Sunucu adı listelerinin yanında dosya, kodun davranışını seçen birkaç anahtar da taşır.

| Anahtar                            | Değerler                                | Okuyan                                                                                                               |
| ---------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `nginx.spaEnvanter.kuralKipi`      | `gecis` (varsayılan) \| `kalici`        | `server/nginx-console/spa-envanter-ozet.cjs` `kuralKipiOku` (Nginx Hub › SPA Uygulamaları, SPA sınıflaması)          |
| `nginx.spaEnvanter.dnsGecisKalibi` | `-app-` (varsayılan); harf, rakam, tire | `server/nginx-console/spa-envanter-ozet.cjs` `dnsGecisKalibiOku` (Nginx Hub › SPA Uygulamaları › Özet, S8 404 riski) |

**`nginx.spaEnvanter.kuralKipi`** (kullanıcı kuralı 2026-12-01; sınıf kuralı 2026-12-02 ve 2026-12-07). SPA'nın
internet / intranet sınıfı networkDomain'den gelir (değer büyük/küçük harf duyarsız). Uzun URL route'u reencrypt
ise intranet, passthrough ise internet sayılır; kısa DNS (noktasız host) route'u sınıfa katılmaz.

- networkDomain **anahtarı varsa** (`internet` | `intranet`) sınıf odur, iki kipte de; uzun route çelişirse
  sınıf değişmez, satır yalnız "uyumsuz" bulgusu (S1) taşır.
- networkDomain **anahtarı yoksa** (ConfigMap'teki application.json / config.json var, anahtar yok; kullanıcı
  kararı 2026-12-07, eski "anahtar yok = internet" kuralının yerine) uygulama internet **sayılmaz**: sınıf iki
  kipte de uzun route TLS tipinden gelir (passthrough → internet, reencrypt → intranet). Edge / TLS'siz /
  yalnız kısa DNS, karışık (passthrough + reencrypt birlikte) ya da TLS tipi okunamayan route sınıf vermez:
  ekranda "Diğer" (ölçülemedi); ipucu route'un neden sınıf vermediğini yazar.
- Bir PROD cluster'da anahtar var, ötekinde yoksa **anahtar kazanır**: anahtarsız cluster karşılaştırmaya
  girmez, değer anahtarlı cluster'larınkidir (`farkli` değil). Anahtarlı cluster'lar kendi arasında çelişirse
  (internet + intranet) yine `farkli` olur.
- `gecis`: eşitleme sürerken. networkDomain ölçülemediyse ya da bayatsa uzun route sınıfı yedek olarak
  kullanılır.
- `kalici`: eşitleme bittikten sonra. Ölçülemeyen ya da bayat networkDomain "belirsiz" olur (route yedeği
  yok); anahtarı olmayan uygulama yine route'tan sınıflanır.
- Anahtar yoksa `gecis` kullanılır. Geçersiz değer de `gecis`'e düşer; ekran sebebi yazar.
- Servis envanteri (Kural B; Nginx filoları › Internet / Intranet'i besleyen `/spa-discovery/envanter/servis`)
  aynı kipi ve aynı sınıflayıcıyı kullanır (Özet ile aynı hüküm; anahtarı olmayan uygulamada sınıf route'tan,
  route da sınıf vermiyorsa "bilinmiyor"). networkDomain ölçülemediyse servis envanteri "bilinmiyor" der
  (route'a geçmez). İkisi networkDomain'i aynı kümeden okur: yalnız `ocp.platformKumeleri.ark`
  cluster'ları. (Ayrı "Servisler" ekranı 2026-12-04'te kalktı.)
- Ekran: Nginx Hub › SPA Uygulamaları › **Özet** (`/api/nginx-console/spa-discovery/envanter/ozet`). Kipi ve
  kural tarihini "Kural 2026-12-01 · geçiş/kalıcı" rozeti gösterir; değer geçersizse uyarı bandı çıkar.
  Kip değişikliği 60 saniyelik özet önbelleği dolunca (ya da "Yenile" ile) yansır.

**`nginx.spaEnvanter.dnsGecisKalibi`** (kullanıcı kararı 2026-12-01). Route'ların wildcard DNS tanımının
üstüne, ilk etiketinde bu kalıp geçen host'lar için ayrı bir DNS tanımı yazılır; bu host'ların hepsi birden
intranet Nginx'e geçer. Geçiş uygulama ya da sınıf bazlı değildir, host adına göredir (passthrough internet
uygulamaları dahil). Dosyaya alan adı yazılmaz; kalıp yalnız ilk etikette (ilk noktaya kadar) aranır.

- Eşleşme büyük/küçük harf duyarsızdır. Kısa DNS (noktasız host) geçişe girmez.
- Host `<uygulama>-<namespace>.<alan>` olduğu için kalıp namespace'ten de gelebilir; Özet bunu ayrı sayar.
- S8 (404 riski) yalnız kapsamdaki uygulamaya verilir: kapsamda olup intranet Nginx'te servis edilemeyen ve
  istek alan uygulama. Kapsam dışı uygulama DNS geçişinden etkilenmez (`dns-gecis-disi`, bilgi); route
  host'u okunmadıysa `dns-kapsami-olculemedi` ("geçmez" denmez; diğer uzun host'lar ölçülüp geçmese de).
  Geçiş sınıftan bağımsızdır: kapsamda olup sınıfı belirsiz uygulama internet koluyla aynı hükmü alır
  (istek alıp intranet Nginx'te servis edilemiyorsa `404-riski`; istek yoksa `istek-yok`, ölçülemeyen istek /
  intranet filosu kendi ölçülemedi hükmüyle). S8 kartında ayrı “sınıfı belirsiz” sayısı. DNS kapsamı
  ölçülemediyse sınıfı belirsiz ve passthrough'suz internet uygulaması da `dns-kapsami-olculemedi` alır
  (sessizce aday dışı kalmaz; kartın ölçülemedi sayısına girer).
- Anahtar yoksa `-app-` kullanılır. Geçersiz değer (boş, nokta ya da `*` içeren) de `-app-`'e düşer; yanıt
  sebebi `kural.dnsGecis.hata` alanında yazar.

## AWX sunucu adları (`awx`, 2026-12-21)

AWX sunucularının adları kuruma özgüdür; koda yazılmaz. Değerler Admin › Ansible'daki sunucu adının **önekidir** (büyük / küçük harf, boşluk, tire ve alt çizgi yok sayılır). Okuyan: `server/ansible/awx-adlari.cjs`.

| Anahtar                                | Ne için                                                                   | Yoksa                                  |
| -------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------- |
| `awx.kuyrukSunucuOneki`                | Dashboard › Kuyruktaki Ansible İşleri: yalnız bu önekli sunucular sorulur | Tüm AWX sunucuları sorulur             |
| `awx.envanterYenilemeSunucusu`         | Envanter › Yenile işinin koştuğu AWX sunucusu                             | Yenileme "sunucu bulunamadı" ile durur |
| `awx.tasimaKaynak` / `awx.tasimaHedef` | Admin › Self Servis Taşıma'nın varsayılan kaynak / hedef sunucusu         | Seçim boş gelir; kullanıcı seçer       |

## Non-PROD yerleşim (Özet, N4, 2026-12-02)

Özet'in non-PROD S4 / S5 hükmü (intranet uygulaması bu ortamın internet Nginx'inde / internet uygulaması bu
ortamın intranet Nginx'inde) **yalnız** iki sunucu listesine dayanır; ad kalıbı ya da `tierOfHost` (listede
olmayanı internet sayar) kullanılmaz. Okuyan: `server/nginx-console/filolar.cjs` `npSunuculari`; kanıt gece dizin
taraması `dbo.Nginx_Intranet_Audit` (`server/nginx-console/spa-np-dizin.cjs`, sunucu başına son tarama) ve
spa-rp'nin non-PROD internet RP tanımları.

| Anahtar                    | Non-PROD'da anlamı                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `nginx.intranetSunuculari` | Ortamı `envOfHost` ile (ad kalıbı ya da `nginx.ortamIstisnalari`) DEV / TEST / QA / EDU çıkan sunucular o ortamın **intranet** Nginx'i |
| `nginx.internetRpNonprod`  | `{DEV\|TEST\|QA\|EDU: [SUNUCU]}`: o ortamın **internet** Nginx'i (ortam anahtardan; ad başka ortam diyorsa uyarı, anahtar kazanır)     |
| `nginx.ortamIstisnalari`   | Ad kalıbı yanıltan intranet sunucusunun ortamı (örn. `T` harfli EDU sunucusu)                                                          |

- İki listede birden olan sunucu "çelişki" sayılır: hiçbir tarafa konmaz, o ortamın hükmü **ölçülemedi**.
- Ortamı bulunamayan intranet sunucusu hiçbir ortama atanmaz (`ortam-bilinmiyor` uyarısı).
- Bir ortamın internet listesi yoksa o ortamda S4 **uygulanamaz** ("liste yok"); intranet listesi yoksa S5
  uygulanamaz. "Uygun" denmez, kartta ayrı sayılır.
- Listedeki sunucu gece taramasında yoksa ya da son taraması 2 günden eskiyse o ortamın hükmü **ölçülemedi**
  ("yok" ya da "uygun" denmez). Satırı olmayan internet RP sunucusu, config taraması onu dizin tablosunun son
  gününde gördüyse "tarandı, boş" sayılır; intranet sunucusunda bu kanıt yoktur (hiç SPA'sı olmayan intranet
  sunucusu hep ölçülemedi kalır).
- Non-PROD "ölçülemedi" satırı puan almaz ve "sorunlu" süzgecine düşmez (kullanıcı kararı 2026-12-02); veri
  sağlığı şeridinde **Non-PROD dizin taraması** ölçülemeyen sunucuları tek yerde listeler.

**Kullanıcının doldurması / onaylaması gerekenler** (üretim değerleri repoda yok, sahada doğrulanmadı):

1. EDU'da internete açık Nginx gerçekten yok mu? Varsa `nginx.internetRpNonprod.EDU` eklenir; yoksa EDU'nun S4
   hükmü "uygulanamaz" kalır. Not: RP tanımı kanıtı (`server/audit/nginx-hosts.cjs` `internetRpHosts`) bugün
   yalnız DEV / TEST / QA anahtarlarını okur; EDU eklenirse EDU S4 yalnız dizin taramasıyla verilir.
2. `nginx.intranetSunuculari` ve `nginx.internetRpNonprod` non-PROD için tam mı? Listede olmayan non-PROD Nginx
   sunucusu (örn. 2026-10-01'de bilerek dışarıda bırakılan RP) Özet'te hiç görünmez.
3. Listedeki her sunucu gece `nginx_config_audit` taramasında mı? Tarama listesi Ansible tarafında ayrıdır
   (`bmw_nginx/nginx_config_audit/nginx_config_audit.yml`); taranmayan sunucu kalıcı olarak "ölçülemedi" der.
4. Non-PROD SPA dizinleri OCP namespace'ini ortam ekiyle mi taşıyor (`<ns>-test`)? Eşleşme birebir; ek yoksa
   kurulum bulunmaz. Veri sağlığı "keşifte karşılığı olmayan kurulum" sayısı bunun işaretidir.

## Portal'dan düzenleme

**Admin › Sistem › Kurum Ayarı** sekmesi (yalnız Admin). Dosyayı sunucuda elle açmak gerekmez.

1. **Durum.** Dosya adı (dizin gösterilmez), geçerli JSON mu, son değişiklik zamanı, boyut ve sha256
   özeti görünür. Portal kullanıcısının dosyaya ya da dizine yazma izni yoksa ekran bunu önceden söyler.
2. **Düzenleme.** Üst düzey bir bölüm seçilir (`nginx`, `ocp`, ...) ya da tüm dosya düzenlenir. JSON
   geçerliliği yazarken denetlenir; hata Türkçe ve satır / sütunla söylenir. Bölüm kipinde diğer bölümler
   aynen kalır; kayıt dosyayı iki boşluk girintiyle yeniden yazar.
3. **Fark ön izlemesi.** "Farkı göster" değişen anahtar yollarını listeler: eklenen, silinen ve değişen
   alanlar. İlkel değerli listelerde eklenen ve çıkan değerler ayrı görünür; yalnız sıra değiştiyse o da
   yazılır. Nesne öğeli listeler sıra numarasıyla alan alan gösterilir (`selfServis.operasyonUyarilari[2].aciklama`).
   Değerler aynı kalıp yalnız biçim (girinti, anahtar sırası) değiştiyse ekran bunu söyler ve kayda izin
   verir. Kayıt ancak ön izlemeden sonra yapılır.
4. **Geçmiş ve geri dönüş.** Her kayıtta dosyanın eski hali yedeklenir. Yedeğin zamanı dosyanın
   **değiştirildiği** andır; içerik o andan önceki haldir ("Bu zamana kadar geçerli hal"). Bir yedek
   seçilince güncel dosyayla farkı gösterilir. "Bu yedeğe geri dön" normal kayıt yolundan geçer: yine
   yedek alınır, çakışma kilidi ve bütün kurallar yine geçerlidir.

Fark hesabı, onay isteyen silmeler ve sunucu adı kuralı ekranla sunucuda ortaktır: `shared/kurumAyari.cjs`.

### Kayıt kuralları (`server/admin/kurum-ayari-duzenle.cjs`)

| Durum                                                                                     | Yanıt                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dosya ekran açıldıktan sonra değişti (başka admin ya da sunucuda elle)                    | 409 `cakisma`: "Yeniden yükle". Editördeki metin korunur. Fark ön izlemesi, başkasının değiştirdiği ve bu kaydın ezeceği yolları ayrıca işaretler. Tüm dosya kipinde ekran, metnin eski hale dayandığını söyler. |
| İçerik JSON nesnesi değil                                                                 | 400 `json`. Hata satır ve sütun söyler, içerikten alıntı yapmaz.                                                                                                                                                 |
| İçerik 64 düzeyden derin iç içe                                                           | 400 `derinlik`                                                                                                                                                                                                   |
| İçerik 1 MB'tan büyük                                                                     | 413 `boyut` (ekran kaydetmeden önce uyarır)                                                                                                                                                                      |
| Üst düzey bölüm siliniyor, boşaltılıyor (`{}`, `[]`) ya da türü değişiyor (`null`, metin) | 428 `bolum-silme-onayi`: ayrıca onay gerekir. Ekran silinecek bölümleri sorar.                                                                                                                                   |
| Dolu bir sunucu adı alanı (`SUNUCU_ALANLARI`) siliniyor                                   | 428, aynı onay                                                                                                                                                                                                   |
| Bilinen sunucu adı alanında yeni bir kural ihlali                                         | 400 `sunucu-adi`: ihlalin yolu söylenir, değeri yazılmaz.                                                                                                                                                        |
| Geri yüklenen içerik adı verilen yedeğin içeriği değil                                    | 400 `yedek-uyusmuyor`; yedek yoksa `yedek-yok`                                                                                                                                                                   |
| Dosya repo çalışma ağacının içinde (yerel geliştirmede izlenen örnek dosya)               | 409 `repo-ici`: kaydedilmez. Denemek için dosyayı repo dışına kopyalayın.                                                                                                                                        |
| `KURUM_AYAR_DOSYASI` tanımsız ya da dosya yok                                             | Ekran salt okunur. Portal dosya ve dizin oluşturmaz.                                                                                                                                                             |
| Dosya salt okunur ya da dizine yazma izni yok (`EACCES` / `EPERM` / `EROFS`)              | `yazma-izni`: "dosyaya VE dizine yazma izni gerekir". Dosya değişmez.                                                                                                                                            |
| Disk dolu (`ENOSPC` / `EDQUOT`)                                                           | `disk-dolu`. Dosya değişmez.                                                                                                                                                                                     |
| Yedek dizini dizin değil (dosya / sembolik bağ)                                           | `yedek-dizini`. Dosya değişmez.                                                                                                                                                                                  |
| Aynı kullanıcı dakikada 10'dan fazla kayıt yaptı                                          | 429                                                                                                                                                                                                              |

**Hata yanıtı.** Kayıttaki 5xx hatalar (`yazma-izni`, `disk-dolu`, `yedek-dizini`, `dogrulama`,
`yazma-hatasi`, `env-yok`) **424** olarak döner; asıl kod `upstreamStatus`ta, `nginxRed: true`
(`server/util/nginx-red.cjs` kalıbı). Kurumsal nginx 5xx gövdesini HTML sayfasıyla değiştirir; böylece
izin hatasının metni ekrana ulaşır.

**Salt okunur dosya.** `rename` yalnız dizin yazma izni ister: salt okunur bir dosyanın üstüne de
yazardı. Portal bunu yapmaz; dosyada yazma izni yoksa kayıt `yazma-izni` ile reddedilir. Dosyayı
Portal'dan değiştirilemez kılmak için salt okunur yapmak yeterlidir.

**Sunucu adı denetimi.** Okuyan taraf, `sunucuListesi`, `sunucuHaritasi` ve `sunucuAdi` ile okunan
alanlarda ve `nginx.rvp` (RP Seçimi: `sunucular` anahtarları, `kutular` listeleri) içinde kurala uymayan
girdiyi sessizce atar; yalnız "n geçersiz girdi atıldı" der. Bir yazım hatası böylece sunucuyu
otomasyondan düşürürdü. Bu yüzden kayıt yeni ihlali **reddeder**.

- Kural: harfle başlar; harf, rakam, tire. Kural tek yerdedir (`shared/kurumAyari.cjs` `SUNUCU`).
- Denetlenen alanlar `SUNUCU_ALANLARI` listesindedir.
- Dosyada zaten bulunan bir ihlal ilgisiz bir bölümün kaydını engellemez. Engellenen yalnız yeni
  ihlaldir; tekrar sayılır (eskide bir kez olan bozuk değerin ikinci kopyası yeni ihlaldir).
- Geri yükleme de bu kurala tabidir: yedekte, güncel dosyada artık olmayan geçersiz bir ad varsa geri
  yükleme reddedilir ve ekran ihlalin yolunu gösterir. Okuyucunun sessizce atacağı adı geri getirmek
  korunan hatanın ta kendisidir; önce adı düzeltin.
- Kod yeni bir sunucu adı alanı okumaya başlarsa listeye eklenmesi gerekir. Bekçi:
  `server/admin/__tests__/kurum-ayari-duzenle.test.js` KA16 (`sunucu*()` çağrıları ve `SUNUCU` ile süzen
  `bolum(...)` okuyucuları; modülün kendi `SUNUCU` regex'ini tanımlaması yasak). Kör nokta: anahtarı
  değişkenle verilen çağrı ve `kurumAyari().veri` üzerinden doğrudan okuyan kod.
- Kapsam dışı: `nginx.ortamIstisnalari` anahtarları sunucu adı kuralıyla süzülmez (okuyucu atmaz).
- Reddedilen yanıtın yolu (`nginx.apiKumeleri.<küme>[i]`) kurum anahtar adlarını içerebilir ve
  `[API hata]` sunucu loguna düşer. Değer yazılmaz; log iç sunucudadır, repoya girmez (kabul edildi).

**Yedek.** Dosyanın yanındaki `<dosya>.yedek/` alt dizinine yazılır, ör.
`kurum-ayari.json.yedek/20261127T101112345Z.json` (aynı milisaniyede `-1`, `-2`, ...).

- Alt dizin `0700`, yedekler `0600` izinle oluşur. Dizin önceden varsa gerçek dizin olmalıdır (dosya ya da
  sembolik bağsa kayıt reddedilir); izni gevşekse `0700`'e daraltılır.
- En yeni 30 yedek tutulur, eskileri budanır. Sıra ad (zaman, sonra ek sayısı) ile; az önce alınan
  yedek hiç budanmaz (saat geri gitse de). Kalıba uymayan dosyalara dokunulmaz.
- Yazma başarısız olursa yeni alınan yedek silinir (kotayı yemez); yarıda kalan yedek de silinir.
- Yedek adı istemciden yalnız bu sıkı kalıpla kabul edilir (yol geçişi yok).

**Atomik yazma.** Yeni içerik aynı dizinde geçici bir dosyaya yazılır, `fsync` edilir ve `rename` ile
dosyanın yerine konur.

- Özgün dosya modu korunur. Sahiplik korunmaz: dosya Portal kullanıcısına ait olmalıdır.
- `KURUM_AYAR_DOSYASI` sembolik bağsa bağın hedefi yazılır, bağ korunur.
- Yazımdan sonra okuyucu dosyayı yeniden okur; verinin gönderilenle aynı olduğunu doğrular.
- Okuyucu önbelleği yol, değişiklik zamanı, boyut, inode ve ctime ile tutulur: kaba saat çözünürlüklü
  dosya sisteminde aynı tikte aynı boyutla yapılan elle düzenleme de görülür.

**Denetim.** Her kayıt Portal denetim kaydına (`portal_audit_logs`, Admin › Denetim Kaydı) yazılır.

- Eylem `kurum_ayari_update`, geri dönüşte `kurum_ayari_restore` (yalnız içerik o yedeğinkiyle aynıysa).
- Ayrıntıda dosya adı, eski ve yeni sha, yedek adı ve değişen anahtar yolları bulunur. **Değerler
  yazılmaz.** Kategori başına 40 yol; fazlası `(+N)` ile söylenir.
- Değişen yollar yazmadan **önce** hesaplanır. Yazma aşamasındaki her hata (izin, disk, doğrulama,
  beklenmeyen) `result=fail` ile, `code=` ve yollarla kaydedilir: dosyaya yazılıp denetime düşmeyen
  değişiklik olmaz.

**Bilinen sınırlar.**

- Bölüm kipinde kayıt dosyayı `JSON.stringify` ile yeniden yazar: girinti iki boşluk olur, `1.0` → `1`,
  tamsayı biçimli anahtarlar öne sıralanır, 2^53 üstü tamsayı hassasiyet kaybeder (fark ön
  izlemesi bunu göstermez). Böyle bir değer varsa tüm dosya kipini kullanın; metin olduğu gibi yazılır.
- Yinelenen JSON anahtarında `JSON.parse` sonuncuyu alır.
- Çakışma kilidi süreç içidir; birden çok Portal süreci aynı dosyaya yazarsa sha kontrolü ile rename
  arasındaki dar pencere korunmaz.
- Ekran ve sunucu aynı JSON gövde sınırını (2 MB) paylaşır; kaçış karakterleriyle şişen, 1 MB'a yakın
  içerik uygulamanın 413'ü yerine Express'in kendi 413'ünü alabilir.

**Sunucu hazırlığı.** Portal'ın çalıştığı kullanıcının dosyaya **ve bulunduğu dizine** yazma izni
olmalıdır; dosyanın sahibi de Portal kullanıcısı olmalıdır (rename sahipliği Portal'a geçirir). Yedek alt
dizini ve geçici dosya o dizinde oluşur. Elle düzenleme hâlâ mümkündür. Elle yapılan değişiklik ekranda
açık olan bir düzenlemeyle çakışırsa ekran 409 verir.

Yerel geliştirmede `.env.example` izlenen `deploy/kurum-ayari.ornek.json`'u gösterir: ekran onu okur ama
kaydetmez (`repo-ici`). Düzenlemeyi denemek için dosyayı repo dışına kopyalayıp `KURUM_AYAR_DOSYASI`'nı
oraya çevirin; gerçek kurum adlarını repoya giren hiçbir dosyaya yazmayın (K17).
