# Kalite kapıları (zorunlu, herkes için)

**Kural (2026-11-15):** `main`'e giren her değişiklik — insan ya da yapay zekâ ajanı yazmış olsun — aşağıdaki kapıların **hepsinden** geçer. İstisna yok. Kapılar yalnız **sıkılaşır**: eşik düşürmek, kapı kaldırmak, bastırma (`NOSONAR`, `eslint-disable`, `@ts-ignore`, `.skip`) ya da dışlama eklemek `server/__tests__/kalite-kapilari.test.js` tarafından reddedilir.

Kurumsal teslimde 0 zafiyet kuralı ayrıca geçerlidir: [GUVENLIK-0-ZAFIYET.md](GUVENLIK-0-ZAFIYET.md).

## Tek komut

| Komut | Ne zaman | Ne yapar |
|---|---|---|
| `npm run kapi` | PR açmadan / push etmeden önce | K1–K12'nin tamamı (CI'nin koşturduğu liste) |
| `npm run kapi:hizli` | her push'ta (kanca kendisi koşturur) | hızlı kapılar: K1–K7 |
| `npm run kapi:sonar` | Sonar'a dokunan değişikliklerde; CI her PR'da koşturur | K13: yerel SonarQube kalite kapısı |

İlk kurulum: `npm run kur` (geliştirme araçları ve git kancaları).

## Retirement SQL Server testi

AWX devre dışı bırakma sorgusu, ilgili dosyalar değiştiğinde PR'daki `verify` işinde SQL Server 2022 üzerinde çalışır.
Yerelde Linux x86-64 Docker ile aynı testi çalıştırabilirsiniz.

```sh
docker pull --platform linux/amd64 mcr.microsoft.com/mssql/server:2022-latest
PORTAL_TEST_MSSQL=1 node --test --test-name-pattern=AD2c server/ansible/__tests__/awx-sunucu-devre-disi.test.js
```

Test geçici bir container açar, dış ağa ve host portlarına bağlamaz. Normal Node test koşusu bu entegrasyonu atlar.

## Kapılar

Eşiklerin tek kaynağı: [`kalite/esikler.json`](../kalite/esikler.json).

| K | Kapı | Komut | Nerede | Eşik |
|---|---|---|---|---|
| K0 | Sır taraması | `node scripts/sir-tarama.cjs` | commit öncesi, commit mesajı, CI (PR aralığı) | 0 bulgu (test dosyası dahil); `.har`, `.env`, anahtar dosyası eklenemez |
| K1 | Tip denetimi | `npx tsc --noEmit` | push öncesi, CI | `strict`, 0 hata |
| K2 | Lint | `npm run lint` | commit öncesi (değişen dosya), push öncesi, CI | 0 hata, 0 uyarı (`src`, `server`, `shared`, `scripts`) |
| K3 | ASCII kuralı | `npm run lint:ascii` | push öncesi, CI | 0 ihlal |
| K4 | Sunucu denetimi | `npm run check:server` | push öncesi, CI | 0 ölümcül tanı |
| K5 | Manifest eşitliği | `node scripts/manifest.cjs --dogrula` | push öncesi, CI | kök manifest = `gelistirme/` türevi |
| K6 | Bağımlılık güvenliği | `npm run guvenlik` | push öncesi, CI | 0 zafiyet (Xray tabanı) |
| K7 | Ön kontrol | `npm run preflight` | push öncesi, CI | 0 eksik |
| K8 | Testler + kapsam | `npm run test:coverage` | CI | 0 başarısız test |
| K9 | Kapsam eşiği | `node scripts/kapsam-esik.cjs` | CI | satır kapsamı ≥ %85 |
| K10 | Mutasyon testi | `npm run test:mutation` | CI | ≥ %85 mutant öldürülür |
| K11 | SBOM ve lisans | `npm run sbom` | CI | 0 lisans ihlali |
| K12 | Derleme + paket | `npm run build`, `npm run paket` | CI | ikisi de başarılı |
| K13 | SonarQube kapısı | `node scripts/sonar-kapi.cjs` | CI (`sonar` işi), yerelde `npm run kapi:sonar` | "Portal Katı": 0 bug, 0 zafiyet, 0 kod kokusu, güvenilirlik ve güvenlik A (MQR: kod kokularının etkisi dahil), bakım A, kapsam ≥ %75, tekrar ≤ %1, hotspot %100 incelenmiş, 0 blocker / high |
| K14 | Kurumsal iş provası | `npm run kurumsal:prova` | CI (`kurumsal` işi), yerelde aynı komut | temiz ağaçta groovy'nin komutları aynen geçer, paket eksiksiz, süre ≤ 10 dk |
| K15 | Kurumsal Sonar taklidi | `node scripts/sonar-kapi.cjs --ci --kurumsal` | CI (`sonar` işi) | K13 koşulları + inceleme bekleyen 0 hotspot (inceleme kaydı uygulanmaz); kurumun sınıflandırması ve kural profiliyle ([`kalite/kurumsal-sonar.json`](../kalite/kurumsal-sonar.json)) ayrı projede |
| K16 | `main` geçmişi | `node scripts/gecmis-denetim.cjs` | commit mesajı (konu satırı), CI (`main` push aralığı, PR) | `main`'e giden her first-parent commit birleşmiş bir PR'dan gelir (`github-actions[bot]` muaf); konu satırı 8–120 karakter |
| K17 | Kurum iç adı | `node scripts/ic-ad-bekcisi.cjs` | commit öncesi (eklenen satırlar), commit mesajı, push öncesi ve CI (tüm ağaç + aralıktaki commit mesajları) | 0 kurum sunucu adı ve ad kalıbı, 0 `.com.tr` alan adı (kaçışlı biçim dahil), 0 kurum adı biçimi, 0 bilinen kurum iç ağı adresi; yerel sözlük varsa (git dışı `.ai-workspace/ic-ad/`) 0 gerçek kurum değeri; bulunan değer yazdırılmaz |
| K18 | Sır ve parola (tüm ağaç) | `node scripts/sir-tarama.cjs --tum` | push öncesi, CI (tüm ağaç) | izlenen her dosyada (test, fikstür, belge, betik dahil) 0 sabit parola / belirteç / anahtar; bulunan değer yazdırılmaz |
| K19 | Sonar tüm kurallar (en katı) | `node scripts/sonar-kapi.cjs --ci --kurumsal --tum-kurallar` | CI (`sonar` işi); yerelde `--olc` ile ölçüm | her dilin **bütün** kuralları etkin ayrı projede ([`kalite/tum-kurallar.json`](../kalite/tum-kurallar.json) yalnız parametre ayarı, kural kapatma yok); 0 zafiyet, hotspot %100; bug, koku sayısı ve puanlar `kalite/esikler.json` `sonar.tumKurallar` tavanının altında (tavan yalnız düşer, hedef her puanda A) |
| K20 | Kabuk betikleri | `node scripts/kabuk-denetim.cjs` | `npm run kapi`, CI | git izli bütün `.sh`: `shellcheck -S warning` bulgusu ≤ `kalite/esikler.json` `kabuk.uyariTavani` (yalnız düşer); `# shellcheck disable` KK7'de sayılır. shellcheck PATH'te aranmaz; yoksa kapı kırmızı |
| K21 | gitleaks (ikinci, bağımsız sır tarayıcısı) | `docker run … zricethezav/gitleaks@sha256:…` (sürüm ve digest sabit) | CI (PR / `main` push aralığı) | aralıktaki commit'lerde 0 bulgu; ağ kapalı, değer gizli (`--redact`) |
| K22 | PR başlığı / gövdesi | `node scripts/ic-ad-bekcisi.cjs --metin`, `node scripts/sir-tarama.cjs --metin` | CI (`ci.yml` açılış / itme; `pr-metni.yml` düzenleme) | PR metninde 0 kurum iç adı ve 0 sır; `#` başlık satırları dahil |

**Sızıntı temizliği (K17 yerel sözlük, K18 ek desenler, K21, K22 — 2026-12-21).** Tam tarama gerçek iç değerlerin genel desene sığmadığını gösterdi: 12 dosyada gerçek uygulama adı, testlerde ekip üyesinin kurumsal kullanıcı adı kalmıştı. Önlemler: K17'nin **yerel sözlüğü** gerçek kurum ayarının değerlerini ve git dışındaki ek sözlüğü (ekip kullanıcı adları) arar; sözlük repoya yazılmaz, özeti bile (tahmin edilebilir adlarda özet bir doğrulama kapısıdır); ana çalışma ağacının `.ai-workspace/ic-ad/` dizininden (worktree'den de) ya da `IC_AD_SOZLUK_DIZINI`'nden okunur, yoksa bekçi bunu söyler. K18 ortam ekli sır adlarını (`…TOKEN_PROD`, `…API_KEY_2`) ve adresteki `?auth=` / `?apikey=` belirteçlerini yakalar. K21 ikinci bir tarayıcıdır (gitleaks, digest sabit). K22 PR başlığını ve gövdesini tarar; gövde düzenlenirse `pr-metni.yml` yeniden koşar.

**Kurum iç adı (K17, 2026-11-20).** Repo public: kurumun sunucu adları ve alan adları koda, teste,
belgeye ya da commit mesajına yazılmaz. Kodun bildiği kurum listeleri kurum ayarındadır
(`server/util/kurum-ayari.cjs`, `KURUM_AYAR_DOSYASI`; biçimi `deploy/kurum-ayari.ornek.json`; Portal'dan düzenleme [KURUM-AYARI.md](KURUM-AYARI.md)). Playbook
değerleri AWX template Variables'tadır ([AWX-KOPYALAMA-HARITASI.md](AWX-KOPYALAMA-HARITASI.md) "Kurum
değerleri"). Örnek ve testler kurgusal ad kullanır: önek `OR`, alan adı `*.invalid`. Desenler geneldir;
gerçek ad listesi repoya girmez. Kurallar:

- **Sunucu adı:** kurum önekli ad ve ad kalıbı (`<önek>RVP*`, kısa host etiketi). Harf tutarlı; karışık
  harfli base64 yanlış pozitif vermez.
- **Alan adı:** `.com.tr` ile biten alan adı, regex içindeki kaçışlı biçimi de; LDAP DN biçimi (`DC=<ad>,DC=com,DC=tr`, boşluklu ve küçük harfli de). Kurum adının DN bileşeni (`DC=<marka>`) bileşik kimlik sayılır. Örnek DN: `CN=ekip,OU=Groups,DC=ornek,DC=invalid`.
- **Kurum adı (2026-11-21):** ad yazılmaz, sözcüklerin sha256 özeti karşılaştırılır. Yasak olanlar:
  ayırt edici sözcükler, bileşik kimlikte marka parçası (`<marka>_values`), "<marka> <unvan>" ikilisi.
  Marka sözcüğü tek başına sıradan bir Türkçe sözcük olduğu için serbesttir.
- **İç ağ (2026-11-21):** bilinen gerçek ağların özeti (10.x için /16, 192.168.x için /24). Testler özel ağ
  anlamı gerektirdiği için kurgusal 10.x adresleri serbesttir.

Özetlerin kaynağı git dışında (`.ai-workspace/ic-ad/`). Bulgu yalnız `dosya:satır` ve türüyle yazılır;
değer yazdırılmaz, çünkü CI günlüğü de public. Testi `server/__tests__/ic-ad-bekcisi.test.js`; mantık
kurgusal özetlerle sınanır, gerçek listeler yalnız biçimce.

**Sır ve parola (K0 / K18, 2026-12-02).** Repoda sabit parola, belirteç ya da anahtar durmaz; test,
fikstür, belge ve betik dahil. Kurumsal Sonar testteki sahte parolayı da güvenlik bulgusu sayar.
`scripts/sir-tarama.cjs` her dosyada aynı desenleri arar (test muafiyeti yok); K0 eklenen satırları
(commit öncesi, CI aralığı), K18 izlenen tüm dosyaları tarar. Desenler Sonar'ın sabit parola (S2068),
sabit sır (S6418) ve sır ifşası kurallarına yakındır:

- **Parola:** adında parola sözcüğü geçen ad, özellik ya da bayrak (`password`, `pwd`, `passphrase`, `parola`, `şifre`, tek başına `pass`) ve sabit değer; `ad=değer`, `-D….password=`, `--password <değer>`, XML `<password>`, `name="…Password" value=…`.
- **Sır / belirteç:** adı `secret`, `token`, `api_key`, `belirteç`, `gizli`, `sır` ile biten ad ve sır gibi görünen değer (harf + rakam, 8+ karakter ya da 16+ karakter).
- **Adres ve başlık:** `kullanıcı:parola@`, `Basic <base64 kullanıcı:parola>`, `Bearer`, JWT, özel anahtar başlığı, bulut / GitHub / Slack belirteci.
- **Sır sayılmayan:** yer tutucu (`***`, `<parola>`, `${DEGISKEN}`, `{{ jinja }}`, `$X`, `%X%`), ortam değişkeni adı (`DB_PASSWORD`), ekran etiketi (boşluklu metin), yol / adres, düzenli ifade parçası, `PASS` durum kodu. Satır içi bastırma işareti yoktur.

**Testte sır biçimli girdi** çalışma anında üretilir: `server/__tests__/fixtures/sahte-sir.cjs`
(`sahteSir`, `sahteJwt`, `sahteOzelAnahtar`, `sahteAwsAnahtari`, `rastgele`), Vitest'te `src/test/sahteSir.ts`.
JSON fikstürde değerin yerinde `{{SIRn}}` durur, test yükleyicisi doldurur. Test "değer çıktıda yok"
diye değerin kendisine bakar. Sızıntı nöbetçisi önekli değerlerde (`GIZLI_…`, `GZ…`) önek sabit, gövde
rastgeledir. Deneme ve yerel koşuların parolaları da koda yazılmaz: `.env` / `.env.local`'a (git dışı, push
edilmez) yazılır; üretimde bunlar yoktur. Taze SonarQube konteyneri ise hiç parola istemez: `sonar-kapi.cjs`
rastgele bir yönetici gizlisi üretip özetini konteynerin gömülü H2 veritabanına yazar (`SONAR_KONTEYNER`;
depo sırrı ve fabrika parolası yok, `server/__tests__/sonar-tohum.test.js`).

**Sonar tüm kurallar (K19, 2026-12-02).** "En katı" SonarQube: sunucudaki her dilin bütün (şablon
olmayan) kuralları `Portal Tum Kurallar` profilinde etkindir; etkin olmayan kural kalırsa kurulum hata verir.
Birbiriyle ya da Prettier ile çelişen kurallar kapatılmaz, parametreyle bizim biçime ayarlanır
([`kalite/tum-kurallar.json`](../kalite/tum-kurallar.json); her ayar gerekçeli, bilinmeyen parametre anahtarı
kurulumu düşürür, çünkü sunucu onu sessizce yok sayar). İlk ölçüm (2026-12-02, ~298 bin satır): 59 470 koku,
15 bug, 0 zafiyet, 0 hotspot; güvenlik ve bakım A (borç %3,4), güvenilirlik D (310 etkili bulgu). Kapı bu
değerlerden başlar; her PR tavanı ve puanları yalnız iyileştirir (KK16), hedef her puanda A. Yerel ölçüm:
`node scripts/sonar-kapi.cjs --docker --ci --olc` (rapor `coverage/k19-olcum.json`: kural, dizin, etki
kırılımı ve güvenilirlik bulgularının listesi). Worktree'de sembolik bağlı `node_modules` tarayıcıyı
kilitler; ayrı `npm run kur` ile kurulmuş ağaçta koşun.

**Commit öncesi biçim çırığı** (`scripts/bicim-kapisi.cjs`): biçimli (prettier) dosya biçimli kalır, yeni dosya biçimli olur. Biçimsiz eski dosyaya dokunmak serbesttir; toplu biçimleme ayrı, tek commit'te yapılır.

## Repo hijyeni

Repoda kullanılmayan dosya kalmaz; insan ya da ajan fark etmez.

- **Yeni dosya bir referansla gelir.**
  - Belge README'den ya da ilgili belgeden bağlanır.
  - Betik `package.json`'dan ya da onu çağıran koddan bağlanır.
  - Modül, onu yükleyen koddan bağlanır.
  - ADR, [`docs/STANDARTLAR.md`](STANDARTLAR.md) listesine eklenir.
- **İşi biten dosya aynı PR'da silinir:** yerini alan kodun eskisi, artık çağrılmayan modül ve testi, tek seferlik betik ve SQL, bayat plan. Git geçmişi yeter; arşiv dizini açılmaz.
- **Repoya girmez:** tek seferlik teşhis betikleri; iş kaydı, PBI ve yol haritası (`.ai-workspace/backlog/`, git dışı); oturum raporları.
- **Bekçi:** [`scripts/repo-hijyeni.cjs`](../scripts/repo-hijyeni.cjs). Testi `server/__tests__/repo-hijyeni.test.js`, K8 içinde CI'da koşar. Şunlar kırmızıdır:
  - hiçbir koddan, testten, yapılandırmadan ya da canlı belgeden ulaşılamayan belge ya da betik (birbirini anan iki bayat belge de dahil);
  - yalnız testlerin yüklediği modül;
  - kökte, bir aracın adıyla bulduğu yapılandırma (`KOK_ARAC`: `package.json`, `Dockerfile`, `.nvmrc` …) ya da belge (`*.md`) olmayan dosya. Yeni kök yapılandırması listeye gerekçesiyle eklenir.

  `CHANGELOG.md`'de anılmak kullanım sayılmaz.
- **Bekçi bir alt sınırdır:** yorumda anılıp kullanılmayan dosyayı yakalamaz; onaylayıcı bakar.

## Kurumsal Jenkins

Kurumsal iş tanımının kaynağı [`deploy/jenkins/DVL_JAVASCRIPT_GAR_BMW_PORTAL.groovy`](../deploy/jenkins/DVL_JAVASCRIPT_GAR_BMW_PORTAL.groovy).

- **Değişiklik sırası:** önce bu dosya değiştirilir, sonra kurumsal iş tanımı deposuna kopyalanır. E-posta yer tutucusu orada doldurulur; gerçek adres public repoya yazılmaz.
- **Tek giriş noktası (değişmez sözleşme):** groovy'nin `commands` listesi yalnız `install` ve `run kurumsal:derle` içerir. Derleme adımları `scripts/kurumsal-derle.cjs`'tedir: kur, kapsam, build, paket.
  - **Neden:** groovy her dala aynı anda uygulanır; kod ise dal dal ilerler. 2026-11-18'deki iş #46'da groovy, kurumsal dalda henüz bulunmayan `kapsam:kurumsal` betiğini çağırdı ve iş `npm error Missing script` ile düştü.
  - **Kural:** adım eklemek ya da değiştirmek groovy değişikliği gerektirmez; değişiklik bu betikte yapılır. Groovy'ye yeni bir `run …` eklenmez (bekçi KJ1 / KJ3).
  - **Kurumsal depo:** yeni sözleşmeyle ilk kez çalışacak dala önce güncel kod gönderilir.
- **Kurumsal aktarım:** kurumsal dal main'in birebir kopyası **olmak zorunda değildir** (kullanıcı kararı, 2026-12-04). Kurumsal tarafta istenen dosya alınır, istenmeyen silinir ya da orada değiştirilir; kurumsal derleme main ile eşitlik aramaz, teslim imzası yoktur. Eksik bir parça ilgili adımın kendi hatasıyla durur (örneğin derleme araçları yoksa `kur.cjs`, `package.json` satırı yoksa npm).
  - **Önerilen yöntem (zorunlu değil):** kurumsal klonda `git rm -r -q .`, ardından main ZIP'inin içeriğini kopyalayıp kuruma gitmeyen dizinleri silmek. Var olan dosyaların üzerine kopyalama karışık ağaç üretebilir (iş #48: `scripts/kurumsal-derle.cjs` gelmiş, `package.json` satırı gelmemişti).
  - **Kuruma gitmeyenler:** liste tek yerde, [`scripts/kuruma-gitmeyen.cjs`](../scripts/kuruma-gitmeyen.cjs). Kapsam raporu, kurumsal prova ve Sonar taklidi (K15) bu listeyle kurumun ağacına yaklaşır.
    - `.github/`, `.claude/`, `.agent/`: GitHub CI ve ajan talimatları (iş #50).
    - `sunum/`: tanıtım sunumu (iş #50).
    - `server/ansible/playbooks/`: Ansible playbook'ları; AWX aynası `bmw_portal/` ve tanı playbook'ları (iş #52). Portal bunları çalıştırmaz, AWX çalıştırır; AWX'e kopyalama [AWX-KOPYALAMA-HARITASI.md](AWX-KOPYALAMA-HARITASI.md). Çalışma zamanı yalnız `server/ansible/playbook-revisions.json`'u okur; o bu dizinin dışındadır.
- **Prova (K14):** [`scripts/kurumsal-prova.cjs`](../scripts/kurumsal-prova.cjs) kurumsal işi CI'da tekrarlar. Kurumsal klon gibi temiz bir git ağacında, groovy'deki Node sürümüyle:
  - kuruma gitmeyen dizinleri ağaçtan ve indeksten siler (kurumsal depodaki ağaç);
  - `npm install` çalıştırır (kurumun `jf npm install`'ı);
  - groovy'nin geri kalan komutlarını aynen `npm <komut>` olarak koşturur;
  - `compress` dizininde çalışma zamanı paketinin eksiksiz olduğunu denetler;
  - paketin içinde `server/index.cjs`'in yüklediği her modülü yükler (Ansible'sız ağaçta eksik dosya burada düşer);
  - toplam süre 10 dakikayı geçerse kırmızı olur (kurumun sınırı 15 dakika).

  Kayıt defteri ve JFrog'un `.npmrc`'si gibi kurum ortamı farkları provada yoktur.
- **Ajan:** `tools` yalnız `nodejs` verilir. Kütüphane npm + yalnız nodejs için Linux ajanını (`POD&&NODEJS`) kendisi seçer; ajan elle verilmez. Araç verilmezse iş varsayılan ajana düşer ve derleme araçları kurulamaz (2026-11-18'e kadarki kırık iş).
- **Kurumsal Sonar (iş #49):** kütüphanenin `scanOnSonar` adımı `sonar.sources=.`, `sonar.tests=.`, `sonar.test.inclusions=**/*.test.js,**/*.test.tsx` ve kendi `sonar.exclusions` listesini komut satırından verir; `sonar-project.properties`'teki karşılıkları ezilir (diğer anahtarları, ör. CPD dışlaması, okunur).
  - **Sonuç:** test olarak yalnız `*.test.js` ve `*.test.tsx` sayılır. 2026-11-18'e kadar Node testleri `*.test.cjs` idi; 511 test dosyası üretim kodu sayıldı. Kapsam %50'ye indi, testlerdeki sahte parolalar güvenlik bulgusu oldu.
  - **Kural:** Node testleri `*.test.js`. Klasördeki `package.json` (`"type": "commonjs"`; `server/` ve Node testi olan `src/**/__tests__/`) onları CommonJS yapar. `npm test` eski adı (`.test.cjs`) görünce durur; bekçi KK11.
  - **Taklit (K15):** CI `sonar` işi, kurumun sınıflandırmasıyla ([`kalite/kurumsal-sonar.json`](../kalite/kurumsal-sonar.json), iş #49 logundan) ayrı bir projeye de tarar. Kapı K13 ile aynı ("Portal Katı"). Kurum yerel incelemelerimizi görmediği için K15 `kalite/sonar-inceleme.json` kayıtlarını uygulamaz ve inceleme bekleyen hotspot sayısını kendisi denetler: 0 değilse kırmızı (SonarQube `security_hotspots`'u kapı koşulu olarak kabul etmez). Kuruma gitmeyen dizinler kurumsal depoda olmadığı için taklitte de taranmaz (teslim listesinin aynısı). Kurumun göreceği kapsam ve bulgular merge'den önce görünür. Liste yalnız genel desenleri taşır (başka uygulamaların adları yazılmaz); bekçi KK12 dondurur.
  - **Kural profili (iş #52):** kurumun "GT way" profili dışa aktarılamıyor; bulgulardan türetilir. K15 her dilde "Portal Kurumsal" profilini `kurumsal-sonar.json` `profil`den her koşuda sıfırdan kurar: Sonar way'in bug / zafiyet / hotspot kuralları + kurumun bulgu verdiği kurallar, parametreleriyle (ör. S5843 eşiği 20, Python S107 en çok 7 parametre). Yerel sunucuda etkinleşemeyen kural K15'i durdurur. Aynı JS / TS kuralları commit anında ESLint'te ([`eslint.config.js`](../eslint.config.js) `KURUM_JS` / `KURUM_TS`); bekçi KK14 ikisini eşit tutar. Kurumsal taramada yeni bir kural bulgu verirse ikisine de eklenir.
  - **HTML:** kurumun HTML eklentisi yorumdaki `="`, `/>`, `</` gibi parçaları "yorumlanmış kod" sayar (iş #52, `index.html:12`). Bekçi KK13 aynı sezgiyi kuruma giden HTML'de uygular.
  - **Sınır:** taklit SonarQube Community ile koşar; kurumun Enterprise'a özgü JS güvenlik (taint) ve kurumsal sır analizi taklitte yoktur. PL/SQL ve Ansible çözümleyicileri ve `docker:S6505` de yoktur (`profil.yereldeYok`); Dockerfile'daki betiksiz kurulumu KK15 bekler.
  - **Kurum talebi:** `scanOnSonar`'ın `sonar-project.properties`'e uyması (`.ai-workspace/kurum-talep.md`). Gelse de ad kuralı kalır.
- **Kapsam:** (`kurumsal:derle` içinde) testler bu işte koşturulmaz; npm komutlarının hepsi tek bir 15 dakikalık zaman aşımı içinde. CI her main push'unda gerçek testlerle `kalite/kapsam/` raporunu üretir. `npm run kapsam:kurumsal` bu raporu, kurumsal Sonar adımının aradığı `coverage/lcov.info`'ya koyar.
  - Rapor kurumun kaynak saydığı her kod dosyasını taşır: `scripts/` ve `__tests__` yardımcıları dahil, test dosyaları (adından) ve kuruma gitmeyenler hariç (`scripts/kapsam-yayinla.cjs` `kaynakMi`). Tazeleme tetikleyicisi bu dosyaların hepsini izler; bekçi KP5.
  - Rapor kaynakla aynı değilse Sonar koşusunu düşürür; yanlış eşleşen kapsam yüklenmez.
  - Normal derlemede yalnız uyarır.
- **Paket:** `build/BMWPORTAL/PORTAL-BMW-main` altında üretilir. Kurumsal hattın çalışma alanında açtığı `.npm-cache/` ve `.jfrog/` git dışıdır (iş #52'de ağacı "kirli" gösteriyorlardı); ağaç yine kirliyse paket ilk 10 yolu loga yazar. Kütüphanenin Sonar adımı `build/**`'i taramaz; zip adımı çalışma alanı içinden okur. War'ın kökü `PORTAL-BMW-main/`, çünkü `deploy/release.sh` bunu bekler.
- **Adlar:** `BMWPORTAL.war` ve `BMWPORTAL-D`, uygulamanın SI/CMDB kaydındaki war ve deployment adlarıdır.
- **TST ve PRD:** [`TST_…`](../deploy/jenkins/TST_JAVASCRIPT_GAR_BMW_PORTAL.groovy) ve [`PRD_…`](../deploy/jenkins/PRD_JAVASCRIPT_GAR_BMW_PORTAL.groovy). Derleme, paket, war ve staging DVL ile birebir aynıdır (bekçi KJ4).
  - TST deployment adı `BMWPORTAL-T`. Kurumdaki `-D` / `-T` / `-Q` kalıbından türetildi; TST SI kaydıyla doğrulanmalı.
  - PRD'de deploy adımı yoktur. Üretim kurulumu staging'deki `BMWPORTAL.war`'dan ayrı süreçle yapılır.
- **Bekçi:** `server/__tests__/kurumsal-pipeline.test.js`. Şunları denetler:
  - Node sürümü izin listesinde ve Dockerfile ile aynı;
  - araç yalnız nodejs, elle ajan yok;
  - komut sırası ve betiklerin varlığı;
  - paketin yeri;
  - war ve deployment adları SI kaydıyla aynı;
  - gerçek e-posta adresi yok.

## Kancalar

`npm run kur` kurar; `--no-verify` ile atlamak **yasaktır**. Atlansa bile CI aynı kapıları yeniden koşturur ve `main` koruması kırmızı PR'ı birleştirtmez.

- `pre-commit`: değişen dosyalarda ESLint (0 uyarı), biçim çırığı, sır taraması (gitleaks kuruluysa o da), kurum iç adı (K17, eklenen satırlar).
- `commit-msg`: konu satırı 8–120 karakter (kuralın tek kaynağı `scripts/gecmis-denetim.cjs`; CI aynı kuralı K16'da `main`'e giden commit'lere uygular); mesajda sır ve kurum iç adı yok (K17). Türkçe serbest biçim geçerlidir.
- `pre-push`: `npm run kapi:hizli`.

## CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) her PR'da ve `main`'e her push'ta üç iş koşturur:

- `verify`: K0–K12, K16 ve K17. K16 commit → PR ilişkisini GitHub API'den okur; iş bunun için yalnız `pull-requests: read` izni alır. PR olayında yalnız PR commit'lerinin konu satırına bakar. Zorla push'ta (önceki uç yeni geçmişin atası değil) yalnız son commit denetlenir ve bu yazılır. İhlal push'u geri almaz; CI'ı kırmızı yapar ve iş özetine yazar (`main` koruması ayrı, aşağıda).
- `kurumsal`: K14. Node sürümü groovy'den okunur; aşağıdaki "Kurumsal Jenkins" bölümüne bakın.
- `sonar`: K13 ve K15. Taze bir SonarQube konteyneri açılır, kapı `kalite/esikler.json`'dan kurulur, kapsam raporu `verify` işinden gelir. K15 aynı kapıyla ikinci bir tarama yapar: kurumun sınıflandırmasıyla, ayrı projede (aşağıda "Kurumsal Sonar"). `verify` ve `kurumsal`'ı bekler; zorunlu kontrol olduğu için prova da fiilen zorunludur.

`scripts/kapi.cjs` içindeki liste ile CI adımlarının eşitliği testle kilitlidir. Hiçbir adım `continue-on-error` ya da `|| true` taşımaz.

## SonarQube ayrıntısı

- **Profil:** K13 Sonar way (JS/TS/Python), K15 "Portal Kurumsal" (yukarıda "Kurumsal Sonar"). **Kapı:** "Portal Katı"; koşulları `kalite/esikler.json` `sonar.kosullar` (kod kokusu mutlak: 0). Betik her koşuda kapıyı bu listeye eşitler.
- **Kopya (CPD) dışı:** yalnız bildirimsel veri dosyaları. Liste ve gerekçeleri `kalite/esikler.json` `sonar.cpdHaric`'tedir ve `sonar-project.properties` ile birebir aynıdır. Kod dosyası eklenmez.
- **Kapsam dışlaması (`sonar.coverage.exclusions`) ve sorun bastırma (`sonar.issue.ignore.*`) yoktur.** Bunları eklemek kırmızıdır.
- **Gerekçeli incelemeler** [`kalite/sonar-inceleme.json`](../kalite/sonar-inceleme.json)'da tutulur (yalnız K13; K15 uygulamaz). Eşleşme ölçütü kural + dosya + satır içeriğidir. Betik eşleşen bulguyu işaretler:
  - hotspot ise "Reviewed – Safe";
  - sunucu sürümü aynı kuralı sorun olarak açmışsa (26.x'te S5443 gibi) "Accepted".

  Kaydı olmayan bulgu açık kalır ve kapı kırmızı olur. Kayıt yalnız gerçekten güvenli olup kodda dürüst düzeltmesi olmayan bulgu içindir ve CODEOWNERS onayından geçer. Her kaydın dosyası ve içerik metni gerçekten var olmalıdır; bayat kayıt test tarafından reddedilir.
- **Tip bilgisi:** tarama geliştirme ağacı kurulu (`npm run kur`) yapılır. Tip denetimli kurallar (örn. bekletilmeyen promise, S9383) ancak böyle çalışır.
- **Yerelde:** Docker varsa `node scripts/sonar-kapi.cjs --docker` konteyneri kendi açar. Çalışan bir sunucu varsa `SONAR_HOST_URL` + `SONAR_TOKEN` (ya da `SONAR_ADMIN_PASSWORD`) verilir. Taze konteynerde (`--ci`) parola yoktur: betik rastgele bir yönetici gizlisi üretir ve özetini konteynerin gömülü H2'sine `docker exec` ile yazar (`SONAR_KONTEYNER`; `--docker` kipinde kendi konteyneri, CI'da `job.services.sonarqube.id`). Fabrika parolası ve depo sırrı kullanılmaz.
- **Kurumsal SonarQube'un kapısı ayrıdır ve daha gevşektir.** Bu kapı, kurumda kırmızı çıkmamanın yerel garantisidir.

## Onaylayıcı (PR inceleyen) kontrol listesi

Onay vermeden önce:

1. **CI'da `verify` ve `sonar` yeşil.** Ajanın ya da yazarın "geçti" demesi yetmez; CI çıktısına bakılır.
2. **Kapı gevşetilmedi.** Şu dosyalardan birine dokunan PR ayrıca gerekçelendirilir: `kalite/esikler.json`, `kalite/sonar-inceleme.json`, `sonar-project.properties`, `.github/workflows/`, `.husky/`, `scripts/kapi.cjs`, `scripts/sonar-kapi.cjs`, `server/__tests__/kalite-kapilari.test.js`.
3. **Yeni davranışın testi var.** Kaynak metni okuyan bekçi tek başına yetmez; davranış testi olmalı. Yeni bekçi için mutasyonla körlük denetimi yapılmış olmalı.
4. **Sır, iç ad, `.har` yok.** Repo public: kurum alan adı, sunucu adı, IP, kişi adı eklenmez.
5. **Arayüz değiştiyse** gerçek tarayıcıda bakılmış (`npm run ui:tarama`).
6. **Repo hijyeni.** Yeni dosya bir yerden bağlı; yerini alan ya da artık kullanılmayan dosya aynı PR'da silinmiş; tek seferlik betik, rapor ya da plan eklenmemiş.

## Yapay zekâ ajanları

Aynı kurallar ajanlar için de geçerlidir; Claude Code, Codex, Qoder, Antigravity ve Gemini fark etmez. Talimat dosyaları buraya işaret eder: [`AGENTS.md`](../AGENTS.md), [`CLAUDE.md`](../CLAUDE.md), [`GEMINI.md`](../GEMINI.md), [`.agent/rules/kalite-kapilari.md`](../.agent/rules/kalite-kapilari.md) ve proje ajanlarının tanımları (`.claude/agents/*.md`). Ajan teslimden önce `npm run kapi` koşturur ve sonucu sayılarıyla raporlar.

Ajan şunları **yapmaz**:

- tarayıcıdan gizlemek için dizgi bölmek (`['', 'tmp'].join('/')` gibi), kodu veri dosyasına taşımak;
- bastırma, dışlama ya da eşik değişikliği;
- testi zayıflatmak;
- `--no-verify`;
- kullanılmayan dosya bırakmak ya da tek seferlik betik, rapor, plan eklemek (repo hijyeni);
- başka bir ajanın çalıştığı dala yazmak (aynı dala aynı anda tek ajan; devralmadan önce o ajan durdurulur).

## Depo sahibi için: `main` koruması

Kapıları zorunlu kılan son halka budur. Yalnız depo yöneticisi açabilir; katkıcıların yazma yetkisi yetmez. Kural seti [`kalite/main-korumasi.json`](../kalite/main-korumasi.json)'dadır:

- PR zorunlu;
- 1 onay, CODEOWNERS onayı, yeni push eski onayı düşürür;
- `verify` ve `sonar` yeşil ve dal güncel;
- yorumlar çözülmüş;
- zorla push ve dal silme yasak.

```bash
gh api -X POST repos/onurdemir01/PORTAL-BMW-main/rulesets --input kalite/main-korumasi.json
```

**Kapsam raporu iş akışı** (`kapsam-raporu.yml`) `main`'e kendisi yazar. Koruma açıkken bunun için bir **deploy key** gerekir:

1. Yazma yetkili bir deploy key oluşturulur (Settings › Deploy keys).
2. Özel anahtarı `KAPSAM_DEPLOY_KEY` sırrına konur.
3. Kural seti deploy key'lere atlama izni verir (`bypass_actors`).

Sır tanımlı değilse iş akışı eskisi gibi `GITHUB_TOKEN` ile dener; koruma açıkken bu push reddedilir.
