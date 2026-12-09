# nginx_console — Portal › Nginx Hub (2026-09-19)

Tüm nginx sunucularının konfigürasyon ağacı, dosya içerikleri ve sertifikaları Portal'da; tek
dosya değişikliği Portal'dan push. Portal sunuculara **yalnız Ansible** ile ulaşır, nginx
dosyalarına **www** kullanıcısıyla (dzdo) dokunulur.

## İki job

| Job | Playbook | Ne yapar |
|---|---|---|
| `nginx_console_fetch` | `nginx_console_fetch.yml` | `target_hosts` listesindeki sunucularda `files/nginx_console_dump.sh` (salt okunur): `nginx -t`, `conf.d`+`conf` ağacı (boyut/mtime/sha256), 512 KB altı dosya içerikleri, `ssl_certificate` kullanımları ve `openssl x509` ayrıntıları. Çıktı **ORLABT02 üzerinden** `<console_dir>/raw/<HOST>.txt` (nginx sunucularında /sw yok). |
| `nginx_console_push` | `nginx_console_push.yml` | Tek sunucu, tek dosya (`create`/`update`): `files/nginx_console_push.sh` — yol beyaz listesi (`/usr/nginx/conf.d/`, `/usr/nginx/conf/`), SPA deployment kilidi (`/vhosting/HYSUXSCRIPTS/nginx_deploy_lock.sh` varsa), yedek `conf.d/.console_backup/`, yaz, `nginx -t` (düşerse **geri alır**), `nginx -s reload`; ardından dokum yenilenir. Sonuç `set_stats nginx_console_push_result`. |

Host seçimi `add_host` ile (AWX `limit` template'te prompt-on-launch açık değilse yok sayılır).
`target_hosts` **verilmezse** fetch job'ı tüm nginx filosunu envanterden keşfeder — `nginx_audit`
ve `nginx_metadata` ile aynı betik (`../../bmw_nginx/nginx_metadata/files/get_nginx_hosts.py`,
`dbo.Inventory.nginx_version` dolu olanlar), ORLABT02'de `was` ile. Bu yüzden bu klasör AWX'te
`bmw_nginx` ile aynı projede (gar_bmt_ansible_scripts) durmalı.

## Sık tarama ve süre — nasıl hızlı kalır

Kullanıcı gereksinimi: ekip sunucuda elle değişiklik yapabiliyor, Portal en az **30 dakikada bir** tüm
filoyu görmeli. Üç mekanizma:

1. **Parmak izi ile artımlı dokum** (`force_full` verilmezse): her sunucuda tek kısa komut —
   `conf.d`+`conf` ağacının (boyut, mtime, yol) sha256'sı, `/var/tmp/.nginx_console_fp`'deki son
   dokum iziyle karşılaştırılır; aynıysa dokum ve /sw kopyası **atlanır**. 311 sunucuda tipik koşu:
   1 SSH turu/sunucu + yalnız değişenlerde dokum. Portal'daki "Yenile" ise `force_full: true` gönderir.
2. **AWX Forks**: template'te Forks'u **50** yapın (varsayılan 5 → 311 sunucu 5'erli dalgalar; nginx_audit'in
   30-40 dakikasının asıl sebebi bu + gövde başına çok görev + DB yükleme).
3. **Publish sırasında sha kontrolü**: dokum eski olsa bile push betiği sunucudaki **anlık** sha'yı
   Portal'ın gördüğüyle karşılaştırır; arkadaşınız o dosyayı elle değiştirdiyse iş **durur** (rc 60),
   üzerine yazmaz. Çakışma koruması tarama sıklığından bağımsızdır.

Zamanlama önerisi: fetch template'ine `*/30` schedule, extra vars boş (tüm filo, artımlı).

## Süre

Sunucu başına birkaç saniye; **tüm filo 30–40 dk** (kullanıcı deneyimi, `nginx -T` taramalarıyla aynı).
Portal'daki "Yenile" yalnız seçili sunucuları gönderir; "Tüm filo" düğmesi ve gece zamanlaması
`target_hosts` göndermez → envanter keşfi. Zamanlamak için: fetch template'ine schedule, extra vars boş.

## Kurulum

1. AWX'te iki job template (bu playbook'lar, extra vars prompt-on-launch açık).
2. Admin › Playbook Kayıtları → `nginx_console_fetch` ve `nginx_console_push` satırlarına Template ID.
3. `console_dir` (`/sw/BMW_PORTAL/nginx_console`) yazıcı sunucuda var olmalı, `raw/` altı Portal tarafından okunur
   (`NGINX_CONSOLE_DIR` env ile değiştirilebilir).
4. Yazıcı sunucu iki şablonun **Variables** alanında: `portal_yazici_host: <sunucu>` (kurum sunucu adı repoya
   yazılmaz). Tanımsızsa fetch'in ilk play'i açılmaz, push girdi kapısında durur. Bkz.
   [docs/AWX-KOPYALAMA-HARITASI.md](../../../../../docs/AWX-KOPYALAMA-HARITASI.md) "Kurum değerleri".
5. Sayfa yalnız **Admin**; push ucu sunucu tarafında da Admin'e kapalı.

## Güvenlik notları

- Dokum betiği yalnız `*.conf` döker; adı anahtarla biten conf'u (`…private_key.conf`, `…private-key.conf`, `…privatekey.conf`, `…privkey.conf`) hiç okumaz, anahtar dosyaları (`ssl/`) zaten dökülmez; sertifika için yalnız var/yok. Yalnız dosya adına bakılır: adında `private` geçen sıradan bir conf (ör. `<app>-<ns>.conf` adında `private` geçen bir uygulama) dökülür (2026-12-09; eskiden atlanıyordu ve o sunucunun bütün conf'u "eksik" sayılıyordu).
- Push betiği `..`, sembolik bağ, `.console_backup/` ve beyaz liste dışını reddeder (rc 50).
- `expected_sha256`: Portal'ın gördüğü hal; dosya o arada değiştiyse rc 60 (force ile geçilir).
- Her push `ansible_job_history` + `portal_audit_logs` (`nginx_console`) + sunucuda `conf.d/.console_journal.log`.

## Çıkış kodları (push)

0 ok · 50 yol yasak · 51 içerik/mod · 59 kilit · 60 sha uyuşmazlığı · 61 create ama dosya var ·
62 `nginx -t` düştü (geri alındı) · 63 reload düştü (dosya yeni haliyle kaldı, -t temizdi).

## Konfigürasyon geçmişi (Git benzeri, 2026-09-19)

Ek job/SSH **yok**; dokumdaki sha256'lar kullanılır. Portal her yeni dokumu işlerken:
- dosya içeriklerini **içerik adresli** saklar: `<console_dir>/objects/<sha[0:2]>/<sha>` — aynı içerik
  filoda bir kez (20 sunucudaki aynı vhost = tek blob; ~20-40 MB + değişiklik başına birkaç KB),
- `nginx_hub_file_state` (host,path → son sha) ile karşılaştırıp **yalnız değişen** dosya için
  `nginx_hub_file_history`'ye bir satır yazar (kaynak: `first-seen` / `server` = sunucuda elle /
  `portal-publish` = kim, hangi job / `deleted`). Değişmeyen dosya için satır yok.
- Publish anında `pending=1` satır açılır; dokum aynı sha'yı görünce bağlanır → "Portal publish".
- Dump betiği ağaç satırına `stat %U` (dosya sahibi) ekler: elle değişikliklerde ipucu.

Ekran: dosya panelinde **Geçmiş** (sürümler, fark, şu ankiyle, "bu sürüme dön" → Publish),
üst sekmede **Değişiklikler** (filo geneli akış, kaynak/tarih filtresi, diff). Uçlar:
`GET /history/:host?path=`, `GET /changes`, `GET /blob/:sha`.

## Son görülme ve `nginx -t` (2026-09-22)

- **`raw/_seen.json`**: fetch her koşuda ulaşabildiği (ok) sunucular için `{ "at": <UTC>, "hosts": { "<HOST>": <UTC> } }` yazar;
  mevcut dosya önce okunup **birleştirilir** (seçili host yenilemesi diğerlerinin kaydını silmez). Portal Nginx Hub'da
  **Online = son 2 gün içinde görüldü** (dokum mtime ile bunun büyüğü). Önceden yalnız dokum mtime'ına bakılıyordu ve
  parmak izi değişmeyen (dokumu yeniden yazılmayan) her sunucu 2 gün sonra Offline görünüyordu. Bu dosyanın dolması için
  `nginx_console_fetch` şablonunun **gece zamanlanmış** olması gerekir (tam filo, `target_hosts` boş).
- **`nginx -t`** dump betiğinde estate standardıyla koşar: `dzdo nginx -p /usr/nginx/ -c /usr/nginx/nginx.conf -e /web_log/error.log -t`
  (`nginx_audit_scan.sh`, `nginx_deploy_lock.sh`, `activate.yaml` ile aynı). `www` ile ve `-e`'siz koşunca anahtar dosyaları
  (root:600) / varsayılan error.log yüzünden hemen her sunucu "fail" görünüyordu. dzdo yoksa eski yol denenir.

## Keşif play'i artık **arıza yalıtımlı** (2026-09-27)

`nginx_console_fetch.yml` üç play: **(1)** ORLABT02'de hedef keşfi + `add_host`, **(2)** hedeflerde
dökum, **(3)** localhost'ta toplayıcı (`set_stats`). Play 1 korumasızdı: ORLABT02 ulaşılamazsa ya da
keşif düşerse (örn. `middleware_inventory` henüz koşmamış → 0 host → "Hedef yoksa DUR") Ansible
**NO MORE HOSTS LEFT** ile toplayıcı play'i **atlıyor**, `set_stats` hiç yayınlanmıyordu. Portal iş
sonucunu okuyamadığı için kullanıcıya ham AWX logundan başka bir şey gösteremiyordu — LogX'te
yaşanan AWX #3297277 ile aynı sınıf.

Şimdi:

- Play 1: `ignore_unreachable: true` + tüm görevler tek bir `block` altında, `rescue` sebebi
  `console_discovery_error` fact'ine yazıyor.
- Toplayıcı: `groups['nginx_console_targets'] | default([])` (grup hiç oluşmamış olabilir) ve
  `set_stats` içinde yeni **`discovery_error`** alanı.
- İş yine **kırmızı** biter: `set_stats` yayınlandıktan **sonra** gelen `fail` görevi, hiç döküm
  alınamadığında keşif hatasını mesaja koyar. Sıra önemli — `fail` önce gelseydi iş doğru şekilde
  kırmızı olurdu ama sonuç sözleşmesi yine yayınlanmazdı.

Bu kuralı `playbook-jinja-traps.test.cjs` içindeki **TUZAK 3** bekçisi kilitler.

## Kullanılmayan dosyalar (`@@LOADED`, `@@SSLDIR`; 2026-09-22)

Dokum `conf.d`/`conf` altındaki **her** dosyayı alır; nginx'in gerçekten yüklediğine bakmaz. Bu yüzden
Sertifikalar'da "hiçbir konfigürasyonda kullanılmayan" sertifika görünebiliyordu (eski/yedek conf'ta geçiyor).
Betik artık `dzdo nginx … -T` çıktısındaki `# configuration file <yol>:` satırlarını `@@LOADED` bölümüne, `/usr/nginx/ssl`
altındaki dosyaları (boyut/mtime/yol; **anahtar içeriği asla okunmaz**) `@@SSLDIR` bölümüne yazar ve `ssl/` altındaki
referanssız `.crt/.pem/.cer` dosyalarını da `@@CERT` ile (en çok 300) döker. Portal › Nginx Hub › **Kullanılmayan**:
yüklenmeyen conf dosyaları (yedek kalıbı `<conf>_<job>`, `.bak/.old`, `.console_backup/` ayrı), yalnız yüklenmeyen dosyada
geçen ya da hiç geçmeyen sertifikalar, `ssl/` altında referanssız dosyalar. Sertifikalar sekmesinde "Kullanım" =
yüklü conf'taki kullanım / toplam referans. Eski dokumda `@@LOADED` yok → sunucu "belirlenemedi" (Yenile ile yeni dokum).

## SPA paket özetleri (`@@SPAPKG`; 2026-11-16)

Kullanıcı: *"Glomo sunucularının her zaman ve her şartta eşit olduğunu bilmek istiyorum."* Aynı gün elle
yapılan karşılaştırmada Glomo yeni PROD'da (ORNGXP40/41/48/49, ORNGXAP34/35) 230 uygulamanın 24'ü farklıydı.
Sebepleri:
- deployment'lar bazı sunucuları atlamış;
- aynı sürüm numarasıyla farklı dosyalar vardı;
- elle `nginx_unzip.sh`, `/hysdeploy/.../application.json` olmayan sunucuda config'i silmişti.

**Döküm satırı.** `/usr/nginx/applications/<ns>/<app>/` başına tek satır:
`ns, app, durum (var|yok|okunamadi), version, içerik özeti, config özeti, dosya sayısı, .version zamanı, tanımlı, bayat sıkıştırma`.

- **İçerik özeti:** dosya yolları ve sha256.
  - Hariç: **kökteki** `config.json`, `application.json`, `.version`; ayrıca kaynağı yanında duran `<dosya>.gz/.br` (sıkıştırma çıktısı).
  - Dahil: alt dizindeki `config.json`, pakette kaynaksız gelen dosyalar (`.wasm.br` gibi).
- **Config özeti:** kökteki `application.json` ve `config.json`.
- **Bayat sıkıştırma:** kaynağı kendisinden 5 sn'den fazla yeni (ctime) olan `.gz/.br` sayısı. `gzip_static` eski içeriği
  sunduğu için Portal bunu fark sayar.
- **Okunamadı asla eşit değildir.** Satır `okunamadi` basar ve özet üretilmez, önbelleğe de yazılmaz:
  - www dizine giremiyorsa,
  - bir dosya ya da alt dizin okunamıyorsa,
  - hata dosyası kurulamıyorsa.

  Portal bu durumda "ölçülemedi" der.
- **`applications` dizini yoksa** conf'ların gösterdiği her uygulama `yok` basılır (FARKLI); bölüm sessizce boş kalmaz.
- **`durum=yok`:** bir `*.conf` dizini gösteriyor ama dizin yok (404).
- **`tanımlı=0`:** hiçbir conf dizini göstermiyor (artık dizin).
- **Deployment yedeği** (`<app>_<job>`, kardeş `<app>` varken) yalnız hiçbir conf onu göstermiyorsa atlanır. Gizli dizinler sayılmaz.
- **Symlink (2026-11-23, PR-R; kullanıcı kararı "hedefi izle"):** paket içindeki bağ izlenir (`find -L`).
  - Hedef dosyanın içeriği özete, hedef ağacın satırları ize girer; bağın hedef **metni** de ize girer (yeniden yönlendirme).
  - Eskiden `find -type f` bağı hiç görmüyordu: farklı kütüphanelere giden aynı adlı bağ (`assets -> /paylasilan/<host>/lib`) iki sunucuyu bayt bayt aynı satırla "eşit" gösteriyordu.
  - Kırık bağ ya da döngü `okunamadi` olur.
  - Dışarıya giden bağ çok büyük (ya da NFS) bir ağaca gidebilir:
    - tek gezinti yapılır (`%Y` ile tür);
    - sınır uygulama başına `NGINX_PKG_DOSYA_SINIRI` (50000) **girdidir** (dosya ve dizin; `head` gezintiyi de durdurur);
    - `find` süresi `NGINX_PKG_FIND_SN` (120 sn) ile sınırlıdır (`timeout` varsa).
    - Sınır ya da süre aşılırsa `okunamadi`.
  - Ansible görev sınırları: parmak izi `nginx_console_fp_timeout` (300 sn), döküm `nginx_console_dump_timeout` (1800 sn). Asılan tek sunucu tüm dökümü bekletmez; o sunucu "döküm alınamadı" kaydını alır.
  - Bağsız uygulamada iz eskisiyle aynı kalır (önbellek isabeti korunur; dağıtım sonrası yalnız bağlı uygulamalar yeniden özetlenir).
  - Bekçi: `server/ansible/__tests__/nginx-paket-dokum.test.js` (NP1-NP7, gerçek bash; bash 4+ ve GNU find ister, CI'da koşar).
- **Gizlilik:** dosya ve config içeriği dökülmez, yalnız özet.
- **İlk sürümün açıkları** (aynı gün bağımsız incelemede bulundu):
  - okunamayan dosya ya da dizin özetten sessizce düşüyor, farklı içeriği eşit gösteriyordu;
  - alt dizindeki config.json hiçbir özete girmiyordu;
  - boş bölüm "0 uygulama, eşit" sayılıyordu.
- **Elle betikle uyum:** aynı dosya kümesinde değerler elle kullanılan `glomo_paket_ozeti.sh` ile aynıdır. Alt dizinde
  config.json ya da kaynaksız .gz/.br olan uygulamalarda Portal daha kapsamlıdır.

**Hız.** sha256 yalnız değişen uygulamada hesaplanır. Dosya listesinin (yol, boyut, mtime, **ctime**) izi
`/var/tmp/.nginx_console_pkg_cache.v2`'deki izle aynıysa önceki özet kullanılır. Bu dosya yalnız betiği koşturan
kullanıcıya aitse okunur. ctime `cp -p` ile geri alınamaz; içeriği değişen dosya izi her zaman değiştirir.

**Parmak izi.** Fetch'in "değişiklik var mı" izi artık `/usr/nginx/applications`'ı da kapsar (`.gz/.br` dahil; boyut,
mtime, ctime). Paket değişip konfigürasyon değişmese de döküm alınır. **İlk koşuda** iz formülü değiştiği için tüm filo bir
kez tam dökülür; sonra yine artımlı. 2026-11-23: iz bağları da izler (`find -L`) ve bağ metnini (`find -type l`) katar.
Bağsız sunucuda iz değişmez (gereksiz yeniden döküm yok); bağ yeniden yönlendirilince ya da hedefin içeriği değişince
iz değişir.

**Portal: Nginx Hub › SPA Uygulamaları › Nginx filoları (Internet / Intranet sürüm ve eşitlik sütunları) ve SPA
özeti.** Ayrı "Paketler" ekranı 2026-12-04'te kalktı; kural ortak (`server/nginx-console/paket-tutarlilik.cjs`).
- Filolar: kurum ayarındaki yeni PROD SPA filoları (Glomo, Non-Glomo, Intranet; `filolar.cjs`).
- Bir uygulama **eşit** sayılması için her okunan sunucuda birebir aynı olmalı (okunamayan uygulama ve bayat
  sıkıştırma yok); sunucu son 3 saat içinde görülmüş ve paket bölümü okunmuş olmalı.
- Şunlardan biri varsa sunucu **ölçülemedi** sayılır: eski betikle alınmış döküm (bölüm yok), döküm yok, bayat
  ölçüm, döküm çok büyük.
- Kesin fark (sürüm / dosyalar / config / eksik) her zaman **farklı** gösterilir.

**Dağıtım.** Bu dizin AWX'te `gar_bmt_ansible_scripts/bmw_portal/nginx_console` olarak koşar. Dosyalar Portal'daki
hâlleriyle (LF) taşınmalı. AWX kopyası 2026-11-16'da Portal'dakinden geride bulundu: fetch'te keşif yalıtımı, push'ta
`throttle` yoktu.
