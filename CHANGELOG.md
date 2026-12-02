# Değişiklik Günlüğü (`CHANGELOG.md`)

Format [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) esas alınarak hazırlanmıştır.

## [Unreleased]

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
- **Sonar (K13 / K15), Nginx Hub:** sekiz düzenli ifade geri izlemesiz yazıldı (S8786): `include` / `location` argümanı `locNorm` sonrası tek boşluktan sonra okunur, yorum ilk `#`'den `indexOf` ile atılır, Nginx öneki sondaki `/`'ları döngüyle atar (`nginxOneki`, üç kopya tek yardımcıda). `filter`'a işlev sarmalanarak verilir (S7727), `reduce` başlangıç değeri alır (S6959), sürüm karşılaştırmasında boş denetimleri ayrı (K15 S6582). Davranış değişmez; çok `/` / `#` içeren girdide doğrusallık testli (SO46, SE21).

### Fixed (AWX token: 401'de yenileme + AAP 2.5+ gateway token'ı, 2026-12-02)

- **Belirti:** "Maestro 3: AWX HTTP 401: Authentication credentials were not provided." Sunucu başına AWX isteğinde 401 token önbelleğini düşürmüyordu: AWX'te erken iptal edilen / reddedilen token, önbellekteki bitiş tarihine kadar her istekte gönderiliyordu.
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
