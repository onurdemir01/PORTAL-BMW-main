# spa_package_install — Intranet SPA paket kurulumu

Bazı PROD intranet SPA uygulamaları OpenShift'te koşuyor ama paketleri Nginx sunucularına hiç gelmemiş. Bu iş, bu uygulamaları geçişleri beklemeden kurar:

- paket Artifactory'den çekilir;
- `application.json`, uygulamanın OpenShift route'u üzerinden `https://<route host>/config` adresinden alınır. OpenShift'te koşan pod'daki nginx aynı `configuration_template` ile `/config` isteğine `config.json` dosyasını döner; bu dosya ConfigMap'teki `application.json`'dur;
- kurulum, sunucudaki mevcut deployment betikleriyle (`/vhosting/HYSUXSCRIPTS`) yapılır.

Varsayılan işlem (`spi_op: install`) yalnız **ilk kurulum** yapar. Hedef sunucuda uygulama zaten varsa (dizin ya da iki conf'tan biri) ya da paket dizini `/hysdeploy/<ns>/<app>` zaten varsa, dosyaların üzerine yazılmaz ve satır `SKIP` olur. Kurulu uygulamanın CORS ayarı (`.env`) için ikinci işlem `spi_op: env` vardır; bkz. [Uygulama .env'i (CORS)](#uygulama-envi-cors). Kurulu ama farklı sürümdeki uygulamayı doğru (OpenShift'teki) sürüme getirmek için kalem alanı `op: upgrade` vardır; bkz. [Eşitleme (`op: upgrade`)](#eşitleme-op-upgrade).

Portal tarafı: Nginx Hub > SPA Uygulamaları > Nginx filoları > Intranet sekmesindeki paket kurulumu ve Eşitle düğmesi (Nginx filoları › Intranet / Internet satırı ile Uygulamalar satır açılımı; `/api/nginx-console/spa-discovery/paket/*`; 2026-12-04'e kadar Nginx ARK SPA > Intranet SPA, `/api/spa-report/intranet/paket/*`). Uygulamak için Portal'da onay kutusuna `PROD` yazılır.

Glomo dışı filo (2026-11-28 eklendi, 2026-11-30 kaldırıldı): Portal'ın Nginx Hub > Production Taşımaları > Glomo dışı grup ekranı ve `/api/denetim/nginx-migration/paket/*` uçları kalktı. Portal ilk kurulumu (uygulaması olmayan sunucu) yalnız intranet sunucularına yaptırır; eşitleme (2026-12-04) internet filolarında yalnız uygulamanın kendi conf'larıyla kurulu sunucuları günceller (bkz. [Eşitleme](#eşitleme-op-upgrade) "Internet filoları"). Portal tarafı: `server/nginx-console/spa-paket-kurulum.cjs` başlığı.

> **Bastion yok (2026-11-23, kullanıcı kararı "A").** Hem bastion'lara hem PROD intranet Nginx sunucularına bağlanan ortak bir AWX envanteri ya da kimliği yok. Bu yüzden playbook OpenShift'i okumaz. Sürüm Portal'ın saatlik OCP taramasından gelir; kullanılan PROD okuması 3 saatten eskiyse Portal kalemi kurdurmaz (`bayat` engeli). `application.json` Nginx sunucusunun kendisi tarafından `/config`'ten çekilir.

> **Sahada doğrulanmadı (2026-11-23).** Betik sahte araçlarla test edildi (`server/ansible/__tests__/spa-package-install.test.js`); gerçek AWX ve Nginx sunucusunda henüz koşmadı. İlk koşu `plan` kipinde ve tek kalemle yapılmalıdır. Nginx sunucusunun route adreslerine HTTPS ile çıkabildiği sahada ilk planda görülür.

## Portal kaydı

| Alan | Değer |
|---|---|
| Playbook kayıt anahtarı | `spa_package_install` (Admin > Playbook Kayıtları) |
| Ortam değişkeni | `SPA_PACKAGE_INSTALL_TEMPLATE_ID` |
| AWX job template | `bmw_portal/spa_package_install/spa_package_install.yml` |
| Şablon doğrulaması | `server/ansible/template-preflight.cjs` (`BEKLENEN_PLAYBOOK`): şablon başka bir playbook koşturuyorsa iş başlamaz |

## AWX şablonu

- **Extra variables prompt-on-launch AÇIK olmalı.** Kapalıysa AWX Portal'ın gönderdiği değişkenleri yok sayar ve girdi kapısı "Zorunlu degiskenler eksik" diye durur.
- **Limit** boş bırakılır. Nginx sunucuları `spi_items[].hosts` ile `add_host` üzerinden eklenir; AWX `limit`'i zaten yok sayar.
- **Inventory ve Credential:** `bmw_nginx/nginx_deployment_spa` şablonuyla **aynı** envanter ve makine kimliği. Nginx tarafında `become: true`, `become_user: www`, `become_method: dzdo` çalışmalıdır. Bastion ve OpenShift kimliği gerekmez; `bmw_openshift_jobs/global_variables/credentials.yaml` bu playbook için **gerekmez**.
- **Variables** alanına kurum değerleri yazılır. Bu değerler repoda yoktur ve varsayılanları da yoktur (K17, `docs/AWX-KOPYALAMA-HARITASI.md` "Kurum değerleri"):

```yaml
spi_package_base_url: 'https://<artifactory>/artifactory/ark-binaries'
spi_allowed_hosts:
  - <PROD intranet nginx 1>
  - <PROD intranet nginx 2>
spi_validate_certs: true
spi_download_timeout: 600
spi_step_timeout: 900
spi_max_zip_mb: 512
spi_https_proxy: 'http://<kurum vekili>:80'
```

| Değişken | Zorunlu | Anlamı |
|---|---|---|
| `spi_package_base_url` | evet | Paket kökü, `https://` ile başlar. Kimlik bilgisi (`kullanici:token@`) **olamaz**: adres sunucuda `curl` komut satırına gider (`ps` ile görünür); girdi kapısı `@` içeren değeri reddeder. Paket adresi `<kök>/<namespace>/<uygulama>/<sürüm>.zip` olarak kurulur. Sondaki `/` atılır. Değer Artifactory'nin **REST yoludur**: `https://<artifactory>/artifactory/<repo>` (ör. `.../artifactory/ark-binaries`). Tarayıcı arayüzünün yolu (`https://<artifactory>/ui/native/<repo>/...`) **bu değer değildir**: o adres ZIP yerine HTML sayfası döner ve plan aşaması `paket ZIP degil (Content-Type: text/html...)` diye durur. |
| `spi_allowed_hosts` | evet | Kuruluma açık sunucular. `spi_items[].hosts` bu listenin alt kümesi değilse girdi kapısı durur ve **hiçbir sunucuya dokunulmaz** (iş bütünüyle durur). Portal bu değişkeni **göndermez**: liste Portal'dan bağımsız ikinci kapıdır ve yalnız burada, elle tutulur. Liste PROD intranet Nginx sunucularını içerir. **Eşitleme (2026-12-04) internet filolarını da (Glomo, Glomo dışı) hedefleyebilir:** Portal'da internet filosu seçilebilir, ama sunucuları bu listeye **sahada eklenmedikçe** plan girdi kapısında durur. Internet filoları eşitlenecekse liste sahada güncellenir (Portal ekranı da bunu söyler). |
| `spi_validate_certs` | hayır (true) | `false` olursa Artifactory ve `/config` istekleri `curl -k` ile yapılır. |
| `spi_download_timeout` | hayır (600) | İndirme süre sınırı (saniye), en çok 3600. |
| `spi_step_timeout` | hayır (900) | Deployment betiği başına süre sınırı (saniye), en çok 3600. Dış süre sınırı bundan türetilir. |
| `spi_max_zip_mb` | hayır (512) | Paket boyut sınırı (MB), en çok 2048. HEAD'deki Content-Length, `curl --max-filesize` ve `head -c` ile uygulanır (Content-Length'siz chunked yanıtta da; RHEL 8 curl 7.61 `--max-filesize`'ı orada uygulamaz). |
| `spi_https_proxy` | hayır (boş) | Paket vekili, `http://<vekil>:<port>` (sondaki `/` olabilir). Port **zorunludur** (1..65535): portsuz vekilde curl sürüme göre 80'e ya da 1080'e gider, hata sebebi okunmaz olurdu. `0`, `false`, liste ya da sözlük gibi metin olmayan değer de reddedilir; boş metin ya da değersiz anahtar "vekil yok" sayılır. Yalnız paket HEAD isteği ve paket indirmesi bu vekilden gider (`curl -x <vekil> --noproxy ''`). `/config` çekimi ve kurulum sonrası doğrulama **her zaman doğrudan** gider (`--noproxy '*'`). Boş ya da yoksa bugünkü davranış: paket de doğrudan. Kimlik bilgisi (`@`), boşluk, `https://` vekil, yol ya da geçersiz port girdi kapısında reddedilir ve hiçbir sunucuya bağlanılmaz. Değer sunucu betiğine komut satırından değil `SPI_HTTPS_PROXY` ortam değişkeniyle gider ve hiçbir çıktıya yazılmaz. |

**Paket vekili (2026-11-28).** Glomo dışı Pendik sunucuları Artifactory'ye doğrudan çıkamıyor: AWX job 3613959'da (plan) 36 satırın hepsi `check paket adresine erisilemedi (curl rc=28)` oldu. Sunucuda elle denendiğinde Artifactory'ye kurum vekiliyle 200, uygulama route'unun `/config` adresine doğrudan 200 alındı. Bu filo için şablon Variables'a `spi_https_proxy: 'http://<kurum vekili>:80'` yazılır. PROD intranet sunucuları Artifactory'ye doğrudan erişir; iki filo aynı şablonu kullandığı için vekil o sunuculardaki paket isteklerine de uygulanır. Bu yüzden ilk koşu her iki filodan birer kalemle `plan` kipinde yapılmalıdır. Sunucudaki ortam değişkenleri (`http_proxy`, `https_proxy`, `all_proxy`, `no_proxy`) hiçbir isteği etkilemez: vekil yoksa her istek `--noproxy '*'` ile, vekil varsa paket istekleri `--noproxy ''` ile gider (yoksa ortamdaki `no_proxy` `-x`'i atlatırdı). Aynı desen girdi kapısında (`spi_proxy_re`) ve betikte (`PROXY_RE`) vardır; SPI52 ikisinin aynı olduğunu denetler. Vekil doluyken paket hataları `(curl rc=N, vekil ile)` der; vekile mi doğrudan mı gidildiği okunur, adres yazılmaz. AWX'e `spa_package_install.yml` ile `files/spa_package_host.sh` **birlikte** kopyalanır: yalnız playbook giderse eski betik `SPI_HTTPS_PROXY`'yi yok sayar ve paket istekleri doğrudan gitmeye devam eder (rc=28 sürer). Sahada doğrulanmadı (2026-11-28): `--noproxy ''` davranışı yerel curl 8.21'de sınandı; RHEL 8 curl 7.61'de ilk vekilli `plan` koşusu kanıttır.

**Reload yarışı (2026-11-28).** AWX job 3614133'te (Glomo dışı, apply) 52 kalemin hepsi reload'dan hemen sonraki doğrulamada `/ HTTP 404` alıp geri alındı. `nginx_reload.sh` sinyali gönderip hemen döner; yüzlerce vhost'lu config'in okunup yeni worker'ların devreye girmesi saniyeler sürer ve o arada istek eski worker'lara gider. Doğrulama artık geçici kodları (`000`, `404`, `502`, `503`) 60 saniye boyunca 2 saniye arayla yeniden dener ve 200 gelince biter; başka kod (403, 500 ...) hemen hatadır. Süre dolarsa kalem eskisi gibi geri alınır. Betik değişkenleri `SPI_VERIFY_WAIT` / `SPI_VERIFY_INTERVAL` (playbook vermez; test kancası). Bekçi SPI59.

## Girdi (extra_vars, Portal kurar)

| Değişken | Açıklama |
|---|---|
| `spi_mode` | `plan` (sunucuya hiçbir şey yazmaz) ya da `apply` |
| `spi_op` | isteğe bağlı: `install` (varsayılan; ilk kurulum, Portal'ın tek kullandığı) ya da `env` (kurulu uygulamanın `.env`'i). Portal bu değişkeni göndermez. |
| `spi_items` | 1..50 kalem: `{id: '<ns>/<app>', namespace, application, version, cluster, hosts: [..], config_urls: [..], env: {..}, op}`; `hosts` 1..8 sunucu; `config_urls` 1..3 tekil `https://<route host>/config`. `cluster` yalnız Portal'ın bilgisi içindir, playbook kullanmaz. `env` isteğe bağlıdır (en çok 5 yönetilen anahtar, aşağıda); `env` kipinde en az bir anahtar zorunludur. `op` isteğe bağlıdır: `install` (varsayılan) ya da `upgrade` (eşitleme; yalnız `spi_op: install` iken ve `env`'siz kalemde, girdi kapısı "Item operation format"). Portal ilk kurulum kalemine `op` koymaz, eşitleme kalemine `op: upgrade` koyar. |
| `tower_job_id` | AWX verir; deployment betiklerine `job_no` olarak gider. Sayısal değilse girdi kapısı durur. |

Biçimler: namespace `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$`, uygulama `^[A-Za-z0-9]([-A-Za-z0-9._]*[A-Za-z0-9])?$`, sürüm `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`, sunucu `^[A-Z0-9-]{3,32}$`, config adresi `^https://([A-Za-z0-9-]{1,63}[.])+[A-Za-z][A-Za-z0-9-]{0,62}/config$`, en çok 268 karakter (host en çok 253). Port, kullanıcı, sorgu ve başka yol kabul edilmez. Host en az bir nokta içerir ve son etiketi harfle başlar: IP literal'i (`169.254.169.254`), `localhost` ve tek etiketli ad geçmez, istek iç adreslere gitmesin. Aynı desen Portal'da (`ROUTE_HOST_RE`), girdi kapısında (`spi_config_url_re`) ve betikte (`CFG_URL_RE`) vardır; SPI41 üçünün aynı olduğunu denetler. Ansible'ın `match` testi Python `re.match`'tir ve `$` sondaki satır sonunu kabul eder; bu yüzden kapı namespace, uygulama, sürüm ve her config adresi için ayrıca `x == (x | trim)` ister (SPI48 bunu gerçek Python `re` ve Jinja ile sınar). Betik de `SPI_CONFIG_URLS`'u tümüyle denetler: tek boşluk ayrımlı 1..3 adres, satır sonu yok.

Portal `config_urls`'ü SPA keşfinin route ayrıntısından kurar (küçük harf, tekil, en çok 3). Bir adres yalnız şu durumda alınır: uygulamanın **PROD** cluster'ında (Portal cluster kataloğu), arkasında nginx bulunmuş (SPA) bir route'a ait ve **başka bir uygulamayla paylaşılmıyor**. Aynı adres keşifte başka bir (namespace, uygulama) satırında da görünüyorsa yol tabanlı route olabilir: `https://<adres>/config` o zaman başka bir uygulamanın `config.json`'unu döner. Bu yüzden bu adres alınmaz. Sıra: intranet (`reencrypt`) route'u önce, yalnız internet (`passthrough`) olan sonda. Elenen adres sayısı `config-adresi-elendi` bilgi uyarısıyla görünür (adres yazılmaz). Hiç adres kalmazsa aday `config-adresi-yok` engeliyle kurulamaz. `config_urls` iş geçmişine ve denetim kaydına yazılmaz; sonuç mesajı yalnız sıra numarasını söyler.

## Akış

| Play | Nerede | Ne yapar |
|---|---|---|
| 1 | localhost | Girdi kapısı: mod, işlem (`spi_op`), kalem/sunucu sınırları, izinli sunucu alt kümesi, biçimler (`config_urls` ve `env` dahil), kurum değerleri. Nginx sunucuları `spi_nginx` grubuna eklenir ve sunucu başına iş listesi kurulur. Kapı düşerse sebep play 3'te yayınlanır (`error`, boş `items`). |
| 2 | Nginx (www, dzdo) | `files/spa_package_host.sh` `/var/tmp`'ye kopyalanır, sha1 ile doğrulanır ve kalem başına çalışır. Betik sonunda silinir. Koşu görevi `no_log`'dur. |
| 3 | localhost | `set_stats spa_package_install_result` yayınlanır (`cleanup_errors` dahil), ardından herhangi bir `FAIL` ya da silinemeyen geçici betik varsa iş düşer. Temizlikte `assert` yoktur: tek sunucuda düşen assert yayın play'ini hiç koşturmazdı. |

## Sunucu adımları (`spa_package_host.sh`)

| Adım (`step`) | İş | Hata olursa |
|---|---|---|
| `check` (plan) | Sırayla denetlenir (tablonun altındaki listeye bakın) | `FAIL` ya da `SKIP`. Sunucuya hiçbir şey yazılmaz. |
| `config` (plan) | `/config` adresleri sırayla denenir; ilk geçerli JSON nesnesi alınır (ayrıntı aşağıda) | `FAIL`, mesaj her adresin nedenini sıra numarasıyla yazar. |
| `download` | `/hysdeploy/<ns>` yoksa açılır ve 777 yapılır. Kural `1-nginx_pre_deployment.sh` ile aynıdır: pipeline yükleyicisi orada yeni uygulama dizini açabilmelidir. Ardından `/hysdeploy/<ns>/<app>` açılır; o an başka bir süreç açtıysa `FAIL` olur ve dizine dokunulmaz. Paket `.<sürüm>.zip.part` dosyasına indirilir. | Betiğin yazdıkları silinir. Betiğin açtığı dizinler yalnız boş kaldıysa silinir. |
| `zip_check` | `unzip -tq` ile sağlamlık, arşiv kökünde `index.html`, ardından `mv -n` ile `<sürüm>.zip` adına taşıma. Hedef zip varsa üzerine yazılmaz (`FAIL`). | Aynı; önceden var olan zip silinmez. |
| `write` | `/config`'ten çekilen içerik **birebir** `/hysdeploy/<ns>/<app>/application.json` (0644) olarak yazılır; dosya varsa üzerine yazılmaz | aynı |
| `check` (yeniden) | Kurulum adımlarından **hemen önce** hedefler yeniden denetlenir | Hedef artık varsa `FAIL kurulum sirasinda baska bir deployment hedefi olusturdu`. İndirilen dosyalar silinir, `nginx_delete.sh` **çağrılmaz**. |
| `pre_deployment` `unzip` `configuration` `syntax_check` `reload` | `bash nginx_<adım>.sh prod <ns> <app> <sürüm> portal / <job_no>` | "Hata ve geri alma notları" bölümündeki kurallar. İlk kurulumda yedek olmadığından `nginx_rollback.sh` 49 ile düşerdi. Mesaj geri almanın sonucunu da yazar. |
| `verify` | `server_name` ve listen IP üretilen conf'tan okunur, `/` (`index.html`) ve `/config` 200 dönmeli. `/ready` denetlenmez: şablonda bir dizine alias olduğu için nginx her zaman 301 döner (job 3590287'de bu yüzden 6 sunucuda kurulum geri alınmıştı). | aynı |
| `cleanup` | `nginx_cleanup_backup.sh` | Kurulum `OK` kalır, mesaja uyarı eklenir. |

Plan denetimleri, sırayla:

1. Deployment betikleri var mı. Yoksa `FAIL eksik deployment betigi`.
2. `/usr/nginx/applications/<ns>/<app>`, `/usr/nginx/conf.d/<app>-<ns>.conf` ve `/usr/nginx/conf.d/application-confs/<app>-<ns>.conf` hiçbiri yok mu. Biri varsa `SKIP zaten kurulu (...)`.
3. `/hysdeploy/<ns>/<app>` yok mu. Varsa `SKIP paket dizini zaten var (pipeline yuklemis olabilir); elle bakin`. Dizin, paket ya da `.env` silinmez, üzerine yazılmaz.
4. `/hysdeploy/<ns>` varsa o, yoksa `/hysdeploy` yazılabilir mi. Değilse `FAIL ... yazilabilir degil`. `/hysdeploy/<ns>` sembolik bağsa `FAIL`.
5. Paket HEAD isteği 200 dönüyor mu. Değilse `FAIL paket bulunamadi ya da erisilemiyor (HTTP ...)`.
6. `Content-Type` `application/zip`, `application/x-zip-compressed` ya da `application/octet-stream` mı. Parametre (`; charset=...`) ve büyük/küçük harf yok sayılır. Değilse `FAIL paket ZIP degil (Content-Type: ...)`.
7. `Content-Length` (varsa) `spi_max_zip_mb` içinde mi. Değilse `FAIL paket cok buyuk`.
8. `/config`: adresler sırayla denenir, ilk geçerli olan alınır (sonrakilere gidilmez). Bir adres geçerlidir:
   - `curl` yalnız `https` (yönlendirme de yalnız `https`, en çok 3), `--max-time 30`, `--max-filesize 1 MB`; `-k` yalnız `spi_validate_certs: false` iken;
   - HTTP 200 (son yönlendirmenin durum kodu, `-D` başlıklarından), yanıt boş değil, en çok 1 MB. `--max-filesize` yalnız Content-Length bilinen yanıtta işler; eski curl (8.4 öncesi, RHEL 8'de 7.61) chunked yanıtı kesmez. Bu yüzden gövde `head -c` ile en çok 1 MB + 1 bayt okunur: sınırı aşan yanıtın indirmesi orada durur ve `1 MB ustu` sayılır (SPI47);
   - ilk boşluk olmayan karakter `<` değil (HTML: oturum sayfası ya da Nginx hata sayfası);
   - Python `json` ile geçerli JSON (UTF-8, BOM kabul) ve JSON **nesnesi** (dizi ya da tek değer olmaz).

   Hiçbiri geçmezse `FAIL config` ve mesaj `application.json /config'ten alinamadi (1. adres: HTTP 404; 2. adres: HTML dondu (JSON degil))` biçimindedir. Adres mesaja yazılmaz (kurum alan adı Portal DB'sine taşınmasın); içerik hiçbir çıktıya yazılmaz. İçerik koşuya özel bir geçici dizine (`$TMPDIR/.spa_package_cfg.*`, 0700) iner ve betik çıkarken silinir; plan sunucunun kurulum dizinlerine bir şey yazmaz.

JSON denetimi için Python, Ansible'ın o sunucuda bulduğu yorumlayıcıdır (`SPI_PYTHON` = `discovered_interpreter_python`). Yoksa sırayla `/usr/libexec/platform-python`, `python3`, `python` aranır. Hiçbiri yoksa `FAIL config JSON denetimi icin python bulunamadi` (Ansible modül koşturabildiğine göre bir yorumlayıcı vardır).

`config.json` dosyasını ayrıca kopyalamaya gerek yoktur: `nginx_unzip.sh`, `application.json`'u hem `application.json` hem `config.json` olarak kopyalar. Kilitleri de deployment betikleri kendileri alır (`nginx_deploy_lock.sh`).

Betik her yolda tek bir son satır yazar: `RESULT<TAB>status<TAB>step<TAB>mesaj` (`OK | PLAN_OK | SKIP | FAIL`). Çıkış kodu `FAIL`'de 1, diğerlerinde 0'dır. Beklenmeyen çıkışta trap aynı satırı yazar. Mesaja paket adresi, `/config` adresi ve `server_name` konmaz, çünkü kurum adı Portal DB'sine taşınmamalıdır.

## Çıktı

```yaml
spa_package_install_result:
  mode: plan | apply
  op: install | env
  overall: ok | partial | failed
  items:
    - id, namespace, application, op (install | upgrade), version
      hosts: [ { host, status: PLAN_OK|OK|SKIP|FAIL|GERI_ALINDI, step, message } ]
```

`GERI_ALINDI` `env` kipinde ve eşitlemede (`op: upgrade`) gelir: adım düştü ve önceki hal geri alındı. `FAIL` gibi başarısız sayılır, iş düşer. Portal bu durumu tabloya aynen yazar (`spa-paket-kurulum.cjs` `SONUC_DURUM`; bilmediği durumu `FAIL` okur). Erişilemeyen sunucu `FAIL` / `unreachable` olur. `zip_url` ve `config_urls` yayınlanmaz. Playbook OpenShift okumadığı için sonuçta `ocp` alanı yoktur.

## Uygulama .env'i (CORS)

**Sorun (2026-11-29, saha).** `nginx_configuration.sh` (`bmw_nginx/nginx_deployment_spa/files/3-nginx_configuration.sh`) `/hysdeploy/<ns>/<app>/.env` dosyasını `source` eder ve sunucu conf'unun başına CORS map'lerini, uygulama conf'una da `NO_CACHE_JS_FILES` bloğunu bu dosyadan üretir. `.env` yoksa "CORS degiskenleri bos kabul edildi" der ve CORS'u kapalı üretir. Paket kurulumuyla ya da elle kurulan uygulamalarda `.env` hiç yok ya da içinde `ACCESS_CONTROL_*` olmayan genel bir şablon var; bu uygulamalar tarayıcıda CORS hatası alıyor.

**Yönetilen anahtarlar.** Yalnız betiğin gerçekten okuduğu beş anahtar yazılabilir (girdi kapısı `spi_env_keys`, betik `ENV_ALLOWED`):

| Anahtar | Betikte nereye gider | Kural |
|---|---|---|
| `ACCESS_CONTROL_ALLOW_ORIGIN` | origin, max-age ve credentials map'leri: `~*^https?:\/\/(<değer>)$` | `*` ya da `\|` ayrımlı seçenekler. Öğe: harf, rakam, `-` `_`, kaçışlı nokta `\.`, `:port`, sınıf `[...]` (içinde yalnız `a-z` `A-Z` `0-9` aralıkları, harf / rakam / `_` / `\.` ve sonda `-`). `? * +` yalnız bir öğeden ya da gruptan sonra. Grup `( \| )` tek düzey, dengeli, boş seçeneksiz. Örnek: `portal\.example\.com\|([a-z0-9-]+\.)?ops\.example\.com:8443` |
| `ACCESS_CONTROL_ALLOW_METHODS` | `map '<değer>' $allowed_methods_...` | büyük harfli yöntemler virgülle (`GET, POST, OPTIONS`) ya da `*` |
| `ACCESS_CONTROL_ALLOW_HEADERS` | `map '<değer>' $allowed_headers_...` | başlık adları virgülle (`Content-Type,Authorization`) ya da `*` |
| `ACCESS_CONTROL_ALLOW_NULL_ORIGIN` | `true` ise origin map'ine `null 'null';` | `true` ya da `false` |
| `NO_CACHE_JS_FILES` | uygulama conf'undaki no-cache bloğu | harf, rakam, `. _ -` ve `\| * + ? ( )` (betiğin `no_cache_js_re` kuralı) |

`ACCESS_CONTROL_ALLOW_CREDENTIALS` yönetilmez: betik onu okumaz, origin'den türetir. Değerler metindir (`true` de tırnaklı), en çok 2048 karakter.

**Değer kuralları ve nedenleri.** Elle yapılan ilk düzeltmede şu hatalar bulundu; kapı ve betik bunları reddeder, değeri **sessizce dönüştürmez**:

| Hata | Neden reddedilir |
|---|---|
| `https://` şeması | Betik değeri zaten `~*^https?://( ... )$` içine koyar; sonuç `https://https://...` olur, hiçbir origin eşleşmez. |
| `:443` (ya da `:80`) | Tarayıcı varsayılan portu `Origin` başlığına yazmaz; `...:443` hiç eşleşmez. Varsayılan olmayan port (`:8443`) geçerlidir. |
| `\|\|`, başta ya da sonda `\|`, `(a\|)` | Boş seçenek boş origin'le de eşleşir; niyet bu değildir. |
| Kaçışsız nokta (`portal.example.com`) | Değer regex'tir: `.` her karakterle eşleşir (`portalXexample.com` da geçer). Güvenlik gevşekliği. Her nokta `\.` yazılır. Kapının hata mesajı önerilen kaçışlı değeri yazar (kendiniz girersiniz). |
| Tipografik tırnak (‘ ’ “ ”), ASCII dışı karakter | Kopyala-yapıştır kalıntısı; değerin parçası olur. |
| Tek / çift tırnak, `$`, ters tırnak, satır sonu, sekme | `.env` tek tırnaklı (`KEY='değer'`) yazılır ve `source` edilir; bu karakterler dosyayı bozar ya da komut çalıştırır. |
| Serbest aralık (`[+-z]`), dengesiz parantez (`a)\|(x`), iç içe grup, `[^...]` | Betik değeri hiç denetlemeden `~*^https?://( ... )$` içine koyar. `[+-z]` aralığı `.`, `:`, `/`, harf ve rakamı kapsar; `)\|(` dış grubu kapatıp çapasız bir seçenek açar. İkisi de **her origin**'le eşleşir: `Access-Control-Allow-Origin` yankısı ve credentials `'true'` döner, `*`'tan da gevşektir. |
| Niceleyiciyle başlayan seçenek (`*\.example\.com`, `a\|?b`, `**`), `(?` ve `(*` | PCRE "nothing to repeat" / verb hatası: `nginx -t` her sunucuda düşer, iş geri alınır. Alan adı jokeri `*.` yerine `[a-z0-9-]+\.` yazılır (kapının önerisi de budur); `.*` yerine `[a-z0-9\.-]*`. |

Desenler girdi kapısında (`spi_env_*_re`) ve betikte (`ENV_*_RE`) **birebir aynıdır**; SPI60 bunu denetler (SPI52 kalıbı). Python `re`'nin `$`'ı sondaki satır sonunu kabul ettiği için kapı ayrıca `değer == değer | trim` ister (SPI62).

**`*` ve credentials.** `ACCESS_CONTROL_ALLOW_ORIGIN='*'` ile betik `Access-Control-Allow-Origin: *` ve `Access-Control-Allow-Credentials: true` üretir. Tarayıcı (Fetch standardı) kimlik bilgili isteği (cookie, `credentials: 'include'`, `withCredentials`) `*` yanıtıyla **reddeder**. Uygulama kimlik bilgisi gönderiyorsa `*` CORS hatasını gidermez ve doğrulama yine `OK` der (doğrulama `Origin`'siz istekle `*` bekler); somut origin listesi verin.

**Boş değer = sil.** `env` içinde bir anahtar boş metinle (`''`) verilirse o anahtarın bütün satırları (`export` önekli olanlar dahil) `.env`'den silinir. `env`'de hiç verilmeyen yönetilen anahtara dokunulmaz.

**Kanonik satır.** Yönetilen satır `.env`'de tek tanım ve tam olarak `KEY='değer'` (ya da `$`, ters tırnak, `\\` içermeyen `KEY="değer"`) değilse, değer metin olarak aynı görünse de değişiklik sayılır ve `KEY='değer'` olarak yeniden yazılır (plan satırında `[kanonik degil: ...]`). Neden: `nginx_configuration.sh` `.env`'i `source` eder. Tırnaksız `KEY=a\.b|c\.d` bir boru olarak koşar ve değer boş kalır; tırnaksız `KEY=a\.b` ise `a.b` olur (kaçışsız nokta). Tırnaksız, `export` önekli, tekrarlı, CRLF ya da satır sonu yorumlu satırlar bu yüzden kanonik sayılmaz. Kalemde **verilmeyen** bir `ACCESS_CONTROL_*` anahtarı kanonik değilse iş durur (`FAIL ... kanonik degil ...; kalemin env'inde ... verin`): `source`'un ne üreteceği tahmin edilmez. Kalemde verilmeyen `NO_CACHE_JS_FILES` kanonik olmayabilir; betik onu metin olarak okur.

### `spi_op: install` + `env`

İlk kurulumda kalemde `env` varsa `.env`, `application.json`'dan sonra ve deployment adımlarından **önce** yazılır (yalnız boş olmayan yönetilen satırlar, 0644); `nginx_configuration.sh` onu okur. Kurulum düşerse indirilen dosyalarla birlikte silinir. `env` yoksa davranış öncekiyle birebir aynıdır. Portal'ın kalem üretimi (`server/nginx-console/spa-paket-kurulum.cjs` `kalem`, Glomo dışı filo da aynı kurucu) `env` ve `spi_op` göndermez (SPI61).

### `spi_op: env` (kurulu uygulama)

Aynı AWX şablonu, aynı `spi_allowed_hosts` kapısı. Paket indirilmez, `/config` çekilmez (kalem biçimi aynı kaldığı için `config_urls` yine zorunludur; kullanılmaz).

Koşullar (bugünkü `SKIP` koşullarının tersi): uygulama dizini, iki conf ve `/hysdeploy/<ns>/<app>` **var** olmalı; biri yoksa `SKIP kurulu degil`. Kurulu sürüm, uygulama dizinindeki `.version`'dır (`nginx_unzip.sh` en son yazar, `nginx_rollback.sh` de geri alınan sürümü oradan okur). Kalemdeki `version` kurulu sürümle aynı değilse `FAIL surum uyusmazligi` ve hiçbir şey değişmez (tahmin yok). `<sürüm>.zip` paket dizininde olmalıdır (`nginx_configuration.sh` yoksa 58 ile düşer).

`plan` hiçbir şey yazmaz. Log satırları yönetilen anahtarların farkını verir (`ENV <anahtar>: '<mevcut>' -> '<istenen>'`, `(yok)`, `(silinecek)`, `(ayni)`); `.env`'in **diğer satırları hiçbir çıktıya yazılmaz** (sır olabilir). Sonuç `PLAN_OK CORS DEGISECEK: <anahtarlar>; .env var|yok, kurulu surum <s>` ya da `SKIP DEGISIKLIK YOK`. Sunucu conf'u birleştirmeden sonraki origin / methods / headers / null değerlerini yansıtmıyorsa (`.env` elle düzeltilmiş, conf yeniden üretilmemiş) da değişiklik sayılır: `CORS DEGISECEK: conf yeniden uretilecek`. `NO_CACHE_JS_FILES` conf'ta denetlenmez.

Plan, apply'ın düşeceği durumları da önceden `FAIL` verir (hiçbir şey değişmez):

- paket dizini bu kullanıcıyla yazılabilir değil (mesajda sahip / izin): `.env` configuration adımından önce yazılır;
- sunucu conf'unda `server_name` ya da `listen <IP>:443` okunamıyor: doğrulama yapılamazdı;
- conf'taki listen IP, `hostname -I`'in ilk IP'si değil. `nginx_configuration.sh` iki conf'u şablondan **baştan** üretir (`listen` = `hostname -I` ilk IP; intranet / freelane / mrp kuralları). Elle eklenmiş location ya da farklı listen IP kaybolurdu. Elle akışta da aynısı oluyordu; `env` kipi bu durumda durur, elle bakılır.

`apply`:

1. Uygulama kilidi: `nginx_deploy_lock.sh`'in uygulama kilidiyle **aynı** dizin ve owner biçimi (`/vhosting/HYSUXSCRIPTS/.app.lock/<ns>/<app>/owner`: `job= step=spa_package_env host= pid=`). Böylece aynı uygulamada pipeline'ın `nginx_unzip.sh`, `nginx_rollback.sh`, `nginx_delete.sh` ve toplu sıkıştırma işleriyle sıralıdır (biri sürerken `.version` / conf değişip env işinin geri alması yeni conf'u ezmez). Kilit bütün iş boyunca tutulur. `nginx_configuration.sh`, `nginx_syntax_check.sh` ve `nginx_reload.sh` uygulama kilidi istemez, sunucu kilidini kendileri alır: kilit sırası kütüphanenin kuralıdır (uygulama, sonra sunucu), kilitlenme olmaz. Canlı sahip varsa en çok 120 sn beklenir (`SPI_ENV_LOCK_WAIT`), sonra `FAIL`. Karar (al / sahipsizi kaldır) `.app.lock/.mutex` flock'u altında verilir. Sahipsiz kilit (aynı host'ta pid yaşamıyor ya da owner 30 sn'dir yazılmamış) önce benzersiz gizli ada taşınır, sonra silinir: iki işin biri diğerinin yeni aldığı kilidi silemez. Kütüphane `source` edilmez, çünkü kendi EXIT / TERM trap'lerini kurar ve betiğinkileri ezerdi.
2. Kilit altında durum yeniden okunur; değişiklik yoksa hiçbir şey yazılmaz, reload edilmez (`SKIP`).
3. `.env` varsa yedeği `.env.bak-<job>` (`cp -p`, içerik karşılaştırılır).
4. Birleştirme: değişen yönetilen anahtarın ilk satırı yeni değerle değişir, aynı anahtarın sonraki satırları (`export` önekli olanlar dahil) düşer, `.env`'de olmayan anahtar sona eklenir. **Diğer bütün satırlar birebir kalır.** Yazım atomiktir: aynı dizinde geçici dosya (`cp -p`; izin korunur, yeni `.env` 0644), içerik doğrulanır, `mv`.
5. `nginx_configuration.sh` → `nginx_syntax_check.sh` → `nginx_reload.sh` (`prod <ns> <app> <sürüm> portal / <job>`).
6. Doğrulama: `server_name` ve listen IP üretilen conf'tan; `/` 200 (reload yarışı: geçici kodlar 60 sn denenir). Origin `*` ise `Origin`'siz istekte `Access-Control-Allow-Origin: *` beklenir. Değer üst düzey `|` ile bölünür (grup içindeki `|` bölmez); somut olan (yalnız harf, rakam, `-`, `\.`, `:port`) ilk seçenek için `Origin: https://<seçenek>` gönderilir ve aynı değer dönmelidir. Uygulama zaten kurulu olduğundan eski worker da `/` için 200 döner; yankı 60 sn boyunca yeniden denenir. Somut origin yoksa yankı denetlenmez ve mesaj bunu söyler.
7. `nginx_cleanup_backup.sh` (pipeline'ın son adımı). Conf yedeklerinin yanında paket dizininde en yeni 3 dışındaki `*.zip`'leri de siler: yalnız CORS değiştiren bir iş de eski paketleri temizler. `.env.bak-<job>` kalır. En yeni 3 `.env.bak-<rakam>` dışındakiler silinir: yedekler `.env`'in diğer (sır olabilecek) satırlarını da taşır, sınırsız birikmesin.

Hata olursa: `.env` yedeği geri konur (yedek yoksa yeni `.env` silinir), conf'lar `nginx_configuration.sh`'in aldığı `<conf>_<job>` yedeklerinden geri konur, reload başlamışsa `nginx_syntax_check.sh` + `nginx_reload.sh`. Hepsi başarırsa `GERI_ALINDI`, geri alma da düşerse `FAIL ... geri alma BASARISIZ ... elle inceleyin`.

**Neden `nginx_rollback.sh` değil.** `nginx_rollback.sh` uygulama dizininin `<app>_<job>` yedeğini ister. Bu yedeği yalnız `nginx_unzip.sh` alır; yalnız configuration koşan bir işte yedek yoktur ve betik `49` ile düşer. Üstelik yalnız uygulama conf'unu geri alır; CORS map'leri ise sunucu conf'undadır. Elle akıştaki `nginx_rollback.sh prod ... / <job>` adımı bu yüzden çalışmaz.

**Elle geri dönüş** (sunucuda `www` olarak; `J` = AWX job numarası):

```bash
cd /hysdeploy/<ns>/<app> && cp -p .env.bak-$J .env      # .env yoktuysa: rm .env
cp -p /usr/nginx/conf.d/<app>-<ns>.conf_$J /usr/nginx/conf.d/<app>-<ns>.conf
cp -p /usr/nginx/conf.d/application-confs/<app>-<ns>.conf_$J /usr/nginx/conf.d/application-confs/<app>-<ns>.conf
S=/vhosting/HYSUXSCRIPTS
$S/nginx_syntax_check.sh prod <ns> <app> <sürüm> portal / $J && $S/nginx_reload.sh prod <ns> <app> <sürüm> portal / $J
```

İş başarıyla bittiyse `<conf>_<job>` yedekleri `nginx_cleanup_backup.sh` ile silinmiştir; o zaman geri dönüş `.env.bak-<job>`'u geri koyup aynı kalemle `spi_op: env` koşturmaktır. Conf **asla** sunucular arasında kopyalanmaz (listen IP her sunucunun kendisi).

**AWX'ten elle başlatma** (Portal ekranı bu turda yok). Şablonu AWX'ten başlatın, Extra variables:

```yaml
spi_mode: plan
spi_op: env
spi_items:
  - id: <namespace>/<uygulama>
    namespace: <namespace>
    application: <uygulama>
    version: <kurulu sürüm>
    cluster: <cluster>
    hosts:
      - <NGINX SUNUCUSU>
    config_urls:
      - https://<route host>/config
    env:
      ACCESS_CONTROL_ALLOW_ORIGIN: '<izinli host 1>\.<alan>|<izinli host 2>\.<alan>'
      ACCESS_CONTROL_ALLOW_METHODS: 'GET, POST, OPTIONS'
      ACCESS_CONTROL_ALLOW_HEADERS: 'Content-Type,Authorization'
```

YAML'da değeri tek tırnakla yazın (`\.` kaçışı korunur). Önce `plan` ve **tek sunucu** (`hosts` listesinde yalnız bir sunucu): farkı okuyun, sonra aynı kalemle `spi_mode: apply`, ardından diğer sunucular. Tarayıcıdan bağımsız doğrulama sunucuda:

```bash
curl -sk -D - -o /dev/null -H "Origin: https://<izinli origin>" --resolve "<server_name>:443:<listen ip>" https://<server_name>/
```

> **Sahada doğrulanmadı (2026-11-29).** `env` kipi ve kalemdeki `env` sahte araçlarla test edildi (SPI60–SPI78; gerçek bash, gerçek Python + Jinja kapı değerlendirmesi). Gerçek AWX ve Nginx sunucusunda henüz koşmadı; gerçek `ansible-playbook` koşumu (`spa-package-install-kosum.test.js`) `env` kipini henüz kapsamıyor. İlk koşu `plan`, tek kalem, tek sunucu olmalıdır. Sahada özellikle bakılacaklar: `.env`'in sahibi `www` değilse (`nginx_configuration.sh` her koşuda `dzdo chown -R www.` yapar) `cp -p` sahipliği taşımaz, yeni `.env`'in sahibi `www` olur; `/vhosting/HYSUXSCRIPTS/.app.lock`'a `www`'nin yazabildiği ve `flock`'un bulunduğu; `hostname -I` ilk IP'sinin conf'taki listen IP olduğu; kapının fail mesajındaki önerilen origin'in gerçek Ansible Templar'dan aynı çıktığı.

## Eşitleme (`op: upgrade`)

**Neden (2026-12-04, kullanıcı kararı Q1 / I29 / I58).** Nginx'teki sürüm OpenShift'te koşan sürümden ya da filoda sunucudan sunucuya farklı olabiliyor. Portal'ın SPA Uygulamaları ekranındaki "Eşitle" düğmesi, OpenShift'teki doğru sürümü filonun bütün sunucularına getirir. Doğru sürüm Portal'da seçilir (kur ile aynı kural: PROD okuması, 3 saatten eski `bayat` ve PROD cluster'ları arası farklı etiket engel); playbook sürümü yeniden okumaz.

Aynı AWX şablonu, aynı girdi kapıları (50 kalem, 8 sunucu, `spi_allowed_hosts`, desenler), aynı Portal kapıları (plan → `PROD` onayı → uygula, 2 saat, eşzamanlı iş, 24 saatlik yakın kurulum). Kalemde `op: upgrade`; betiğe `SPI_ITEM_OP` olarak gider.

Sunucuda üç durum:

| Durum | Ne yapılır |
|---|---|
| Uygulama dizini ve iki conf **hiç yok** | İlk kurulum yolu (yukarıdaki adımlar ve geri alma birebir). Paket dizini varsa yine `SKIP`. |
| Uygulama dizini, iki conf ve paket dizini **var** | Güncelleme (aşağıda). |
| Yalnız bir kısmı var | `FAIL check yarim kurulum (eksik: ...)`; hiçbir şey değişmez, elle bakılır. |

Güncelleme `plan` (sunucuya hiçbir şey yazmaz), sırayla:

1. Deployment betikleri ve `nginx_rollback.sh` var mı.
2. Kurulu sürüm (`/usr/nginx/applications/<ns>/<app>/.version`; `nginx_unzip.sh` en son yazar, `nginx_rollback.sh` geri alınan sürümü oradan okur). Okunamazsa ya da biçim dışıysa `FAIL`; kalem sürümüyle aynıysa `SKIP zaten hedef surumde`.
3. Bu job'un yedek adları boş mu: `<app>_<job>`, `<conf>_<job>` (iki conf), `.application.json.bak-<job>`.
4. Paket dizini, `conf.d` ve `application-confs` bu kullanıcıyla yazılabilir mi; conf'lar ve mevcut `application.json` okunur, düzenli dosya mı.
5. Paket: `<sürüm>.zip` paket dizininde varsa indirilmez, `unzip -t` ve kökte `index.html` denetlenir; yoksa HEAD (ilk kurulumla aynı).
6. `/config` (ilk kurulumla aynı).

`PLAN_OK esitlenebilir: kurulu <eski> -> <yeni>, ...`.

Güncelleme `apply`:

1. Paket (yoksa) indirilir: `.part` → `unzip -t` → kökte `index.html` → `<sürüm>.zip` (`mv -n`).
2. Uygulama kilidi alınır (`env` kipiyle aynı: `nginx_deploy_lock.sh`'in `<HYSUXSCRIPTS>/.app.lock/<ns>/<app>` dizini, en çok `SPI_ENV_LOCK_WAIT` = 120 sn beklenir). Alınamazsa indirilen paket silinir, `FAIL check ayni uygulamada baska bir is suruyor ...`; hiçbir şey değişmez. Kilit 3. ve 4. adımlar (yedek, `application.json`, yeniden denetim) boyunca tutulur ve deployment adımlarından **önce** bırakılır: `nginx_unzip.sh` ve `nginx_rollback.sh` uygulama kilidini kendileri alır (tutulsaydı bekleyip 59 ile düşerlerdi). Bırakma ile `nginx_unzip` arasındaki kısa pencerede başka bir deployment araya girerse `nginx_unzip.sh` kendi yedeğini alır; sonuç doğrulamada (`.version`) görülür.
3. Yedekler: `application.json` → `.application.json.bak-<job>`; iki conf → `<conf>_<job>` (`cp -p`, içerik karşılaştırılır). Uygulama conf'unun yedeği `nginx_rollback.sh`'in geri alacağı addır (`nginx_configuration.sh` de aynı adla aynı içeriği yazar); sunucu conf'unu `nginx_rollback.sh` geri almaz, bu yedekten betik geri koyar.
4. `/config` içeriği birebir `application.json` olarak yazılır (atomik).
5. Kurulu sürüm yeniden okunur: araya başka bir deployment girdiyse durur (yalnız betiğin yazdıkları geri alınır). Kilit bırakılır.
6. `nginx_pre_deployment` → `nginx_unzip` (canlı dizini `<app>_<job>`'a taşır: `nginx_rollback.sh`'in yedeği) → `nginx_configuration` → `nginx_syntax_check` → `nginx_reload` (`prod <ns> <app> <sürüm> portal / <job>`).
7. Doğrulama: `.version` yeni sürüm; `server_name` ve listen IP üretilen conf'tan; `/` ve `/config` 200 (reload yarışı: geçici kodlar 60 sn denenir).
8. `nginx_cleanup_backup`; `.application.json.bak-<job>` silinir. `OK esitlendi: <eski> -> <yeni>, ...`.

**Geri alma (uygulama silinmez, `nginx_delete.sh` çağrılmaz).** Deployment adımı ya da doğrulama düşerse:

- `<app>_<job>` ya da bu job'un rollback izi varsa `nginx_rollback.sh prod <ns> <app> <sürüm> portal / <job>` (canlı dizin ve uygulama conf'u eski haline). Yoksa (ör. `pre_deployment` düştü, ya da `nginx_unzip.sh` paketi açmadan durdu) uygulama dizini değişmemiştir, çağrılmaz.
- İki conf `<conf>_<job>`'dan geri konur (farklıysa).
- `application.json` yedekten geri konur (yedek yoksa yeni dosya silinir); indirilen paket silinir.
- Reload başladıysa `nginx_syntax_check` + `nginx_reload`.
- `.version` önceki sürüm mü denetlenir.

Hepsi başarırsa `GERI_ALINDI` (mesaj `geri alindi: onceki surum <eski> (...)`), conf yedekleri silinir. Biri düşerse `FAIL ... geri alma BASARISIZ: ... - elle inceleyin (nginx_rollback.sh prod <ns> <app> <sürüm> portal / <job>; <conf>_<job> yedekleri)`; yedekler bırakılır. İndirme / yedek / yazım aşamasında düşerse yalnız betiğin yazdıkları geri alınır (`FAIL`). TERM/INT (süre sınırı, iş iptali) aynı geri almayı çalıştırır; geri alma sırasında gelen ikinci sinyal geri almayı yeniden başlatmaz, mesaj elle incelemeyi söyler. Sonuç satırı hiç gelmezse (KILL) apply mesajı `nginx_rollback.sh` komutunu ve conf yedeklerini söyler.

Dış süre sınırı en kötü yola göre: `60 + 90 + indirme + 9 × (adım + 10) + 40 + 120 + 120` (5 kurulum adımı + `nginx_rollback` + syntax_check + reload ve pay); KILL payı `indirme + 3 × adım + 60` (TERM'deki geri alma).

**Internet filoları (Glomo, Glomo dışı; 2026-12-04).** Internet sunucusunda uygulama çoğunlukla servis vhost'undaki (`conf.d/<SERVIS>-<ORTAM>.conf`) bir `location` ile sunulur; o location'ın include ettiği `application-confs/<servis>-<app>-<ns>.conf`'u Nginx Ops yazar. Betik ise kurulu sunucuda uygulamanın **kendi** iki conf'unu (`conf.d/<app>-<ns>.conf`, `application-confs/<app>-<ns>.conf`; pipeline deployment'ının `nginx_configuration.sh` ile yazdıkları) ister. Bu yüzden Portal internet filosunda:

- kendi iki conf'u Nginx Hub dökümünde olan sunucuyu eşitler (sürümü farklıysa hedef);
- kendi conf'u olmayan, yalnız servis vhost'undan sunulan sunucuyu hedef **yapmaz** (`servis-vhostu` uyarısı; betiğe gitseydi `FAIL check yarim kurulum` derdi);
- uygulaması hiç olmayan internet sunucusunu hedef **yapmaz** (`internet-ilk-kurulum` uyarısı): ilk kurulum yolu `nginx_configuration.sh` ile intranet şablonlu ayrı bir vhost yazardı, servis vhost'una location eklemezdi; uygulama internet servisinden sunulmazdı ama doğrulama (o vhost'un `server_name` / IP'si) `OK` derdi. Tanım Nginx Ops ile yapılır.

Kalemde bu ayrım yoktur: elle başlatılan bir işte `op: upgrade` kalemi internet sunucusunda uygulama yoksa ilk kurulum yoluna düşer. Sahada doğrulanmadı (2026-12-04): internet sunucularında pipeline'ın kendi conf'ları yazıp yazmadığı ilk `plan` koşusunda görülür.

**Sınırlar.** `nginx_unzip.sh` paket dizininde en yeni 3 zip'i bırakır: eski sürümün zip'i silinmiş olabilir (geri dönüş canlı dizin yedeğinden olduğu için etkilemez, ama sonra yalnız `configuration` koşan işler o sürümle 58 alır). `nginx_configuration.sh` iki conf'u şablondan baştan üretir (pipeline deploy'uyla aynı; elle eklenmiş location kaybolur). `.env`'e dokunulmaz.

> **Sahada doğrulanmadı (2026-12-04).** Eşitleme sahte araçlarla test edildi (SPI79–SPI89; gerçek bash, gerçek Python + Jinja op kapısı). Gerçek AWX ve Nginx sunucusunda henüz koşmadı; gerçek `ansible-playbook` koşumu (`spa-package-install-kosum.test.js`) eşitlemeyi kapsamıyor. İlk koşu `plan`, tek kalem, tek filo olmalıdır. **Sahada yapılacaklar:** (1) internet filoları eşitlenecekse AWX şablonundaki `spi_allowed_hosts` o sunucularla güncellenir; (2) `spa_package_install.yml` ve `files/spa_package_host.sh` AWX projesine **birlikte** senkronlanır (yalnız playbook giderse eski betik `SPI_ITEM_OP`'u yok sayar ve kurulu uygulamada `SKIP zaten kurulu` der).

## Bilinen sınırlar

- İçerik, uygulamanın **o an** `/config`'te sunduğu dosyadır. ConfigMap değiştirilip pod yeniden başlatılmadıysa eski içerik gelir.
- Route DNS'i zaten Nginx'i gösteriyorsa (geçiş yapılmışsa) `/config` OpenShift'ten değil Nginx'in kendisinden gelir. Uygulama Nginx'te kurulu değilse yanıt 404 ya da HTML olur ve satır `FAIL config` olur.
- Sürüm playbook'ta yeniden doğrulanmaz. Portal kullanılan PROD okuması 3 saatten eskiyse kalemi kurdurmaz; uygulamada ayrıca sürüm plandakiyle aynı olmalıdır.
- `/config` isteği kurulacak Nginx sunucusundan çıkar; sunucunun route adreslerine HTTPS ile erişimi yoksa satır `FAIL config ... erisilemedi (curl rc=...)` olur.
- Keşif route'un yolunu (`spec.path`) tutmaz. Yol tabanlı bir route'un adresi başka bir uygulamanın route'unda da görünüyorsa Portal o adresi kullanmaz (yukarıda). Aynı host'u paylaşan diğer route keşifte yoksa (ör. platform namespace'inde) bu ayırt edilemez; içerik yine yalnız JSON nesnesi denetiminden geçer, uygulamayla ilişkisi denetlenmez.
- `/config` yönlendirmeyi (yalnız `https`, en çok 3) izler. Yönlendirmenin gittiği adres yukarıdaki host kuralından geçmez; route'u ve pod'u denetleyen biri isteği başka bir `https` adresine yönlendirebilir ve dönen JSON nesnesi `application.json` olur. Yönlendirmeyi kapatmak (2026-11-23 kararı "https-only redirect" diyor) kullanıcıya sorulacak açık bir karardır.

## Hata ve geri alma notları

Deployment adımı ya da doğrulama düşerse geri alma yalnız hedef **bu koşunun** ise yapılır:

| Durum | Ne yapılır | Mesaj |
|---|---|---|
| `/usr/nginx/applications/<ns>/<app>/.version` planlanan sürümü taşıyor | `nginx_delete.sh <ns> <app>`. Betiğin açtığı `/hysdeploy/<ns>` boş kaldıysa o da silinir. | `geri alma: nginx_delete.sh rc=0 ...` |
| Uygulama dizini yok, ama var olan conf'lar bu uygulamanın dizinini gösteriyor (sunucu conf'u için: bu uygulamanın app conf'unu `include` ediyor) | `nginx_delete.sh <ns> <app>` | aynı |
| Uygulama dizini de conf'lar da hiç oluşmamış (ör. `pre_deployment` düştü) | Yalnız betiğin indirdiği dosyalar silinir; `nginx_delete.sh` çağrılmaz | `geri alma: hedef olusmamisti, indirilen dosyalar silindi` |
| Uygulama dizininin yanında başka bir işin unzip yedeği (`<app>_<job>`, job bu koşu değil) var: aynı sürümü kuran başka bir deployment araya girmiş | **Hiçbir şeye dokunulmaz** | `geri alma yapilmadi: ... baska bir isin yedegi var: <app>_<job>` |
| Diğer her durum (`.version` başka ya da yok, conf başka yeri gösteriyor) | **Hiçbir şeye dokunulmaz** | `geri alma yapilmadi: hedef baska bir surec tarafindan degistirilmis (...) - elle inceleyin` |

Geri almanın sınırları:

- `.version` dosyasını `nginx_unzip.sh` en son yazar. `unzip` adımı yarıda düşerse uygulama dizini `.version` olmadan kalır. Bu durumda geri alma yapılmaz; mesaj elle incelemeyi söyler (`nginx_delete.sh <ns> <app>`).
- `nginx_delete.sh`, `/hysdeploy/<ns>/<app>` dizinini de siler. Bu dizin kurulumdan önce varsa iş zaten `SKIP` olur; pipeline'ın yüklediği paket bu yüzden silinmez. `nginx_delete.sh` yedeği `/sw` altına alır; ayrıntı için bmw_nginx README "Uygulama silme" bölümüne bakın.
- Geri alma da düşerse mesaj `geri alma BASARISIZ: nginx_delete.sh rc=<n>` olur. Bu durumda sunucu elle incelenir.
- **Kesinti (2026-11-24):**
  - Dış süre sınırı betiğin iç bütçesinden türetilir: `60 + 90 + indirme + 9 × (adım + 10) + 40 + 120 + 120` (2026-12-04: eşitlemenin geri alma adımları için 7'den 9'a). KILL payı `indirme + 3 × adım + 60` geri almaya yeter.
  - Deployment adımları arka planda başlar ve `wait` ile beklenir; TERM/INT (süre sınırı, iş iptali) geldiğinde adım durur ve hedef bu koşununsa `nginx_delete.sh` ile geri alınır. Eskiden bash adım bitmeden trap'i çalıştırmıyordu; KILL gelince sunucuda yarım kurulum kalıyordu.
  - SIGPIPE ve SIGHUP yok sayılır: çıktıyı okuyan taraf giderse (iş iptali, SSH kopması) betik ölmez; kurulum ya tamamlanır ya geri alınır.
  - Buna rağmen sonuç satırı gelmezse (KILL), apply mesajı `nginx_delete.sh <ns> <app>` ile incelemeyi söyler.
- Aynı iş tekrar koşturulursa `SKIP` döner: yarım kalan kurulum, hedefi oluşturduysa üzerine yazılmaz.

## Tuzaklar

- Playbook'ta `#` yorum satırı ve `{{ }}` içinde kaçışlı tırnak yoktur. Sekme karakteri play değişkeni `spi_tab` olarak YAML'da tanımlıdır.
- Kapılar (plan bağlılığı, PROD onayı, eşzamanlı iş, 24 saat, 3 saatlik bayatlık) Portal'ın paket ucundadır (`server/nginx-console/spa-paket-kurulum.cjs`). Şablon AWX'ten ya da Portal'ın genel "playbook çalıştır" ekranından elle başlatılırsa bu kapılar yoktur; geriye playbook'un kendi kapıları kalır: sunucular `spi_allowed_hosts` alt kümesi, `config_urls` biçimi, `/config` geçerli JSON nesnesi, ilk kurulumda hedef / paket dizini varsa `SKIP`. Sürüm elle başlatmada hiç doğrulanmaz. **Kalemde `op: upgrade` varsa `SKIP` yoktur:** tam kurulu uygulama kalemdeki sürüme çekilir (geri ya da ileri; OpenShift sürümü, 24 saat ve plan bağı Portal'da olduğu için elle başlatmada hiçbiri yoktur) ve internet sunucusunda uygulama yoksa ilk kurulum yolu koşar (yukarıda "Internet filoları"). Şablonu elle başlatmayın; AWX'te yalnız Portal'ın kullanıcısına yetki verin.
- Bekçi: `server/ansible/__tests__/spa-package-install.test.js` (SPI1-SPI22, SPI28-SPI34, SPI41-SPI89; SPI60-SPI78 uygulama `.env`'i, SPI79-SPI89 eşitleme). SPI49 (TERM) Windows'ta (Git Bash) sinyal gönderilemediği için yerelde düşer; Linux CI'da koşar. Betiği gerçek bash ve gerçek Python JSON denetimiyle, sahte `HYSUXSCRIPTS` / `curl` / `unzip` araçlarıyla koşturur (SPI49 TERM'de geri alma, SPI50 SIGPIPE, SPI51 chunked boyut sınırı, SPI52-SPI58 paket vekili; SPI57 gerçek `curl` ile; SPI58 vekilin CONNECT başlık bloğu).
- Gerçek `ansible-playbook` koşumu: `server/ansible/__tests__/spa-package-install-kosum.test.js` (SK1-SK4: kapı hatası ve temizlik kopmasında sonuç yayını, `@` reddi, yarım kurulum mesajı).
