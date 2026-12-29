# BMW Portal

Kurumsal operasyon portalı: Node.js + Express sunucu, React 19 + TypeScript + Vite arayüz. Kalıcı veri
MSSQL'dedir; sürüm değişiminde kayıt ve ayar kaybolmaz.

Modüller: Dashboard, Envanter, Denetim, Nginx Hub, Server Hub, Crypto Hub, LogX, OpsX / ScaleX / FileX /
Telnet, Self Service / Ansible, Performance (Dynatrace / Instana MCP), AI Analist, Nöbet, Admin.

## Geliştirme

```bash
npm run kur                  # tam kurulum: gelistirme/ manifestinden, kökteki node_modules ona bağlanır
cp .env.example .env.local   # değerleri doldurun; her değişken .env.example'da açıklanır
npm run dev:all              # sunucu + arayüz
npm test                     # Node testleri
npm run test:ui              # arayüz testleri (Vitest)
npm run build                # arayüz derlemesi (dist/)
```

İki manifest var:

- `gelistirme/package.json` ve kilidi tek kaynaktır (çalışma zamanı + geliştirme araçları).
- Kökteki `package.json` / `package-lock.json` yalnız çalışma zamanı paketlerini taşır. `npm run manifest`
  bunları `gelistirme/`'den türetir. Kurum taraması kökteki kurulumu tarar; geliştirme aracı oraya girmez.
- Paket ekleme / güncelleme: `cd gelistirme && npm install <paket>`, ardından kökte `npm run manifest`.
  Dependabot PR'ları yalnız `gelistirme/`'i günceller; birleştirmeden önce aynı dalda `npm run manifest`.

Yerel giriş (LDAP kapalıyken) `.env.local`'deki `LOCAL_ADMIN_USER` / `LOCAL_ADMIN_PASS` ile yapılır. Parola
boşsa ya da kullanıcı adıyla aynıysa giriş reddedilir.

## Dağıtım

Çalışma zamanı paketi `npm run paket -- --cikti <dizin> [--zip <dosya.zip>]` ile üretilir:

- geliştirme aracı yok;
- `dist/` önceden derlenmiş ve sha256 manifestli;
- kilit çalışma zamanına budanmış.

Sunucuda (RHEL 8/9; ilk kurulum özetini `deploy/setup-rhel.sh` sonunda yazar):

```bash
./deploy/release.sh prod          # yeni sürümü hazırlık dizininde kurar, sonra kısa kesintiyle değiştirir
./deploy/run.sh prod status       # start | stop | restart | status | logs
./deploy/rollback.sh prod         # bir önceki sürüme döner; --list yalnız gösterir
```

- Kalıcı çalışma için ikisinden biri seçilir, ikisi birlikte kullanılmaz:
  - root yoksa `deploy/install-cron.sh` (cron + watchdog);
  - root varsa `deploy/bmw-portal@.service` (systemd).
- Node 26.12.1: `deploy/install-node.sh` root'suz resmi ikili kurar. Sürüm kurumsal pipeline'daki listeden
  seçilir (`deploy/jenkins/`); hepsini `node-version-readiness.test.js` aynı sürüme bağlar.
- Dağıtım öncesi kontrol: `npm run preflight`.
- Kurumsal nginx 443'ü :3000'e yönlendirir; referans `deploy/BMW_Portal-D.conf`.

**Ortam dosyası ve parolalar**

`.env.<ortam>` dosyasının sahibi portal kullanıcısı (`was`), izni 600 olur. Portal dosyayı okuyamazsa ya da
şifreli bir ayarı açamazsa başlamaz ve sebebini yazar. `restart` ve dağıtım bunu önceden sorar: ayar bozuksa
çalışan portala dokunulmaz.

```bash
./deploy/run.sh prod denetle      # izin, açık kalan parola, eski kopyalar; hiçbir şey değiştirmez
./deploy/run.sh prod sifrele      # açık parolaları yerinde şifreler, ilk seferde anahtarı üretir
./deploy/run.sh prod restart
```

- Komutlar `was` ile çalıştırılır. Portalın gördüğü tek bir ayar bile değişecekse dosyaya dokunulmaz.
- Parola değiştirmek için satıra yeni değer açık yazılır, sonra `sifrele` ve `restart`.
- Anahtar `<kurulum kökü>/anahtar/portal.key` dosyasındadır (izin 400), sürüm yedeğine girmez. Kaybolursa
  parolalar kaynağından yeniden yazılır.
- Portal gözetimsiz yeniden başladığı için anahtar aynı sunucudadır: `was` ya da root olabilen kişi parolaları
  açabilir. Koruma dosyayı, yedeği ya da ekranı görene karşıdır.
- Şifreli ayarı tanımayan eski bir sürüm kurulmadan önce `./deploy/run.sh prod coz`: satırlar şifrelenmeden
  önceki haliyle geri gelir. Unutulursa betikler durur.

**Kurumsal Jenkins**

- İş tanımları `deploy/jenkins/*.groovy`. Groovy yalnız `npm install` ve `npm run kurumsal:derle` çağırır.
- Derleme adımları `scripts/kurumsal-derle.cjs`'tedir ve kodla birlikte sürümlenir.
- Kurum hattı testleri koşmaz; Sonar kapsamı `kalite/kapsam/` raporundan gelir.
  `.github/workflows/kapsam-raporu.yml` bu raporu main'e her push'tan sonra yeniler. Rapordan sonra değişen
  dosyanın kapsamı kurum hattında atlanır, derleme sürer.

## Kurum ayarı

Kodun bildiği kurum listeleri tek bir JSON dosyasındadır: nginx filosu, OpenShift cluster'ları, Crypto Hub
kiracıları, varsayılan hedefler. Repo public olduğu için bu adlar koda yazılmaz.

- Biçim: `deploy/kurum-ayari.ornek.json` (kurgusal; testler ve yerel geliştirme bunu kullanır).
- Üretimde dosya repo dışındadır; yolu ortam dosyasındaki `KURUM_AYAR_DOSYASI` verir.
- Admin › Kurum Ayarı ekranından düzenlenir; değişiklik yeniden başlatma istemez.
- Dosya yoksa ya da bozuksa uygulama düşmez; ekranlar "kurum ayarı yok" der.
- `giris.servisHesaplari` portala giremeyecek servis hesaplarını tanımlar: `ou`, `gruplar`, `adKaliplari` (`svc_*`
  gibi). Bilgisayar ve yönetilen servis hesapları listede olmasa da giremez.

## AWX playbook'ları

- `server/ansible/playbooks/bmw_portal/` ağacı AWX projesinde aynı dizin yapısıyla durur; göreli yol derinliği
  iki tarafta aynı olmalıdır.
- Yalnız değişen klasör kopyalanır, klasörler tek tek alınır ve her birinden sonra bir iş denenir. Sorun çıkarsa
  AWX deposundaki commit geri alınır (`git revert`) ve proje Sync edilir.
- OpenShift girişi (`oc login`, parola, vault etiketi) AWX'in işidir; portal yalnız etiketin adını iletir.
- ScaleX'in `openshift_inventory_scalex.yaml` dosyası yalnız AWX'te durur; klasör silinip yeniden konmaz.
- Playbook değişince `npm run playbook:rev` sürüm damgalarını günceller.
- Portal, AWX'ten gelen damgayı bununla karşılaştırır; kopya eskiyse ekranda söyler.

Kurum adları playbook'lara yazılmaz. Aşağıdakiler AWX şablonunun Variables alanında ya da AWX'teki
`bmw_openshift_jobs/global_variables/` dosyalarında durur ve klasör kopyalanmadan ÖNCE eklenir:

| Değişken | Klasör | Yoksa |
|---|---|---|
| `portal_yazici_host` | `nginx_console`, `nginx_loadtest`, `ear_envanter`, `opsx_was` | Nginx Hub tazelemesi, yük testi ve EAR taraması durur; `opsx_was` envanteri yazmaz |
| `portal_edu_hostlari` (liste, boş olabilir) | `nginx_loadtest` | Yük testi başlamaz |
| `portal_envanter_sql_sunucusu` (`ad,port`) | `opsx_was` | Envanter yazılmaz |
| `smtp_host`, `mail_from` (`mail_vars.yml`) | `opsx_openshift_pod_delete`, `scalex` | Pod silme e-postası gitmez; ScaleX başlamaz |
| `opsx_http_proxy` (`teams_vars.yml`) | `opsx_openshift_pod_delete` | Teams kartı vekilsiz denenir |
| `spi_package_base_url`, `spi_allowed_hosts` (liste) | `spa_package_install` | Kurulum başlamaz |

## TLS

İç servislerde (AWX, OCP API, Nöbetçi) sertifika doğrulaması açıktır. Güven sırası:

1. Node deposu + `NODE_EXTRA_CA_CERTS`. Dağıtım betikleri bunu sistem CA paketine ayarlar.
2. `CORP_CA_CERT_PATH`: birleşik kurumsal zincir. Önce `bash scripts/fetch-ca.sh <host>`, sonra
   `node scripts/build-ca-bundle.cjs` ile üretilir.
3. Entegrasyona özel ek CA: `AWX_TLS_CA`, `OCP_TLS_CA`, `NOBETCI_TLS_CA`.

Dağıtımdan önce sunucuda `npm run tls:dene -- --ortam prod` çalıştırılır.

Acil çıkış: `<ONEK>_TLS_DOGRULAMA=kapali` yalnız o entegrasyonda doğrulamayı kapatır. Kalıcı çözüm değildir.
