# Playbook Kayıtları — AI'ın Kendi Kararıyla Çağırdığı Tanılama Araçları

Bu doküman, AI Analist'in sohbette kendi kararıyla çağırabildiği salt-okunur Ansible
tanılama playbook'larının (JVM heap, network, disk, sistem sağlığı, OpenShift pod durumu, vb.)
nasıl çalıştığını ve yeni bir tane nasıl ekleneceğini anlatır.

## Bu sistem neyi çözüyor, ne DEĞİL

Bu, portaldaki **ayrı** "AWX'ten template listele → Self Service kataloğuna kaydet" akışıyla
(`AnsibleConfigTab.tsx`, `SelfServiceAdminTab.tsx`, `ansible-ss-items.json`) **karıştırılmamalı**.
O akış kullanıcının portal üzerinden manuel tetiklediği self-service işlemler içindir.

Playbook Kayıtları sistemi ise **AI'ın sohbette otomatik/kendi kararıyla** çağırdığı, her zaman
salt-okunur (read-only), parametreleri AI'ın kendisinin doldurduğu tanılama araçları içindir.
İkisi tamamen paralel, birbirine dokunmayan iki sistemdir.

## Mimari — tek bakışta

1. `server/ansible/playbooks/*.yml` — salt-okunur Ansible playbook dosyaları (dosya sistemi,
   yalnızca referans/dokümantasyon amaçlı — gerçek çalıştırma AWX üzerinden olur).
2. `ansible_playbook_registry` (DB tablosu) — hangi playbook'un hangi AWX job template ID'sine
   karşılık geldiğinin tek doğruluk kaynağı. `server/db/mssql-setup.cjs` içinde idempotent olarak
   kurulur ve 7 satırlık başlangıç seed'i (`awx_template_id = NULL` ile) eklenir.
3. `server/ansible/playbook-registry.cjs` — DB CRUD katmanı + **`getEffectiveTemplateId(row)`**:
   önce DB'deki `awx_template_id`'ye bakar, o boşsa `.env`'deki `env_var_name` değişkenine bakar.
   İkisi de yoksa `null` döner.
4. `server/ai-analyst/portal-tools.cjs` → `buildRegistryTools()` — DB'deki `enabled=1` satırları
   okur, her biri için `getEffectiveTemplateId()` çağırır. **Template ID bulunamayan satır sessizce
   atlanır** — bu, "tanımlanmamışsa kullanıcı fark etmemeli" kuralının uygulandığı tek yer. AI'a o
   araç hiç sunulmaz; dolayısıyla AI onu hiçbir zaman çağırıp hata alamaz.
5. `server/ansible/runner.cjs` — admin CRUD route'ları (`/api/ansible/playbooks*`) + herkese açık
   `GET /api/ansible/playbooks/available` (yalnızca `enabled` + template ID'si çözülebilen
   satırları döner, template ID'nin kendisini asla sızdırmaz).
6. `src/components/admin/tabs/PlaybookRegistryTab.tsx` — Admin > Playbook Kayıtları ekranı
   (ekle/düzenle/sil, template ID kaynağını "DB" / ".env" / "Tanımsız" rozetiyle gösterir).
7. `src/components/logx_v2/LogXWizardPage.tsx` (eski: `src/components/logx/LogXPage.tsx`, kaldırıldı) — seçili host için `available()`'dan gelen araçları
   dinamik buton listesi olarak gösterir, `POST /api/logx/playbook-run` ile çalıştırır.

## Yeni bir tanılama playbook'u eklemek (kod değişikliği GEREKMEZ)

1. **Playbook'u yaz** — `server/ansible/playbooks/` altına, mevcut playbook'larla (`jvm_heap_status.yml`
   vb.) AYNI konvansiyonu takip ederek:
   - `hosts: "{{ target_hosts | default('all') }}"`
   - `gather_facts: false`, `become: false`
   - Her task'ta `ignore_errors: true` ve (shell/command varsa) `changed_when: false`
   - Shell operatörü (`||`, `|`, `2>/dev/null` vb.) kullanan HER task `ansible.builtin.shell`
     olmalı — `ansible.builtin.command` shell çağırmaz, operatörleri işleyemez ve task'ı
     hard-fail eder.
   - Sonuçları `ansible.builtin.debug` ile `.stdout_lines` olarak yüzeye çıkar (AWX job
     çıktısında görünmesi için).
   - `ansible-playbook --syntax-check` ve `ansible-lint --profile production` ile doğrula.
2. **AWX'te bir job template olarak kaydet** (bu adım portalın dışında, kurumsal AWX/Tower
   arayüzünden yapılır) ve numeric template ID'yi not al.
3. **Admin > Playbook Kayıtları**'ndan yeni kayıt ekle: anahtar adı (`key_name`, örn.
   `dns_lookup_check`), görünen ad, açıklama (AI'ın "ne zaman kullanmalı" kararını buradan verir),
   kategori, ve AWX template ID (DB'ye direkt yazılır) **VEYA** template ID alanını boş bırakıp
   `.env`'e `AWX_<ANAHTAR_BÜYÜK_HARF>_TEMPLATE_ID=<id>` satırı ekle (otomatik oluşan
   `env_var_name` alanı bunu bekler).
4. Hepsi bu — **kod değişikliği veya sunucu yeniden başlatma gerekmez** (env değişikliği hariç;
   `.env` değişikliği sunucu restart'ı gerektirir, DB üzerinden template ID girmek gerektirmez).

## `host_target` vs `ocp_cluster` handler

- **`host_target`** (varsayılan, admin ekranından oluşturulan HER yeni kayıt bunu kullanır):
  tek parametre — `hostname`. AI veya LogX sayfası bir host adı verir, playbook
  `target_hosts` extra_var'ı olarak alır. Yeni playbook'ların neredeyse tamamı bu kalıba uyar.
- **`ocp_cluster`**: yalnızca `ocp_pod_status` seed satırı için — cluster adından jump/bastion
  host çözümlemesi gerektiren özel mantık (`makeOcpPodStatusTool` içinde, `portal-tools.cjs`).
  Bu handler yalnızca kod tarafında tanımlıdır, admin ekranından yeni `ocp_cluster` kaydı
  oluşturulamaz (silinemez de — UI'da kilitli).

## "Sessiz başarısızlık" ilkesi — neden ve nasıl

Kullanıcı gereksinimi açıktı: bir playbook yapılandırılmamışsa veya bir sorunu varsa, sohbetteki
kişi bunu ASLA fark etmemeli. Bu üç katmanda uygulanır:

1. `getEffectiveTemplateId()` — DB VEYA env'den ID bulunamazsa `null` (hata fırlatmaz).
2. `buildRegistryTools()` — `null` dönen satırları `continue` ile atlar (AI'a o araç hiç
   sunulmaz — LLM onu görmediği için asla çağırmaya çalışamaz).
3. `GET /api/ansible/playbooks/available` — aynı filtreyi LogX sayfası için uygular; buton hiç
   render edilmez.

Yalnızca **admin** ekranında (Playbook Kayıtları), yapılandırma eksikliği görünür kılınır
("Tanımsız" rozeti) — çünkü orayı düzeltecek kişi zaten admin'dir.

## Dokunulmayan sistemler

`AnsibleConfigTab.tsx` (gerçek AWX template'lerini listeleme), `SelfServiceAdminTab.tsx` /
`SelfServicePage.tsx` (`ansible-ss-items.json`, `ansibleApi.saveSsItem`/`launchSs`) — bunlar bu
sistemin dışındadır ve bu playbook kayıt sistemi tarafından hiçbir şekilde değiştirilmez veya
üzerine yazılmaz.

## Yazan iş kayıtları (AI aracı değil)

Bazı kayıtlar AI tanılama aracı değildir: Portal ekranı onları anahtarla çağırır. Şablonun playbook'u
`server/ansible/template-preflight.cjs` (`BEKLENEN_PLAYBOOK`) ile doğrulanır; yanlış şablon eşlenmişse iş başlamaz.

| Anahtar               | Playbook                                                 | Ekran                                                                                                                                                                                                          | Ortam değişkeni                   |
| --------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `spa_package_install` | `bmw_portal/spa_package_install/spa_package_install.yml` | Nginx Hub > SPA Uygulamaları > Nginx filoları > Intranet, paket kurulumu; Eşitle düğmesi (Nginx filoları satırı, Uygulamalar açılımı; kurulu uygulamayı OpenShift sürümüne, `op: upgrade`) (Admin, PROD onayı) | `SPA_PACKAGE_INSTALL_TEMPLATE_ID` |

Şablon kurulumu ve kurum değerleri: [spa_package_install README](../server/ansible/playbooks/bmw_portal/spa_package_install/README.md).
`spa_package_install` bastion'a gitmez: envanter ve makine kimliği `bmw_nginx/nginx_deployment_spa` şablonuyla
aynıdır, OpenShift kimliği (`bmw_openshift_jobs/global_variables/credentials.yaml`) gerekmez. `application.json`
uygulamanın route'undaki `/config`'ten Nginx sunucusunca çekilir.

## AWX sunucu geçişi (maestro2 → maestro3): Self Servis Taşıma

OpsX, ScaleX, LogX gibi modüllerin template bağları bu ekranda (Playbook Kayıtları) sunucu ve
template numarası değiştirilerek taşınır. **Self Servis servisleri burada değildir**; onlar
**Admin → Otomasyon → Self Servis Taşıma** ekranından taşınır (2026-11-10).

Her servis (Self Servis kartı) bağımsız bir birimdir. Akış:

1. **Rapor (kuru):** Kaynak/hedef sunucu seçilir (varsayılan maestro2 → maestro3). Hedefte
   **aynı adlı** (boşluk kırpılır, büyük/küçük harf duyarlı) template otomatik eşlenir;
   eşleşmeyen ya da birden çok aday olan servis için hedef listeden elle seçilir.
2. **Durum çipleri:** `ESLESME_YOK > ENGEL > SURVEY_BOS > SURVEY_FARKLI > OZELLESTIRME_UYUMSUZ > HAZIR`,
   ayrıca `TASINDI` / `GERI_ALINDI`. Engel: kaynak template için bekleyen Smart bileti ya da
   zamanlanmış OCO, hedef template'in başka bir servise ya da Playbook Kayıtları satırına bağlı
   olması, izin listesi, okunamayan sorgu (bilinmeyen sayı sıfır sayılmaz).
3. **Survey'i hedefe yaz** (onaylı): kaynak AWX survey'i hedefe yazılır — önce spec, sonra
   survey açılır, sonra geri okunup karşılaştırılır. Parola varsayılanları kaynaktan kopyalanmaz;
   hedefte aynı parola sorusunun varsayılanı varsa korunur, yoksa AWX'te elle girilir (ekran
   listeler). Hedef başka bir servise / Playbook Kayıtları'na bağlıysa, izin listesi dışındaysa ya
   da başka servisle çakışıyorsa yazım reddedilir; ekranın gördüğü hedef survey hash'i zorunludur. Portal Survey Tasarımcısı kullanan serviste hedef survey'i kapatılır.
   Portal kaynak sunucuya yalnız okuma isteği gönderir.
4. **Deneme koşusu:** servis ayarları (Smart onayı, alan ayarları, koşullar) hedef template'e
   kopyalanır; kart bağlanmadan önce doğrulama ve isteğe bağlı gerçek bir iş koşulur. Smart onaylı
   serviste gerçek deneme yalnız Admin "Smart onayını atla" açıkken koşar (Smart'ta talep açılmaz).
5. **Taşı:** tek transaction. Kart yerinde güncellenir (kimlik, başlık, `/self-service/<slug>`
   bağlantısı, erişim ve açık/kapalı durumu değişmez). Geçerli deneme ya da en az 10 karakter
   gerekçe şarttır; gerekçe denetime yazılır. Hedef ayar satırı her zaman kaynağın birebir
   kopyası olur: kaynakta ayar yoksa hedefteki (bayat) satır arşivlenip silinir.
6. **Geri al:** kart kaynak bağına döner. Kart bu arada başka template'e bağlandıysa reddedilir;
   taşımadan sonra ayar değiştiyse onay ister. Kaynak sunucu Portal'da kapalıysa ya da kaynak
   template okunamıyorsa geri alma reddedilir. Taşınmış kartın bağı Self Servis listesinden
   (Servis Ekle/Düzenle/Sil) değiştirilemez; kart yine de başka bağa döndüyse geri al penceresi
   yalnız kaydı kapatır (kart değişmez).

Taşınmayanlar: iş geçmişi, Smart talepleri ve OCO kayıtları kaynak sunucuda salt-okunur kalır
(servisin Geçmiş sekmesi eski işleri göstermeye devam eder). **Kaynak ayar satırı silinmez,
kopyalanır**: eski işlerin çıktı filtresi oradan okunur. Envanter yenilemenin sabit #612 /
"maestro2" bağı, uzun iş iptal listesi/token'ı ve AWX'te Portal dışında kurulmuş zamanlamalar
bu ekranın kapsamı dışındadır (ekran uyarır).

Kayıt tablosu: `ansible_ss_migrations` (kart başına tek açık kayıt, filtreli tekil indeks).
Kod: `server/ansible/ss-tasima.cjs` (saf çekirdek), `ss-tasima-rotalari.cjs` (uçlar),
`ss-ozellestirme-dogrulama.cjs` (`/ss/custom` ile ortak ayar doğrulaması).
