// server/db/mssql-setup.cjs - Portal tablolarini MSSQL'de olusturur
'use strict';
// Creates portal tables in MSSQL if they don't exist.
// Called once at server startup.

const { getPool } = require('../inventory/mssql.cjs');

// OCO senkron tablolari (2026-12-14, server/oco/senkron.cjs); TABLES listesinde adla anilir.
const OCO_KAYIT_DDL = `
      CREATE TABLE oco_kayit (
        oco_no       BIGINT        NOT NULL PRIMARY KEY,
        ozet         CHAR(64)      NOT NULL,
        konu         NVARCHAR(500) NULL,
        durum        NVARCHAR(500) NULL,
        etki         NVARCHAR(500) NULL,
        surec        NVARCHAR(500) NULL,
        pcab         BIT           NOT NULL DEFAULT 0,
        iliski       NVARCHAR(500) NULL,
        plan_bas     DATETIME2     NULL,
        plan_bit     DATETIME2     NULL,
        ger_bas      DATETIME2     NULL,
        ger_bit      DATETIME2     NULL,
        acilis       DATETIME2     NULL,
        ilk_gorulme  DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
        son_gorulme  DATETIME2     NOT NULL DEFAULT GETUTCDATE()
      )`;
const OCO_KAYIT_GECMIS_DDL = `
      CREATE TABLE oco_kayit_gecmis (
        id      BIGINT IDENTITY(1,1) PRIMARY KEY,
        oco_no  BIGINT        NOT NULL,
        alan    NVARCHAR(40)  NOT NULL,
        eski    NVARCHAR(500) NULL,
        yeni    NVARCHAR(500) NULL,
        zaman   DATETIME2     NOT NULL DEFAULT GETUTCDATE()
      )`;

// OCO'ya Portal'da eklenen kisi (rolle) / etiket / not (2026-12-14, server/oco/ek-bilgi.cjs). servise_yazildi_at bos =
// OCO servisine henuz yazilmadi (yazma ucu yapilandirilinca islenir).
const OCO_EK_BILGI_DDL = `
      CREATE TABLE oco_ek_bilgi (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        oco_no              BIGINT         NOT NULL,
        tur                 NVARCHAR(10)   NOT NULL,
        rol                 NVARCHAR(60)   NULL,
        deger               NVARCHAR(2000) NOT NULL,
        ekleyen             NVARCHAR(128)  NULL,
        ekleme_at           DATETIME2      NOT NULL DEFAULT GETUTCDATE(),
        guncelleyen         NVARCHAR(128)  NULL,
        guncelleme_at       DATETIME2      NOT NULL DEFAULT GETUTCDATE(),
        servise_yazildi_at  DATETIME2      NULL
      )`;

const TABLES = [
  {
    name: 'inventory_hosts',
    sql: `
      CREATE TABLE inventory_hosts (
        id                 INT IDENTITY(1,1) PRIMARY KEY,
        hostname           NVARCHAR(255) NOT NULL,
        fqdn               NVARCHAR(255),
        ip                 NVARCHAR(45) NOT NULL,
        environment        NVARCHAR(50),
        product_type       NVARCHAR(100),
        middleware_type    NVARCHAR(100),
        middleware_version NVARCHAR(50),
        port               INT NOT NULL DEFAULT 1111,
        is_active          BIT NOT NULL DEFAULT 1,
        notes              NVARCHAR(MAX),
        server_type        NVARCHAR(50) DEFAULT 'generic',
        created_at         DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at         DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  // logx_permissions ve logx_sessions (eski port-1111 proxy'nin fail-closed per-host ACL'i
  // ve proxy oturumlari) Faz 7 kesiminde KALDIRILDI — LogX v2 varsayilan-acik
  // logx_v2_restrictions modelini ve request-tabanli job takibini kullaniyor. Mevcut
  // production DB'de bu tablolar varsa dokunulmadi (yalnizca bundan boyle
  // olusturulmuyor/yonetilmiyor) — canli veri kaybi riski tasiyan bir DROP TABLE hicbir
  // zaman burada calistirilmaz.
  {
    name: 'logx_audit_logs',
    sql: `
      CREATE TABLE logx_audit_logs (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        session_id  NVARCHAR(36),
        username    NVARCHAR(255) NOT NULL,
        auth_source NVARCHAR(50),
        role        NVARCHAR(50),
        target_host NVARCHAR(255),
        target_ip   NVARCHAR(45),
        action      NVARCHAR(100) NOT NULL,
        result      NVARCHAR(50),
        detail      NVARCHAR(MAX),
        client_ip   NVARCHAR(45),
        prev_hash   NVARCHAR(64),
        entry_hash  NVARCHAR(64),
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    name: 'ansible_job_history',
    sql: `
      CREATE TABLE ansible_job_history (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        username      NVARCHAR(255) NOT NULL,
        awx_server_id INT,
        template_id   INT NOT NULL,
        template_name NVARCHAR(500),
        job_id        INT NOT NULL,
        status        NVARCHAR(50),
        started_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        finished_at   DATETIME2,
        params        NVARCHAR(MAX)
      )`
  },
  {
    // AI'in sohbette kendi karariyla cagirabildigi salt-okunur tanilama playbook'larinin
    // kaydi — hangi AWX template ID'sinin hangi playbook'a karsilik geldigi burada (admin
    // ekranindan) VEYA env_var_name uzerinden .env'de tutulur (bkz. server/ansible/
    // playbook-registry.cjs getEffectiveTemplateId). Bir satirin hicbir kaynaktan template
    // ID'si yoksa ilgili AI araci sessizce olusturulmaz — kullanici bunu asla gormez.
    name: 'ansible_playbook_registry',
    sql: `
      CREATE TABLE ansible_playbook_registry (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        key_name        NVARCHAR(100) NOT NULL UNIQUE,
        display_name    NVARCHAR(255) NOT NULL,
        description     NVARCHAR(MAX),
        category        NVARCHAR(50) NOT NULL DEFAULT 'genel',
        handler         NVARCHAR(30) NOT NULL DEFAULT 'host_target',
        playbook_path   NVARCHAR(255),
        awx_template_id INT NULL,
        env_var_name    NVARCHAR(100),
        enabled         BIT NOT NULL DEFAULT 1,
        created_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Admin > Playbook Kayitlari: silinen VARSAYILAN (PLAYBOOK_REGISTRY_SEED) satirlarin izi
    // (2026-11-02, Portal DB). Seed "yoksa ekle" her acilista calistigi icin admin'in sildigi
    // varsayilan satir restart'ta geri geliyordu. Bu tabloda anahtari olan satir seed
    // tarafindan BIR DAHA eklenmez; "Geri yukle" izi siler ve seed satirini yeniden ekler.
    // Iz silme ile AYNI islemde (tek batch, XACT_ABORT) yazilir - bkz. playbook-registry.cjs.
    name: 'ansible_playbook_registry_silinen',
    sql: `
      CREATE TABLE ansible_playbook_registry_silinen (
        key_name    NVARCHAR(100) NOT NULL PRIMARY KEY,
        deleted_by  NVARCHAR(255) NULL,
        deleted_at  DATETIME2     NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  // ── LogX v2 (guvenli dosya indirme yeniden tasarimi) ────────────────────────
  {
    // Sihirbaz oturumu basina bir satir — resumable state machine + TOCTOU kaynagi.
    // discovery_result_json, transfer isteginin karsilastirilacagi TEK dogruluk kaynagidir.
    name: 'logx_v2_requests',
    sql: `
      CREATE TABLE logx_v2_requests (
        id                    INT IDENTITY(1,1) PRIMARY KEY,
        request_id            NVARCHAR(36) NOT NULL DEFAULT NEWID(),
        username              NVARCHAR(255) NOT NULL,
        auth_source           NVARCHAR(50) NOT NULL DEFAULT 'local',
        role                  NVARCHAR(50),
        session_token         NVARCHAR(128) NOT NULL,
        platform              NVARCHAR(20) NOT NULL,
        state                 NVARCHAR(30) NOT NULL DEFAULT 'draft',
        input_json            NVARCHAR(MAX),
        discovery_result_json NVARCHAR(MAX),
        selected_files_json   NVARCHAR(MAX),
        error_message         NVARCHAR(MAX),
        created_at            DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at            DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at            DATETIME2 NOT NULL,
        UNIQUE(request_id)
      )`
  },
  {
    // Bir request_id altinda 1..N AWX job'i (orn. OCP'de namespace-discovery + discover-fetch
    // ayri job'lardir) — her biri kendi awx_job_id'siyle ayri ayri izlenir.
    name: 'logx_v2_jobs',
    sql: `
      CREATE TABLE logx_v2_jobs (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        request_id          NVARCHAR(36) NOT NULL,
        job_type            NVARCHAR(30) NOT NULL,
        awx_server_id       INT NOT NULL,
        awx_job_id          INT NOT NULL,
        status              NVARCHAR(20) NOT NULL DEFAULT 'pending',
        extra_vars_redacted NVARCHAR(MAX),
        artifacts_json      NVARCHAR(MAX),
        started_at          DATETIME2,
        finished_at         DATETIME2,
        error_message       NVARCHAR(MAX),
        created_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        FOREIGN KEY (request_id) REFERENCES logx_v2_requests(request_id) ON DELETE CASCADE
      )`
  },
  {
    // Kripto-rastgele indirme token'lari — IDOR'a direncli (username+session_token bagli, TTL).
    name: 'logx_v2_downloads',
    sql: `
      CREATE TABLE logx_v2_downloads (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        token          NVARCHAR(64) NOT NULL,
        request_id     NVARCHAR(36) NOT NULL,
        username       NVARCHAR(255) NOT NULL,
        session_token  NVARCHAR(128) NOT NULL,
        staged_path    NVARCHAR(1000) NOT NULL,
        filename       NVARCHAR(500) NOT NULL,
        size_bytes     BIGINT,
        is_fallback    BIT NOT NULL DEFAULT 0,
        consumed_count INT NOT NULL DEFAULT 0,
        expires_at     DATETIME2 NOT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(token),
        FOREIGN KEY (request_id) REFERENCES logx_v2_requests(request_id) ON DELETE CASCADE
      )`
  },
  {
    // OpsX Thread/Heap Dump indirme token'lari — logx_v2_downloads ile AYNI IDOR-direncli
    // desen (kripto-rastgele token, TTL), ama LogX'in request/job state-machine'ine
    // (logx_v2_requests) BAGLANMAZ: OpsX'in kendi tek-tablolu, basit mekanizmasi
    // (bkz. server/opsx/downloads.cjs) — AWX job'i dogrudan awx_server_id/awx_job_id ile
    // izlenir, ayri bir "request" kavrami yok.
    name: 'opsx_dump_downloads',
    sql: `
      CREATE TABLE opsx_dump_downloads (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        token          NVARCHAR(64) NOT NULL,
        username       NVARCHAR(255) NOT NULL,
        awx_server_id  INT NOT NULL,
        awx_job_id     INT NOT NULL,
        staged_path    NVARCHAR(1000) NOT NULL,
        filename       NVARCHAR(500) NOT NULL,
        size_bytes     BIGINT,
        consumed_count INT NOT NULL DEFAULT 0,
        expires_at     DATETIME2 NOT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(token)
      )`
  },
  {
    // OpsX WAS kilidi (2026-10-02) - compare-and-set, ScaleX tryLockRestore deseni
    // (bkz. server/opsx/was-state.cjs). Anahtar basina TEK satir; satir SILINMEZ,
    // kilit `held = 0` UPDATE'iyle birakilir (TBMWANS'ta DELETE yok). Iki anahtar tipi:
    //   A|<APP>                          - ayni uygulamanin baska hostunda is suruyorsa 409
    //   T|<HOST>|<cell>|<node>|<server>  - ayni JVM'e ikinci is
    // lock_key disindaki tum kolonlar NULL olabilir: eski/yarim satir CAS'i bozmaz.
    name: 'opsx_was_locks',
    sql: `
      CREATE TABLE opsx_was_locks (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        lock_key       NVARCHAR(450) NOT NULL,
        held           BIT NULL,
        holder         NVARCHAR(255) NULL,
        lock_id        NVARCHAR(64) NULL,
        target_desc    NVARCHAR(500) NULL,
        locked_until   DATETIME2 NULL,
        awx_server_id  INT NULL,
        awx_job_id     INT NULL,
        last_op_finished_at NVARCHAR(40) NULL,
        created_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        updated_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        UNIQUE(lock_key)
      )`
  },
  {
    // OpsX WAS islem kaydi (2026-10-02) - baslatilan her WAS isi icin TEK satir; satir
    // SILINMEZ. (1) Sonuc denetimi isareti: audited_at IS NULL kosullu UPDATE (CAS) -
    // opsx_was_result denetimi yalniz bir kez yazilir; genel ss/job-status ucunun
    // ansible_job_history.finished_at'i doldurmasi bunu etkilemez. (2) Sahiplik yedegi:
    // ansible_job_history yazilamadiysa WAS durum ucu sahibi buradan okur. (3) Sunucu
    // tarafi uzlastiricinin kuyrugu (sekme kapansa da sonuc yazilir, kilit birakilir).
    name: 'opsx_was_ops',
    sql: `
      CREATE TABLE opsx_was_ops (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        awx_server_id  INT NOT NULL,
        awx_job_id     INT NOT NULL,
        request_id     NVARCHAR(64) NULL,
        username       NVARCHAR(255) NULL,
        params         NVARCHAR(MAX) NULL,
        result         NVARCHAR(20) NULL,
        before_state   NVARCHAR(20) NULL,
        after_state    NVARCHAR(20) NULL,
        awx_status     NVARCHAR(20) NULL,
        awx_finished   NVARCHAR(40) NULL,
        audited_at     DATETIME2 NULL,
        created_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        UNIQUE(awx_server_id, awx_job_id)
      )`
  },
  {
    // A4 fetch-back: log-kaynak host NFS'e ERISEMEZSE arsivi portal'a HTTP ile push eder.
    // Bu tablo tek-kullanimlik, TTL'li ingest token'larini tutar (kaynak host bu token'li
    // URL'ye upload yapar → portal fallback dizinine yazar). Bkz. server/logx/v2/ingest.cjs.
    name: 'logx_v2_ingest',
    sql: `
      CREATE TABLE logx_v2_ingest (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        token          NVARCHAR(64) NOT NULL,
        request_id     NVARCHAR(36) NOT NULL,
        filename       NVARCHAR(500) NOT NULL,
        fallback_dir   NVARCHAR(1000) NOT NULL,
        consumed       BIT NOT NULL DEFAULT 0,
        received_bytes BIGINT,
        expires_at     DATETIME2 NOT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(token),
        FOREIGN KEY (request_id) REFERENCES logx_v2_requests(request_id) ON DELETE CASCADE
      )`
  },
  {
    // OpenShift env→tenant→cluster hiyerarsisi — admin CRUD, portal DB'sinde YALNIZCA
    // tanimlayicilar tutulur (cluster URL/credential ayri, harici bir projede yasar).
    name: 'ocp_cluster_index',
    sql: `
      CREATE TABLE ocp_cluster_index (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        env          NVARCHAR(30) NOT NULL,
        tenant       NVARCHAR(100) NOT NULL,
        cluster_name NVARCHAR(150) NOT NULL,
        is_active    BIT NOT NULL DEFAULT 1,
        created_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(env, tenant, cluster_name)
      )`
  },
  {
    // {tenant}_{env} → terminal/bastion host eslemesi — job'in hangi sunucu uzerinde (oc
    // CLI zaten login akisini bilen) calisacagini belirler.
    name: 'ocp_terminal_host_map',
    sql: `
      CREATE TABLE ocp_terminal_host_map (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        tenant        NVARCHAR(100) NOT NULL,
        env           NVARCHAR(30) NOT NULL,
        terminal_host NVARCHAR(255) NOT NULL,
        is_active     BIT NOT NULL DEFAULT 1,
        created_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(tenant, env)
      )`
  },
  {
    // credentials.yaml icindeki vault DEGISKEN ADLARININ katalogu (svcac_gar, svcac_das,
    // svcac_gtek ...). Admin buradan ekler/duzenler/siler; OCP Cluster Hiyerarsisi
    // ekranindaki "Vault Anahtari" alani onerilerini BURADAN alir — daha once oneriler
    // mevcut cluster satirlarindan turetiliyordu, yani hic kullanilmamis bir anahtar
    // hicbir zaman onerilmiyordu.
    //
    // PAROLA BURADA YOK ve OLMAYACAK: yalnizca anahtarin ADI tutulur. Parolayi playbook
    // AWX vault'undan lookup('vars', <ad>) ile cozer.
    name: 'ocp_vault_key_catalog',
    sql: `
      CREATE TABLE ocp_vault_key_catalog (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        key_name         NVARCHAR(128) NOT NULL,
        default_username NVARCHAR(128) NULL,
        description      NVARCHAR(400) NULL,
        is_active        BIT NOT NULL DEFAULT 1,
        created_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(key_name)
      )`
  },
  {
    // OCP namespace ONBELLEGI. Namespace kesfi bugune kadar REQUEST-SCOPED idi
    // (logx_v2_requests.discovery_result_json, 24s TTL) — yani her kullanici her seferinde
    // yeniden AWX job'i calistiriyordu ve sonuc kimseyle paylasilmiyordu. Bu tablo sonucu
    // kullanicilar arasi paylasilir hale getirir: sihirbaz ONCE buradan okur, kullanici
    // aradigini bulamazsa "Burada kesfet" ile taze tarama tetikler.
    // TTL dolunca satir SILINMEZ, `stale` olarak isaretlenip yine gosterilir (bayat veri,
    // hic veri olmamasindan iyidir — bkz. logx/v2/legacy.cjs snapshot fallback deseni).
    name: 'ocp_namespace_cache',
    sql: `
      CREATE TABLE ocp_namespace_cache (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        env          NVARCHAR(30) NOT NULL,
        tenant       NVARCHAR(64) NOT NULL,
        cluster_name NVARCHAR(64) NOT NULL,
        namespace    NVARCHAR(100) NOT NULL,
        source       NVARCHAR(32) NOT NULL DEFAULT 'discovery',
        fetched_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at   DATETIME2 NULL,
        is_deleted   BIT NOT NULL DEFAULT 0,
        UNIQUE(env, tenant, cluster_name, namespace)
      )`
  },
  {
    // OCP namespace ICINDEKI is yuku/ag objeleri onbellegi. Kullanici uygulama adini
    // bilmek zorunda kalmasin diye: sihirbaz listeyi buradan gosterir, bulunamazsa
    // "Burada kesfet" ile logx_ocp_app_discovery playbook'u calisir.
    // `kind` obje tipidir (Deployment/StatefulSet/Service/Route/...); ayni namespace'te
    // ayni ada sahip FARKLI tipler olabilir, bu yuzden UNIQUE'e dahildir.
    name: 'ocp_app_cache',
    sql: `
      CREATE TABLE ocp_app_cache (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        env           NVARCHAR(30) NOT NULL,
        tenant        NVARCHAR(64) NOT NULL,
        cluster_name  NVARCHAR(64) NOT NULL,
        namespace     NVARCHAR(100) NOT NULL,
        kind          NVARCHAR(32) NOT NULL,
        app_name      NVARCHAR(150) NOT NULL,
        replicas      INT NULL,
        image         NVARCHAR(512) NULL,
        label_app     NVARCHAR(256) NULL,
        created_at_k8s DATETIME2 NULL,
        payload_json  NVARCHAR(MAX) NULL,
        source        NVARCHAR(32) NOT NULL DEFAULT 'discovery',
        fetched_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at    DATETIME2 NULL,
        is_deleted    BIT NOT NULL DEFAULT 0,
        UNIQUE(env, tenant, cluster_name, namespace, kind, app_name)
      )`
  },
  {
    // Uygulama TARAMASININ kendisinin kaydi — sonucu degil.
    //
    // NEDEN VAR (2026-08-10): `ocp_app_cache` yalnizca BULUNAN uygulamalari tutuyordu ve
    // `getApps` "onbellekte var mi"yi `rows.length > 0` ile olcuyordu. Gercekten BOS bir
    // namespace tarandiginda hicbir satir yazilmadigi icin sonuc "hic taranmamis"tan
    // ayirt edilemiyordu: sihirbaz her giriste ~1 dk'lik AWX job'ini yeniden aciyordu ve
    // kullaniciya hep ayni "kayit yok" cumlesi gosteriliyordu.
    //
    // Burada BOS sonuc da bir kayittir (app_count = 0) — "tarandi, bos cikti" artik
    // bilinebilir bir durum.
    name: 'ocp_app_scan_log',
    sql: `
      CREATE TABLE ocp_app_scan_log (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        env           NVARCHAR(30) NOT NULL,
        tenant        NVARCHAR(64) NOT NULL,
        cluster_name  NVARCHAR(64) NOT NULL,
        namespace     NVARCHAR(100) NOT NULL,
        app_count     INT NOT NULL DEFAULT 0,
        scanned_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(env, tenant, cluster_name, namespace)
      )`
  },
  {
    // ScaleX kesfinde OKUNAMAYAN nesne tipleri. Kesif her tip icin bir rapor satiri
    // uretiyor (WORKLOAD_KIND;WARN) ama bu satirlar hicbir yerde BIRIKMIYORDU: her
    // kullanici ayni duvari kendi ekraninda goruyor, platform ekibine ayni talep
    // tekrar tekrar aciliyor ve hangi namespace'te neyin eksik oldugu kimsede toplu
    // halde durmuyordu.
    //
    // `reason` iki degerden biri: `no_permission` (platformdan ISTENEBILIR) ya da
    // `api_absent` (o tip cluster'da kurulu degil — YAPILACAK BIR SEY YOK). Ikisini
    // ayirmak sart: ikincisi icin acilan bir RBAC talebi asla cozulmez.
    //
    // `first_seen_at` KORUNUR, `last_seen_at` her kesifte tazelenir: bir eksigin ne
    // zamandir durdugu, ne kadar siklikla karsilasildigindan daha cok sey anlatir.
    name: 'scalex_rbac_findings',
    sql: `
      CREATE TABLE scalex_rbac_findings (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        env            NVARCHAR(30) NOT NULL,
        tenant         NVARCHAR(64) NOT NULL,
        cluster_name   NVARCHAR(64) NOT NULL,
        namespace      NVARCHAR(100) NOT NULL,
        kind           NVARCHAR(64) NOT NULL,
        resource_name  NVARCHAR(200),
        reason         NVARCHAR(32) NOT NULL,
        verb           NVARCHAR(32),
        first_seen_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        last_seen_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(env, tenant, cluster_name, namespace, kind)
      )`
  },
  {
    // KESIF SURE OLCUMU - "kesif yavas" tartismasini KANITA baglayan tablo.
    //
    // NEDEN AYRI TABLO (denetim kaydi yerine): `scalex_discovery_result` denetim
    // satirinin `detail` alani 2000 karakterle sinirli ve zaten dolu; olcumu
    // oraya sikistirmak, kapsam buyudugunde ilk dusen seyin olcum olmasi
    // demekti. Ustelik denetim kaydi SORGULANMAK icin degil OKUNMAK icin var:
    // "son N kesfin cluster basina dagilimi" orada JSON ayristirmasi gerektirirdi.
    //
    // BUYUME SINIRI: her kesif cluster basina BIR satir yazar ve yazimdan sonra
    // saklama suresinden eski satirlar silinir. Bu depoda sinirsiz birikim bir
    // sisme/OOM sinifiydi; olcum tablosu da istisna degil.
    name: 'scalex_discovery_timing',
    sql: `
      CREATE TABLE scalex_discovery_timing (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        env            NVARCHAR(30) NOT NULL,
        tenant         NVARCHAR(64) NOT NULL,
        cluster_name   NVARCHAR(64) NOT NULL,
        namespace      NVARCHAR(100) NULL,
        mode           NVARCHAR(32) NOT NULL,
        -- Taranan tip sayisi ve yetenek onbelleginin ISE YARAYIP yaramadigi.
        -- Ikisi de yalnizca workloads modunda anlamli; digerlerinde NULL.
        -- NULL = OLCULMEDI; 0 ile karistirilmamali.
        kinds          INT NULL,
        cached         BIT NULL,
        -- setup: bastion + oc login + kubeconfig. discover: tip taramasi.
        -- AYRI tutulur: toplam sureye bakip oc cagrisi azaltmak, darbogaz
        -- login tarafindaysa hicbir sey kazandirmaz.
        setup_ms       INT NULL,
        discover_ms    INT NULL,
        elapsed_ms     INT NULL,
        awx_job_id     INT NULL,
        -- IS DUZEYI kirilim (her cluster satirinda ayni): AWX kuyrugu, acilis
        -- (proje + EE), playbook hazirlik/tasima/yayin ve AWX toplam suresi.
        queue_ms       INT NULL,
        boot_ms        INT NULL,
        prep_ms        INT NULL,
        transport_ms   INT NULL,
        publish_ms     INT NULL,
        job_ms         INT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Legacy EAR-klasor-son-eki ('-T','-D', son-ek-yok) → ortam etiketi — EnvanterApps.env
    // sutunu guvenilmez oldugu icin ortam etiketi BURADAN turetilir (admin duzeltebilir).
    name: 'logx_env_suffix_map',
    sql: `
      CREATE TABLE logx_env_suffix_map (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        suffix     NVARCHAR(20) NOT NULL,
        env_label  NVARCHAR(50) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(suffix)
      )`
  },
  {
    // Varsayilan-acik yetkilendirme: bir kaynagin (app/namespace) burada satiri YOKSA
    // herkese aciktir; satiri VARSA yalnizca asagidaki grants tablosundaki kullanicilar
    // (+ her zaman Admin) erisebilir. logx_permissions'in (fail-closed) tam tersi model.
    name: 'logx_v2_restrictions',
    sql: `
      CREATE TABLE logx_v2_restrictions (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        resource_type NVARCHAR(20) NOT NULL,
        resource_key  NVARCHAR(255) NOT NULL,
        description   NVARCHAR(500),
        created_by    NVARCHAR(255) NOT NULL,
        created_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(resource_type, resource_key)
      )`
  },
  {
    // Grup grant'lari AYRI tablo: mevcut `logx_v2_restriction_grants`ta
    // `username NOT NULL` + `UNIQUE(restriction_id, username)` var. Grup icin o kolonu
    // NULL'a acmak, MSSQL'in UNIQUE indeksi TEK bir NULL'a izin verdigi icin ayni
    // kisitlamaya IKINCI bir grup eklenmesini engellerdi. Paylasilan bir URETIM
    // tablosunun kisitini degistirmek yerine ayri tablo — LogX/OpsX/Telnet'te sifir
    // regresyon riski.
    name: 'logx_v2_restriction_group_grants',
    sql: `
      CREATE TABLE logx_v2_restriction_group_grants (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        restriction_id INT NOT NULL,
        group_dn       NVARCHAR(500) NOT NULL,
        created_by     NVARCHAR(255) NOT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(restriction_id, group_dn),
        FOREIGN KEY (restriction_id) REFERENCES logx_v2_restrictions(id) ON DELETE CASCADE
      )`
  },
  {
    // LogX KAYNAK SAHIPLERI (2026-10-01). Admin bir kaynaga (tip + anahtar) sahip
    // atar; sahip YALNIZCA o kaynagin kisitini ve izinlerini yonetir, sahip ekleyemez.
    // Kisitlama SATIRINA degil (tip, anahtar) ciftine bagli: kaynak henuz kisitli
    // degilken de sahip atanabilir. Baslangicta BOS — kimse sahip degil.
    // `principal_type` + `principal` NOT NULL: username/group_dn'i iki NULL'lanabilir
    // kolonda tutmak UNIQUE'i bozardi (MSSQL tek NULL'a izin verir — grant tablosu notu).
    name: 'logx_v2_restriction_owners',
    sql: `
      CREATE TABLE logx_v2_restriction_owners (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        resource_type  NVARCHAR(20) NOT NULL,
        resource_key   NVARCHAR(255) NOT NULL,
        principal_type NVARCHAR(10) NOT NULL,
        principal      NVARCHAR(500) NOT NULL,
        created_by     NVARCHAR(255) NOT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(resource_type, resource_key, principal_type, principal)
      )`
  },
  {
    // ScaleX — her (cluster x calistirma) icin BIR satir. Bes cluster'dan biri
    // dustugunde hangisinin geri alinmasi gerektigi ancak boyle belli olur.
    name: 'scalex_operations',
    sql: `
      CREATE TABLE scalex_operations (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        request_key      NVARCHAR(64) NOT NULL,
        username         NVARCHAR(255) NOT NULL,
        -- EYLEMI YAPANIN AD GRUPLARI (JSON dizi). "A'nin durdurdugunu A ve A'nin
        -- EKIBI gorsun" kurali icin gerekli: goruntuleyenin gruplarini oturumdan
        -- biliyoruz ama SAHIBIN gruplarini bilmiyoruz. Sonradan ogrenmenin yolu da
        -- yok (kisi ekip degistirebilir, ayrilabilir) — eylem anindaki uyelik yazilir.
        username_groups  NVARCHAR(MAX) NULL,
        env              NVARCHAR(50) NOT NULL,
        tenant           NVARCHAR(100) NOT NULL,
        cluster_name     NVARCHAR(200) NOT NULL,
        namespace        NVARCHAR(200) NOT NULL,
        action           NVARCHAR(20) NOT NULL,
        execution_mode   NVARCHAR(20) NOT NULL,
        target_replicas  INT NULL,
        app_names_json   NVARCHAR(MAX) NOT NULL,
        awx_server_id    INT NULL,
        awx_job_id       INT NULL,
        status           NVARCHAR(30) NOT NULL DEFAULT 'PENDING',
        overall_status   NVARCHAR(20) NULL,
        smart_ticket_id  INT NULL,
        oco_number       NVARCHAR(20) NULL,
        approval_state   NVARCHAR(30) NULL,
        approved_by      NVARCHAR(255) NULL,
        approved_at      DATETIME2 NULL,
        reason           NVARCHAR(1000) NULL,
        result_json      NVARCHAR(MAX) NULL,
        error_message    NVARCHAR(MAX) NULL,
        created_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // SAHIPSIZ DURUM KAYDI (2026-12-11, server/scalex/sahipsiz.cjs): cluster'da `scalex-state-<app>` ConfigMap'i
    // var ama portalda kaydi yok (AWX'ten dogrudan durdurulmus ya da kendiliginden kapanan kaydin artik
    // ConfigMap'i). Tarama yazar, taranan ciftte artik gorulmeyeni siler; yonetici "Portala al" ile aynaya alir.
    name: 'scalex_sahipsiz_durum',
    sql: `
      CREATE TABLE scalex_sahipsiz_durum (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        env               NVARCHAR(50) NOT NULL,
        tenant            NVARCHAR(100) NOT NULL,
        cluster_name      NVARCHAR(200) NOT NULL,
        namespace         NVARCHAR(200) NOT NULL,
        app_name          NVARCHAR(253) NOT NULL,
        workload_kind     NVARCHAR(50) NULL,
        previous_replicas INT NULL,
        phase             NVARCHAR(30) NULL,
        created_by        NVARCHAR(255) NULL,
        cm_created_at     NVARCHAR(40) NULL,
        legacy            BIT NOT NULL DEFAULT 0,
        first_seen_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        last_seen_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(env, tenant, cluster_name, namespace, app_name)
      )`
  },
  {
    // ConfigMap'in AYNASI — GERCEGIN KAYNAGI DEGIL. Gercek kaynak namespace icindeki
    // `scalex-state-<app>` ConfigMap'idir; bu tablo "kim, ne zaman, hangi isle"
    // sorusunu cevaplar ve cluster gercegiyle ayrisirsa `drift_status` ile ISARETLENIR.
    // Ekran sapmayi GIZLEMEZ, gosterir.
    name: 'scalex_state_mirror',
    sql: `
      CREATE TABLE scalex_state_mirror (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        env               NVARCHAR(50) NOT NULL,
        tenant            NVARCHAR(100) NOT NULL,
        cluster_name      NVARCHAR(200) NOT NULL,
        namespace         NVARCHAR(200) NOT NULL,
        app_name          NVARCHAR(253) NOT NULL,
        workload_kind     NVARCHAR(50) NULL,
        previous_replicas INT NULL,
        phase             NVARCHAR(30) NULL,
        stopped_by        NVARCHAR(255) NULL,
        stopped_at        DATETIME2 NULL,
        operation_id      INT NULL,
        last_seen_at      DATETIME2 NULL,
        drift_status      NVARCHAR(30) NOT NULL DEFAULT 'in_sync',
        -- GERI ALMA DENEMESININ SONUCU. Bunlar olmadan "hic denenmemis" ile
        -- "denendi ve OLMADI" ekranda AYNI gorunuyordu: basarili geri alma satiri
        -- SILIYOR, basarisiz olan ise satiri oldugu gibi birakiyordu. Kullanici
        -- dort cluster'i durdurup geri aldiginda, ikisi olmadiysa o ikisinin
        -- NEDEN kaldigini hicbir yerden ogrenemiyordu.
        -- Kaydi olusturan islemin sahip gruplari (yukaridakinin aynasi).
        stopped_by_groups NVARCHAR(MAX) NULL,
        restore_attempts  INT NOT NULL DEFAULT 0,
        last_restore_at   DATETIME2 NULL,
        last_restore_error NVARCHAR(1000) NULL,
        -- SON TARAMANIN CANLI GOZLEMI (server/scalex/kesin-durum.cjs): deploy spec / ready, namespace'te yok mu.
        -- NULL = yoklanmadi. resolved_at: ConfigMap yok + pod ayakta goruldugu an; ekranda bir sure durur.
        live_spec         INT NULL,
        live_ready        INT NULL,
        live_absent       BIT NULL,
        resolved_at       DATETIME2 NULL,
        -- TARAMA KARARI (scalex/tarama-karari.cjs, paket 25): senaryo kodu + ayrinti (JSON).
        durum_kodu        NVARCHAR(40) NULL,
        durum_detay       NVARCHAR(2000) NULL,
        created_at        DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at        DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(env, tenant, cluster_name, namespace, app_name)
      )`
  },
  {
    name: 'logx_v2_restriction_grants',
    sql: `
      CREATE TABLE logx_v2_restriction_grants (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        restriction_id INT NOT NULL,
        username       NVARCHAR(255) NOT NULL,
        created_by     NVARCHAR(255) NOT NULL,
        created_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(restriction_id, username),
        FOREIGN KEY (restriction_id) REFERENCES logx_v2_restrictions(id) ON DELETE CASCADE
      )`
  },
  // ── Genel yapilandirma tablolari (eskiden server/data/*.json dosyalariydi) ──────
  {
    // Eskiden server/data/page-visibility.json — hangi sayfanin hangi rollere
    // gorunecegi (bkz. server/auth/index.cjs readVisibility/writeVisibility).
    name: 'page_visibility',
    sql: `
      CREATE TABLE page_visibility (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        page_name  NVARCHAR(100) NOT NULL,
        roles      NVARCHAR(200) NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(page_name)
      )`
  },
  {
    // Eskiden server/data/user-roles.json — LDAP grup uyeliginin uzerine yazan
    // per-kullanici manuel rol atamasi (bkz. server/auth/index.cjs).
    name: 'user_role_overrides',
    sql: `
      CREATE TABLE user_role_overrides (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        username   NVARCHAR(255) NOT NULL,
        role       NVARCHAR(50) NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(username)
      )`
  },
  {
    // Eskiden server/data/inventory-table-aliases.json (bkz. server/inventory/index.cjs).
    name: 'inventory_table_aliases',
    sql: `
      CREATE TABLE inventory_table_aliases (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        table_name NVARCHAR(255) NOT NULL,
        alias      NVARCHAR(255) NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(table_name)
      )`
  },
  {
    // ESKI sema — server/data/inventory-visible-tables.json'dan gocmustu, 2 satirlik (role→CSV)
    // bir model. actions.md #12 (Bolum K) bunu "her tablo icin bir kayit" modeline zorluyor —
    // ARTIK KAYNAK DEGIL, yalniz bir kerelik goc kaynagi olarak DB'de tutulur (bkz.
    // server/inventory/index.cjs migrateLegacyVisibleTablesIfNeeded). Silinmez (geri-donus emniyeti).
    name: 'inventory_visible_tables',
    sql: `
      CREATE TABLE inventory_visible_tables (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        role_name  NVARCHAR(50) NOT NULL,
        tables     NVARCHAR(MAX) NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(role_name)
      )`
  },
  {
    // actions.md #12 (Bolum K) — YENI sema: HER fiziksel tablo icin BIR satir (eskiden yalniz
    // 2 satirlik CSV-blob modeliydi). table_name='*' ozel bir SENTINEL satirdir (gercek bir
    // tablo degildir, INFORMATION_SCHEMA uzlastirmasi tarafindan asla dokunulmaz/pasife
    // alinmaz) — bir rolun bu sentinel'e can_view=1 kaydi olmasi "o rol TUM tablolari gorur"
    // ("*") anlamina gelir; boylece eski PUT /visible-tables {tables:"*"} davranisi YENI semada
    // da BIREBIR temsil edilebilir (bkz. inventory/index.cjs readVisibleTables/adapter).
    name: 'inventory_table_visibility',
    sql: `
      CREATE TABLE inventory_table_visibility (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        schema_name  NVARCHAR(128) NOT NULL DEFAULT 'dbo',
        table_name   NVARCHAR(255) NOT NULL,
        display_name NVARCHAR(255) NULL,
        is_active    BIT NOT NULL DEFAULT 1,
        sort_order   INT NOT NULL DEFAULT 0,
        description  NVARCHAR(500) NULL,
        created_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(table_name)
      )`
  },
  {
    // Rol bazli gorunurluk — coklu-satirli (eski CSV yerine). can_view=0 satirlari da
    // tutulur (acikca "gormez" — CSV modelinde "listede yok" ile ayni anlamdaydi, burada
    // acik kayit daha izlenebilir; okuma tarafi yalniz can_view=1 satirlarini kullanir).
    name: 'inventory_table_role_visibility',
    sql: `
      CREATE TABLE inventory_table_role_visibility (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        table_visibility_id INT NOT NULL,
        role_name           NVARCHAR(50) NOT NULL,
        can_view            BIT NOT NULL DEFAULT 1,
        updated_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(table_visibility_id, role_name),
        FOREIGN KEY (table_visibility_id) REFERENCES inventory_table_visibility(id) ON DELETE CASCADE
      )`
  },
  {
    // Kullanici-bazli override — rol kuralinin USTUNE yazar (allow rol kuralini gecersiz
    // kilip gorunur yapar, deny rol kuralini gecersiz kilip gizler). actions.md #12'nin
    // ornek dummy tablosuyla birebir eslesir.
    name: 'inventory_table_user_override',
    sql: `
      CREATE TABLE inventory_table_user_override (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        table_visibility_id INT NOT NULL,
        username             NVARCHAR(255) NOT NULL,
        override_type        NVARCHAR(10) NOT NULL,
        created_at            DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        created_by            NVARCHAR(255) NULL,
        UNIQUE(table_visibility_id, username),
        FOREIGN KEY (table_visibility_id) REFERENCES inventory_table_visibility(id) ON DELETE CASCADE
      )`
  },
  {
    // Kolon-seviyesi gorunurluk — TAMAMEN yeni (eskiden hic yoktu). role_name='ALL' (sentinel,
    // NULL degil — MSSQL UNIQUE kisitlamasinda birden fazla NULL farkli sayilir, bu yuzden
    // "herkes icin" durumunu acik bir deger ile temsil ederiz) tum rollere uygulanir.
    name: 'inventory_column_visibility',
    sql: `
      CREATE TABLE inventory_column_visibility (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        table_visibility_id INT NOT NULL,
        column_name         NVARCHAR(255) NOT NULL,
        is_visible          BIT NOT NULL DEFAULT 1,
        role_name           NVARCHAR(50) NOT NULL DEFAULT 'ALL',
        updated_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(table_visibility_id, column_name, role_name),
        FOREIGN KEY (table_visibility_id) REFERENCES inventory_table_visibility(id) ON DELETE CASCADE
      )`
  },
  {
    // Dinamik gorunurluk/modulerlik motorunun element katalogu (tek gercek kaynagi).
    // Her kontrol edilebilir oge (sayfa/tab/buton/admin-tab/nav-grup/feature/mcp/awx) burada
    // bir satir. `enabled`=global kill-switch (herkese kapatir, admin dahil); `default_visible`=
    // hic kural yoksa varsayilan gorunurluk. Agac `parent_key` ile kurulur. Bkz.
    // server/auth/visibility.cjs (resolveVisibility/requireVisible).
    name: 'portal_elements',
    sql: `
      CREATE TABLE portal_elements (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        element_key     NVARCHAR(200) NOT NULL,
        element_type    NVARCHAR(40)  NOT NULL,
        parent_key      NVARCHAR(200) NULL,
        label           NVARCHAR(200) NULL,
        route           NVARCHAR(200) NULL,
        sort_order      INT NOT NULL DEFAULT 0,
        enabled         BIT NOT NULL DEFAULT 1,
        default_visible BIT NOT NULL DEFAULT 1,
        metadata        NVARCHAR(MAX) NULL,
        updated_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(element_key)
      )`
  },
  {
    // express-session icin MSSQL-tabanli session store (opt-in: SESSION_STORE=mssql). Restart'ta
    // oturumlar korunur, MemoryStore bellek-sismesi P0 kalkar. Harici servis YOK (mevcut portal DB).
    // Bkz. server/auth/mssql-session-store.cjs.
    name: 'portal_sessions',
    sql: `
      CREATE TABLE portal_sessions (
        sid      NVARCHAR(128) NOT NULL PRIMARY KEY,
        sess     NVARCHAR(MAX) NOT NULL,
        expires  DATETIME2 NOT NULL,
        username NVARCHAR(256) NULL,
        created_at DATETIME2 NULL,
        last_seen_at DATETIME2 NULL
      )`
  },
  {
    // JSON-dosya config depolarinin DB yansimasi (links/selfservice/duty-roster/ocp-clusters).
    // Her store'un TUM icerigi tek bir JSON blob satiri olarak tutulur; eski mirror yazicisi
    // kaldirildi, mevcut store'lar artik dogrudan bu tabloyu kullanir.
    name: 'portal_config_blobs',
    sql: `
      CREATE TABLE portal_config_blobs (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        name       NVARCHAR(100) NOT NULL,
        data       NVARCHAR(MAX) NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(name)
      )`
  },
  {
    // Denetim > Nginx Audit istisnalari (2026-09-15, kullanici talebi): istisnali sunucuda
    // metrikler (ayar sapmasi/atlayan/tanimsiz/dosya farki) gosterilmez, toplamlara girmez;
    // en sagda rozet + not. Not zorunlu - "neden istisna" kaybolmasin.
    name: 'nginx_audit_exceptions',
    sql: `
      CREATE TABLE nginx_audit_exceptions (
        host        NVARCHAR(64)  NOT NULL PRIMARY KEY,
        note        NVARCHAR(500) NOT NULL,
        created_by  NVARCHAR(128) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_by  NVARCHAR(128) NULL,
        updated_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Nginx Hub > Envanter: sunucuya elle etiket (2026-11-12). conf.d adlarindan gelen otomatik
    // service listesinin yerine gecer (kip=degistir) ya da ustune eklenir (kip=ekle). Bkz.
    // server/audit/nginx-host-labels.cjs.
    name: 'nginx_host_labels',
    sql: `
      CREATE TABLE nginx_host_labels (
        host        NVARCHAR(64)   NOT NULL PRIMARY KEY,
        kip         NVARCHAR(16)   NOT NULL DEFAULT 'degistir',
        etiketler   NVARCHAR(1400) NOT NULL,
        note        NVARCHAR(500)  NULL,
        created_by  NVARCHAR(128)  NULL,
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_by  NVARCHAR(128)  NULL,
        updated_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // CIS NGINX Benchmark (2026-09-22): madde istisnalari — host NULL = tum filo. Skordan DUSER.
    name: 'nginx_cis_exceptions',
    sql: `
      CREATE TABLE nginx_cis_exceptions (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        item_id     NVARCHAR(16)  NOT NULL,
        host        NVARCHAR(64)  NULL,
        note        NVARCHAR(500) NOT NULL,
        created_by  NVARCHAR(128) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // CIS maddesinin KURUM referans degeri (CIS'in onerdigi yerine bizimki; ornek 5.2.2 -> 10m)
    name: 'nginx_cis_overrides',
    sql: `
      CREATE TABLE nginx_cis_overrides (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        item_id     NVARCHAR(16)  NOT NULL,
        expected    NVARCHAR(256) NOT NULL,
        note        NVARCHAR(500) NULL,
        created_by  NVARCHAR(128) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_nginx_cis_override UNIQUE (item_id, expected)
      )`
  },
  {
    // Nginx Audit KABUL EDILEN DEGERLER (2026-09-22, kullanici): "client_max_body_size icin 1m de
    // 10m de kabul; tek referans disinda birden fazla deger ayni anda referans olabilsin."
    // Direktif + deger; Portal ayar sapmasi hesabinda referansla eslesmeyen ama bu listede olan
    // degeri "kabul" sayar (bulgu degil). Nginx Hub > Audit'te Admin duzenler.
    name: 'nginx_audit_allowed_values',
    sql: `
      CREATE TABLE nginx_audit_allowed_values (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        directive   NVARCHAR(128) NOT NULL,
        value       NVARCHAR(256) NOT NULL,
        note        NVARCHAR(500) NULL,
        created_by  NVARCHAR(128) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_nginx_audit_allowed UNIQUE (directive, value)
      )`
  },
  {
    // SELF SERVIS AYAR GECMISI (2026-09-16 olayi: bir servisin Survey Tasarimcisi ayarlari
    // "kayboldu"). ansible_ss_customizations tek satir/tek surum tutuyordu; bir kere ezilince
    // geri donus yoktu. Artik her kayittan once ONCEKI veri buraya yazilir; Admin ekrani
    // gecmisi listeler ve geri yukler. Silinmez (kucuk JSON'lar).
    name: 'ansible_ss_customizations_history',
    sql: `
      CREATE TABLE ansible_ss_customizations_history (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        awx_server_id INT NOT NULL,
        template_id   INT NOT NULL,
        data          NVARCHAR(MAX) NOT NULL,
        saved_by      NVARCHAR(128) NULL,
        reason        NVARCHAR(64)  NULL,
        saved_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // SELF SERVIS TASIMA (2026-11-10, awx2 -> awx3): servis karti (ansible_ss_items) bir
    // AWX sunucusundan digerine tasinirken hazirlik / tasima / geri alma kaydi. Kart yerinde
    // UPDATE edilir (id, baslik, erisim degismez); kaynak ayar satiri kopyalanir, SILINMEZ.
    // Kart basina tek ACIK kayit (HAZIRLIK | TASINDI) filtreli tekil indeksle garanti edilir
    // (UX_ss_migrations_acik, asagida). Sir tutmaz: parola varsayilani yalniz $encrypted$ olarak gelir.
    name: 'ansible_ss_migrations',
    sql: `
      CREATE TABLE ansible_ss_migrations (
        id                       INT IDENTITY(1,1) PRIMARY KEY,
        item_id                  NVARCHAR(64)  NOT NULL,
        from_server              INT           NOT NULL,
        from_template            INT           NOT NULL,
        from_template_name       NVARCHAR(512) NULL,
        to_server                INT           NOT NULL,
        to_template              INT           NOT NULL,
        to_template_name         NVARCHAR(512) NULL,
        status                   NVARCHAR(16)  NOT NULL,
        eslesme                  NVARCHAR(8)   NOT NULL,
        onceki_json              NVARCHAR(MAX) NULL,
        uygulanan_json           NVARCHAR(MAX) NULL,
        hedef_survey_onceki_json NVARCHAR(MAX) NULL,
        survey_yazildi           BIT           NOT NULL DEFAULT 0,
        hedef_survey_hash        NVARCHAR(64)  NULL,
        deneme_job_id            INT           NULL,
        deneme_at                DATETIME2     NULL,
        deneme_kaynak_hash       NVARCHAR(64)  NULL,
        deneme_hedef_survey_hash NVARCHAR(64)  NULL,
        denemesiz_gerekce        NVARCHAR(500) NULL,
        created_by               NVARCHAR(128) NOT NULL,
        created_at               DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
        tasiyan                  NVARCHAR(128) NULL,
        tasindi_at               DATETIME2     NULL,
        geri_alan                NVARCHAR(128) NULL,
        geri_alindi_at           DATETIME2     NULL,
        geri_alma_notu           NVARCHAR(MAX) NULL
      )`
  },
  {
    // Nginx SPA > Production Tasimalari takibi (2026-09-14, kullanici talebi): uygulama
    // basina gecis durumu/tarihi, not ve tanim / silme job damgalari. Ekran 2026-11-30
    // kaldirildi; in_use beyanini okuyup yazan SPA Raporu / Intranet SPA (server/spa-report)
    // 2026-12-04'te kalkti: Portal kodu tabloyu artik okumaz / yazmaz, tablo ve veri KALIR
    // (DROP / DELETE yok). nginx_migration_path_jobs (yol basina tanim job kaydi) 2026-11-30'da
    // seed'den cikti; DB'deki tablo DROP edilmez.
    name: 'nginx_migration_tracking',
    sql: `
      CREATE TABLE nginx_migration_tracking (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        group_id          NVARCHAR(32)  NOT NULL,
        namespace         NVARCHAR(200) NOT NULL,
        application       NVARCHAR(200) NOT NULL,
        state             NVARCHAR(16)  NOT NULL DEFAULT 'none',
        planned_date      DATE NULL,
        migrated_date     DATE NULL,
        note              NVARCHAR(500) NULL,
        config_job_id     INT NULL,
        config_created_at DATETIME2 NULL,
        config_created_by NVARCHAR(128) NULL,
        delete_job_id     INT NULL,
        delete_requested_at DATETIME2 NULL,
        delete_requested_by NVARCHAR(128) NULL,
        updated_by        NVARCHAR(128) NULL,
        updated_at        DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(group_id, namespace, application)
      )`
  },
  {
    // Server Hub > Reboot Kontrolu (2026-10-08): reboot oncesi anlik goruntu (once_json) ve reboot
    // sonrasi karsilastirma + duzeltme sonucu (sonra_json). "Once" goruntusu BURADA saklanir: ilk
    // tasarim onu sunucuda /tmp'ye ve AWX'in gecici is dizinine yaziyordu (ikisi de kaybolur).
    name: 'reboot_checks',
    sql: `
      CREATE TABLE reboot_checks (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        hosts_json       NVARCHAR(MAX) NOT NULL,
        notes            NVARCHAR(512) NULL,
        status           NVARCHAR(24)  NOT NULL,
        created_by       NVARCHAR(128) NOT NULL,
        created_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        once_job_id      INT NULL,
        once_server_id   INT NULL,
        once_at          DATETIME2 NULL,
        once_json        NVARCHAR(MAX) NULL,
        sonra_job_id     INT NULL,
        sonra_server_id  INT NULL,
        sonra_at         DATETIME2 NULL,
        sonra_hedef_json NVARCHAR(MAX) NULL,
        sonra_json       NVARCHAR(MAX) NULL,
        ozet_json        NVARCHAR(MAX) NULL,
        updated_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Server Hub Admin ayarlari (2026-10-20): bulgu seviyesi degisiklikleri ('seviye:<KOD>') ve tek
    // seferde girilebilecek sunucu sayisi ('limit:<ad>'). Yalniz VARSAYILANDAN farkli olan satir
    // tutulur (bkz. server/server-hub/ayarlar.cjs).
    name: 'server_hub_ayarlar',
    sql: `
      CREATE TABLE server_hub_ayarlar (
        anahtar     NVARCHAR(96)  NOT NULL PRIMARY KEY,
        deger       NVARCHAR(256) NOT NULL,
        aciklama    NVARCHAR(500) NULL,
        updated_by  NVARCHAR(128) NOT NULL,
        updated_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Server Hub ayar gecmisi: kim, ne zaman, eski -> yeni (varsayilana donus dahil).
    name: 'server_hub_ayar_gecmisi',
    sql: `
      CREATE TABLE server_hub_ayar_gecmisi (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        anahtar     NVARCHAR(96)  NOT NULL,
        eski        NVARCHAR(256) NULL,
        yeni        NVARCHAR(256) NULL,
        aciklama    NVARCHAR(500) NULL,
        degistiren  NVARCHAR(128) NOT NULL,
        zaman       DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Server Hub retirement etiketlerinin MANUEL KONTROLU (2026-11-06; retire-kontrol.cjs). Anahtar
    // etiketin konusu (tur|ad|ortam|nesil-ya-da-kok); imza o anki kanitin izi: kanit degisirse kayit
    // "veri degisti" olur. sonuc DOGRULANDI | YANLIS_ALARM. Geri alma satiri siler (gecmiste kalir).
    name: 'server_hub_retire_kontrol',
    sql: `
      CREATE TABLE server_hub_retire_kontrol (
        anahtar       NVARCHAR(400) NOT NULL PRIMARY KEY,
        sonuc         NVARCHAR(16)  NOT NULL,
        aciklama      NVARCHAR(1000) NOT NULL,
        imza          CHAR(32)      NOT NULL,
        seviye        NVARCHAR(8)   NULL,
        isaretleyen   NVARCHAR(128) NOT NULL,
        isaretlendi   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    name: 'server_hub_retire_kontrol_gecmisi',
    sql: `
      CREATE TABLE server_hub_retire_kontrol_gecmisi (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        anahtar       NVARCHAR(400) NOT NULL,
        sonuc         NVARCHAR(16)  NOT NULL,
        aciklama      NVARCHAR(1000) NULL,
        imza          CHAR(32)      NULL,
        seviye        NVARCHAR(8)   NULL,
        isaretleyen   NVARCHAR(128) NOT NULL,
        zaman         DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Server Hub Bulgular "elle dogrulandi, burada bulgu yok" (2026-12-09; bulgu-kontrol.cjs). Anahtar bulgunun
    // kimligi (sunucu|alan|kod|hedef, assess.cjs bulguAnahtarla); imza o anki kanitin izi: kanit degisirse isaret
    // uygulanmaz (bulgu yeniden sayilir). sonuc BULGU_YOK. Geri alma satiri siler (gecmiste kalir).
    name: 'server_hub_bulgu_kontrol',
    sql: `
      CREATE TABLE server_hub_bulgu_kontrol (
        anahtar       NVARCHAR(400) NOT NULL PRIMARY KEY,
        sonuc         NVARCHAR(16)  NOT NULL,
        aciklama      NVARCHAR(1000) NOT NULL,
        imza          CHAR(32)      NOT NULL,
        isaretleyen   NVARCHAR(128) NOT NULL,
        isaretlendi   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    name: 'server_hub_bulgu_kontrol_gecmisi',
    sql: `
      CREATE TABLE server_hub_bulgu_kontrol_gecmisi (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        anahtar       NVARCHAR(400) NOT NULL,
        sonuc         NVARCHAR(16)  NOT NULL,
        aciklama      NVARCHAR(1000) NULL,
        imza          CHAR(32)      NULL,
        isaretleyen   NVARCHAR(128) NOT NULL,
        zaman         DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Server Hub tablolarinin ORTAK kayitli gorunumleri (2026-11-07, server-hub/gorunumler.cjs): Admin
    // kaydeder, Server Hub'i acan herkes gorur. ekran + ad tekil; gorunum JSON (suzgec + siralama +
    // kolonlar), veri DEGIL.
    name: 'server_hub_gorunumler',
    sql: `
      CREATE TABLE server_hub_gorunumler (
        id        INT IDENTITY(1,1) PRIMARY KEY,
        ekran     NVARCHAR(64)  NOT NULL,
        ad        NVARCHAR(60)  NOT NULL,
        gorunum   NVARCHAR(MAX) NOT NULL,
        kaydeden  NVARCHAR(128) NOT NULL,
        zaman     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_server_hub_gorunumler UNIQUE (ekran, ad)
      )`
  },
  {
    // Server Hub kalici Admin notlari (2026-11-07, server-hub/notlar.cjs). konu = kanonik varlik anahtari
    // (app: / sunucu: / jvm: / vhost: / ip: ...). Tarama notu SILMEZ; imza yazildigi anki kanit izi ("veri
    // degisti" rozeti). durum AKTIF | ARSIV; surum iyimser kilit.
    name: 'server_hub_notlar',
    sql: `
      CREATE TABLE server_hub_notlar (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        konu         NVARCHAR(400)  NOT NULL,
        supheli_kod  NVARCHAR(40)   NULL,
        sinif        NVARCHAR(40)   NOT NULL,
        etiketler    NVARCHAR(1000) NULL,
        metin        NVARCHAR(2000) NOT NULL,
        yayilim      NVARCHAR(8)    NOT NULL DEFAULT 'YALNIZ',
        durum        NVARCHAR(8)    NOT NULL DEFAULT 'AKTIF',
        imza         CHAR(32)       NULL,
        surum        INT            NOT NULL DEFAULT 1,
        olusturan    NVARCHAR(128)  NOT NULL,
        olusturuldu  DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
        guncelleyen  NVARCHAR(128)  NULL,
        guncellendi  DATETIME2      NULL
      )`
  },
  {
    name: 'server_hub_not_gecmisi',
    sql: `
      CREATE TABLE server_hub_not_gecmisi (
        id      INT IDENTITY(1,1) PRIMARY KEY,
        not_id  INT            NOT NULL,
        islem   NVARCHAR(16)   NOT NULL,
        onceki  NVARCHAR(MAX)  NULL,
        kim     NVARCHAR(128)  NOT NULL,
        zaman   DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Not siniflari: varsayilanlar kodda (notlar.cjs SINIF_VARSAYILAN); ayni adla satir onu ezer.
    name: 'server_hub_siniflar',
    sql: `
      CREATE TABLE server_hub_siniflar (
        ad        NVARCHAR(40)   NOT NULL PRIMARY KEY,
        baslik    NVARCHAR(80)   NOT NULL,
        renk      NVARCHAR(16)   NOT NULL,
        etki      NVARCHAR(16)   NOT NULL,
        aciklama  NVARCHAR(300)  NULL,
        sira      INT            NOT NULL DEFAULT 100,
        kim       NVARCHAR(128)  NOT NULL,
        zaman     DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Server Hub > Uygulama Envanteri (2026-11-04): /vhosting + /vhosting8 EAR/WAR taramasi. KOSU = bir
    // tarama (filo ya da secili); hedefler PARTI'lere bolunup sirayla AWX'e gider. Ayni anda tek
    // CALISIYOR kosu (server/server-hub/ear-envanter-poller.cjs). zamanlayici_anahtari haftalik kosunun
    // ikinci kez acilmasini engeller. Sayimlar: tam / kismi (veri var, eksik) / kok_yok / basarisiz (veri yok).
    name: 'ear_envanter_kosulari',
    sql: `
      CREATE TABLE ear_envanter_kosulari (
        id                    INT IDENTITY(1,1) PRIMARY KEY,
        kip                   NVARCHAR(8)    NOT NULL,
        kaynak                NVARCHAR(16)   NOT NULL,
        kapsam                NVARCHAR(16)   NOT NULL,
        durum                 NVARCHAR(16)   NOT NULL,
        beklenen              INT NOT NULL DEFAULT 0,
        tam                   INT NOT NULL DEFAULT 0,
        kismi                 INT NOT NULL DEFAULT 0,
        kok_yok               INT NOT NULL DEFAULT 0,
        basarisiz             INT NOT NULL DEFAULT 0,
        parti_sayisi          INT NOT NULL DEFAULT 0,
        parametreler          NVARCHAR(MAX)  NULL,
        baslatan              NVARCHAR(128)  NOT NULL,
        hata                  NVARCHAR(1000) NULL,
        zamanlayici_anahtari  NVARCHAR(32)   NULL,
        created_at            DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        finished_at           DATETIME2 NULL
      )`
  },
  {
    // Kosunun partileri: hostlar JSON dizi [{host, ortam}]. BEKLIYOR -> CALISIYOR -> ALINIYOR -> BITTI.
    name: 'ear_envanter_partileri',
    sql: `
      CREATE TABLE ear_envanter_partileri (
        id                 INT IDENTITY(1,1) PRIMARY KEY,
        kosu_id            INT NOT NULL,
        parti_no           INT NOT NULL,
        hostlar            NVARCHAR(MAX) NOT NULL,
        host_sayisi        INT NOT NULL,
        durum              NVARCHAR(16) NOT NULL,
        awx_server_id      INT NULL,
        awx_job_id         INT NULL,
        awx_durum          NVARCHAR(16) NULL,
        baslatma_denemesi  INT NOT NULL DEFAULT 0,
        alim_denemesi      INT NOT NULL DEFAULT 0,
        alim_at            DATETIME2 NULL,
        hata               NVARCHAR(1000) NULL,
        started_at         DATETIME2 NULL,
        finished_at        DATETIME2 NULL,
        CONSTRAINT UQ_eep_kosu_parti UNIQUE (kosu_id, parti_no)
      )`
  },
  {
    // Server Hub TOPLU IS (2026-11-14, server/server-hub/toplu-autostart.cjs + toplu-restart.cjs). tur: AUTOSTART | RESTART.
    // durum: PLANLANIYOR | PLAN_HAZIR | CALISIYOR | IPTAL_ISTENDI | BITTI | BITTI_HATALI | IPTAL | YARIM_KALDI |
    // PLAN_HATA | PLAN_ESKIDI. Tur basina TEK aktif is: UX_shti_aktif (filtreli tekil). kira_id: yurutucu surecin
    // kimligi; kirasi dusmus aktif is DEVAM ETTIRILMEZ (YARIM_KALDI).
    name: 'server_hub_toplu_isler',
    sql: `
      CREATE TABLE server_hub_toplu_isler (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        tur            NVARCHAR(16)   NOT NULL,
        durum          NVARCHAR(20)   NOT NULL,
        olusturan      NVARCHAR(128)  NOT NULL,
        onaylayan      NVARCHAR(128)  NULL,
        iptal_eden     NVARCHAR(128)  NULL,
        ust_sinir      INT NOT NULL DEFAULT 0,
        aday           INT NOT NULL DEFAULT 0,
        plan_gecti     INT NOT NULL DEFAULT 0,
        dusen          INT NOT NULL DEFAULT 0,
        ok_sayisi      INT NOT NULL DEFAULT 0,
        skip_sayisi    INT NOT NULL DEFAULT 0,
        fail_sayisi    INT NOT NULL DEFAULT 0,
        kira_id        NVARCHAR(64)   NULL,
        kira_bitis     DATETIME2 NULL,
        hata           NVARCHAR(1000) NULL,
        created_at     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        plan_bitis_at  DATETIME2 NULL,
        onay_at        DATETIME2 NULL,
        bitis_at       DATETIME2 NULL
      )`
  },
  {
    // Toplu isin ogeleri (JVM basina satir). durum: SECIM (istekle yazilan secim; yurutucu taze degerlendirmeyle
    // ADAY ya da DUSTU yapar, 2026-11-14) | ADAY | PLANLANIYOR | PLAN_GECTI | DUSTU | BEKLIYOR |
    // BASLATILIYOR | CALISIYOR | OK | SKIP | FAIL | IPTAL | YARIM_KALDI. Ayni hostun ogeleri TEK AWX isinde
    // (plan_job_id / awx_job_id ortak). awx_job_id launch'tan SONRA yazilir: numarasi olmayan BASLATILIYOR oge
    // yeniden baslatmada YARIM_KALDI olur (AWX'e gitmis olabilir). RESTART: plan_job_id = onizleme taramasi,
    // awx_job_id = OpsX restart isi; ek JSON = grup, uygulama, MASKELI fark, tarama oncesi loaded_at / surec
    // baslangici, dogrulama taramasi; ek durumlar TARANIYOR | KAPANDI | KAPANMADI | ATLANDI.
    name: 'server_hub_toplu_ogeler',
    sql: `
      CREATE TABLE server_hub_toplu_ogeler (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        is_id               INT NOT NULL,
        sira                INT NOT NULL,
        host                NVARCHAR(128)  NOT NULL,
        env                 NVARCHAR(32)   NULL,
        gen                 INT NOT NULL,
        jvm                 NVARCHAR(128)  NOT NULL,
        eylem               NVARCHAR(40)   NOT NULL,
        hedef               NVARCHAR(16)   NULL,
        tarama_degeri       NVARCHAR(16)   NULL,
        calisiyor           BIT NULL,
        tarama_scan_date    NVARCHAR(32)   NULL,
        durum               NVARCHAR(20)   NOT NULL,
        neden               NVARCHAR(1000) NULL,
        plan_awx_server_id  INT NULL,
        plan_job_id         INT NULL,
        awx_server_id       INT NULL,
        awx_job_id          INT NULL,
        sonuc_satiri        NVARCHAR(1000) NULL,
        dogrulandi          BIT NOT NULL DEFAULT 0,
        ek                  NVARCHAR(MAX)  NULL,
        baslama_at          DATETIME2 NULL,
        bitis_at            DATETIME2 NULL,
        CONSTRAINT UQ_shto_is_jvm UNIQUE (is_id, host, gen, jvm)
      )`
  },
  {
    // Server Hub > EAR Temizligi (2026-11-16, server/server-hub/ear-temizlik.cjs). EAR_WAR_YOK bulgusu olan EAR icin
    // on kontrol (salt okunur, ls -ltr + parmak izi) -> teyit -> yedekle ve sil. durum: PLANLANIYOR -> PLAN_HAZIR |
    // PLAN_HATA ; PLAN_HAZIR -> SILINIYOR | IPTAL | PLAN_ESKIDI (plan_bitis_at + 30 dk) ; SILINIYOR -> SILINDI |
    // HATA | BELIRSIZ. EAR basina TEK aktif kayit: UX_shet_aktif (filtreli tekil). plan_json: { fp, ls[], info[] }.
    name: 'server_hub_ear_temizlik',
    sql: `
      CREATE TABLE server_hub_ear_temizlik (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        host                NVARCHAR(64)   NOT NULL,
        kok                 NVARCHAR(32)   NOT NULL,
        ad                  NVARCHAR(255)  NOT NULL,
        jboss               TINYINT NOT NULL,
        ortam               NVARCHAR(32)   NULL,
        prod                BIT NOT NULL DEFAULT 1,
        durum               NVARCHAR(24)   NOT NULL,
        plan_awx_server_id  INT NULL,
        plan_job_id         INT NULL,
        plan_bitis_at       DATETIME2 NULL,
        plan_json           NVARCHAR(MAX)  NULL,
        sil_awx_server_id   INT NULL,
        sil_job_id          INT NULL,
        sonuc               NVARCHAR(1000) NULL,
        yedek               NVARCHAR(400)  NULL,
        envanter_kosu_id    INT NULL,
        envanter_notu       NVARCHAR(400)  NULL,
        olusturan           NVARCHAR(128)  NOT NULL,
        onaylayan           NVARCHAR(128)  NULL,
        created_at          DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_at          DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Kosu basina host sonucu. veri_var: tarayici paketi okundu (KOK_YOK da bir cevaptir). Agac
    // satirlari DB'ye yazilmaz: /sw'deki ham dosyadan okunur (saklama suresi boyunca).
    name: 'ear_envanter_hostlari',
    sql: `
      CREATE TABLE ear_envanter_hostlari (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        kosu_id          INT NOT NULL,
        parti_no         INT NOT NULL,
        host             NVARCHAR(64)   NOT NULL,
        ortam            NVARCHAR(128)  NULL,
        durum            NVARCHAR(24)   NOT NULL,
        playbook_durum   NVARCHAR(24)   NULL,
        veri_var         BIT NOT NULL DEFAULT 0,
        uygulama_sayisi  INT NOT NULL DEFAULT 0,
        war_sayisi       INT NOT NULL DEFAULT 0,
        giris            INT NULL,
        sure_sn          FLOAT NULL,
        python           NVARCHAR(32)   NULL,
        kullanici        NVARCHAR(64)   NULL,
        kokler           NVARCHAR(1000) NULL,
        uyarilar         NVARCHAR(MAX)  NULL,
        hata             NVARCHAR(1000) NULL,
        ham_bayt         INT NULL,
        taranma_utc      DATETIME2 NULL,
        bildirilen_host  NVARCHAR(128)  NULL,
        kok_girdileri    NVARCHAR(MAX)  NULL,
        xml_ozeti        NVARCHAR(MAX)  NULL,
        deployment_ozeti NVARCHAR(MAX)  NULL,
        web_ozeti        NVARCHAR(MAX)  NULL,
        baglanti_ozeti   NVARCHAR(MAX)  NULL,
        was_ozeti        NVARCHAR(MAX)  NULL,
        alindi_at        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_eeh_kosu_host UNIQUE (kosu_id, host)
      )`
  },
  {
    // Uygulama (EAR) satiri. Anahtar (kosu_id, host, uyg_no); jboss kokten ('7' /vhosting, '8' /vhosting8).
    // Teknoloji kolonlari WAR'lardan birlestirilir (ayni adda farkli surumler ', ' ile).
    name: 'ear_envanter_uygulamalari',
    sql: `
      CREATE TABLE ear_envanter_uygulamalari (
        id                    INT IDENTITY(1,1) PRIMARY KEY,
        kosu_id               INT NOT NULL,
        host                  NVARCHAR(64)  NOT NULL,
        uyg_no                INT NOT NULL,
        kip                   NVARCHAR(8)   NOT NULL,
        kok                   NVARCHAR(128) NOT NULL,
        jboss                 NVARCHAR(4)   NOT NULL,
        ad                    NVARCHAR(256) NOT NULL,
        bicim                 NVARCHAR(16)  NOT NULL,
        durum                 NVARCHAR(24)  NOT NULL,
        bag_hedefi            NVARCHAR(400) NULL,
        giris                 INT NULL,
        jsp                   INT NULL,
        tld                   INT NULL,
        jar                   INT NULL,
        class_sayisi          INT NULL,
        application_xml       BIT NULL,
        ear_kutuphane_seti    CHAR(32) NULL,
        ear_kutuphane_sayisi  INT NULL,
        war_sayisi            INT NULL,
        yapi_izi              VARCHAR(32) NULL,
        kutuphane_izi         VARCHAR(32) NULL,
        spring_boot           NVARCHAR(100) NULL,
        spring_framework      NVARCHAR(100) NULL,
        log4j                 NVARCHAR(100) NULL,
        servlet               NVARCHAR(16)  NULL,
        uyari_sayisi          INT NULL,
        uyarilar              NVARCHAR(MAX) NULL,
        xml_eslesme           NVARCHAR(MAX) NULL
      )`
  },
  {
    // WAR satiri (acik dizin, paketli .war ya da .ear arsivinin icinde). kutuphane_seti -> setler tablosu.
    name: 'ear_envanter_warlari',
    sql: `
      CREATE TABLE ear_envanter_warlari (
        id                          INT IDENTITY(1,1) PRIMARY KEY,
        kosu_id                     INT NOT NULL,
        host                        NVARCHAR(64)  NOT NULL,
        uyg_no                      INT NOT NULL,
        war_no                      INT NOT NULL,
        yol                         NVARCHAR(400) NULL,
        ad                          NVARCHAR(256) NULL,
        bicim                       NVARCHAR(16)  NULL,
        durum                       NVARCHAR(24)  NULL,
        jsp                         INT NULL,
        tld                         INT NULL,
        jar                         INT NULL,
        class_sayisi                INT NULL,
        tld_dizini                  BIT NULL,
        web_xml                     BIT NULL,
        web_varyantlari             NVARCHAR(400) NULL,
        jboss_web_xml               BIT NULL,
        jboss_deployment_structure  BIT NULL,
        kutuphane_seti              CHAR(32) NULL,
        kutuphane_sayisi            INT NULL,
        spring_boot                 NVARCHAR(64) NULL,
        spring_framework            NVARCHAR(64) NULL,
        spring_security             NVARCHAR(64) NULL,
        log4j                       NVARCHAR(64) NULL,
        logback                     NVARCHAR(64) NULL,
        jackson                     NVARCHAR(64) NULL,
        thymeleaf                   NVARCHAR(64) NULL,
        struts                      NVARCHAR(64) NULL,
        servlet                     NVARCHAR(16) NULL
      )`
  },
  {
    // Kutuphane listesi parmak iziyle BIR KEZ (eslenik sunucularda ayni liste yuzlerce kez tekrarlanir).
    name: 'ear_envanter_kutuphane_setleri',
    sql: `
      CREATE TABLE ear_envanter_kutuphane_setleri (
        iz          CHAR(32) NOT NULL PRIMARY KEY,
        sayi        INT NOT NULL,
        surum_izi   CHAR(32) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    name: 'ear_envanter_set_kutuphaneleri',
    sql: `
      CREATE TABLE ear_envanter_set_kutuphaneleri (
        iz     CHAR(32) NOT NULL,
        sira   INT NOT NULL,
        ad     NVARCHAR(200) NOT NULL,
        surum  NVARCHAR(100) NOT NULL,
        boyut  BIGINT NULL,
        CONSTRAINT PK_eesk PRIMARY KEY (iz, sira)
      )`
  },
  {
    // Uygulama Envanteri ayarlari (zamanlayici, parti, kimlik, kokler, saklama); yalniz varsayilandan
    // farkli olan satir tutulur (server/server-hub/ear-envanter-ayar.cjs).
    name: 'ear_envanter_ayarlar',
    sql: `
      CREATE TABLE ear_envanter_ayarlar (
        anahtar     NVARCHAR(64)  NOT NULL PRIMARY KEY,
        deger       NVARCHAR(400) NOT NULL,
        updated_by  NVARCHAR(128) NOT NULL,
        updated_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Uygulama Retirement (2026-09-21, kullanici talebi): ekibin elle surecinin (Smart silme kaydi ->
    // stop -> secilen tarihte silme -> IP/LB/DNS kayitlari) Portal'da takibi. Kayit = uygulama (tum
    // ortamlar/siteler); silme tarihi kaydi acan secer, bos ise stop + delete_after_days (45).
    name: 'retirement_records',
    sql: `
      CREATE TABLE retirement_records (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        app               NVARCHAR(128) NOT NULL,
        smart_no          NVARCHAR(64)  NOT NULL,
        oco_no            NVARCHAR(64)  NULL,
        owner_email       NVARCHAR(256) NULL,
        requested_by      NVARCHAR(128) NOT NULL,
        status            NVARCHAR(24)  NOT NULL DEFAULT 'open',
        delete_after_days INT NOT NULL DEFAULT 45,
        planned_delete_at DATE NULL,
        stop_at           DATETIME2 NULL,
        dns_reuse         BIT NOT NULL DEFAULT 0,
        lb_reuse          BIT NOT NULL DEFAULT 0,
        scc_notified_at   DATETIME2 NULL,
        notes             NVARCHAR(MAX) NULL,
        created_at        DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at        DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Retirement hedefleri: uygulamanin bulundugu her (sunucu, ortam) — envanterden kesif aninda
    // dondurulur (Ankara dahil), web sunuculari Denetim Web-App kuraliyla (JSON). stop adimi hedef
    // basina AWX isi; plan/sonuc metni burada.
    name: 'retirement_targets',
    sql: `
      CREATE TABLE retirement_targets (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        record_id     INT NOT NULL,
        host          NVARCHAR(64)  NOT NULL,
        site          NVARCHAR(16)  NULL,
        env           NVARCHAR(16)  NULL,
        app_name      NVARCHAR(128) NOT NULL,
        jboss_gen     INT NULL,
        app_path      NVARCHAR(512) NULL,
        web_json      NVARCHAR(MAX) NULL,
        status        NVARCHAR(16)  NOT NULL DEFAULT 'pending',
        plan_text     NVARCHAR(1000) NULL,
        result_text   NVARCHAR(1000) NULL,
        last_job_id   INT NULL,
        stopped_at    DATETIME2 NULL,
        diger_surumler NVARCHAR(100) NULL,
        updated_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    name: 'retirement_events',
    sql: `
      CREATE TABLE retirement_events (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        record_id  INT NOT NULL,
        at         DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        username   NVARCHAR(128) NULL,
        kind       NVARCHAR(32)  NOT NULL,
        text       NVARCHAR(1000) NULL
      )`
  },
  {
    // Nginx Hub gecmisi (2026-09-19, Git benzeri): (host, path) basina SON bilinen sha —
    // degisiklik tespiti icin. Icerik DB'de DEGIL: /sw/BMW_PORTAL/nginx_console/objects/<sha>.
    name: 'nginx_hub_file_state',
    sql: `
      CREATE TABLE nginx_hub_file_state (
        host      NVARCHAR(64)  NOT NULL,
        path      NVARCHAR(512) NOT NULL,
        sha256    NVARCHAR(64)  NULL,
        size      BIGINT NULL,
        mtime     NVARCHAR(32)  NULL,
        last_seen DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        PRIMARY KEY (host, path)
      )`
  },
  {
    // YALNIZ degisiklikte bir satir (first-seen | server | portal-publish | deleted);
    // taramada degismeyen dosya icin satir yazilmaz -> degisiklik sayisiyla buyur.
    // pending=1: Portal publish niyeti, dokum sha'yi gorunce 0'a iner (kaynak eslestirme).
    name: 'nginx_hub_file_history',
    sql: `
      CREATE TABLE nginx_hub_file_history (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        host        NVARCHAR(64)  NOT NULL,
        path        NVARCHAR(512) NOT NULL,
        old_sha256  NVARCHAR(64)  NULL,
        new_sha256  NVARCHAR(64)  NULL,
        size        BIGINT NULL,
        file_mtime  NVARCHAR(32)  NULL,
        file_owner  NVARCHAR(64)  NULL,
        source      NVARCHAR(24)  NOT NULL,
        requester   NVARCHAR(128) NULL,
        job_id      INT NULL,
        seen_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        dump_time   DATETIME2 NULL,
        pending     BIT NOT NULL DEFAULT 0
      )`
  },
  {
    // Element basina hedefleme kurallari. principal_type ∈ {role, user}; principal_id =
    // rol adi ("Admin"/"User") veya kullanici adi (lowercase). Cozunurluk (visibility.cjs):
    // enabled=false ⇒ herkese kapali → Admin ⇒ gorur → user kurali > role kurali → default_visible.
    name: 'portal_element_visibility',
    sql: `
      CREATE TABLE portal_element_visibility (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        element_key    NVARCHAR(200) NOT NULL,
        principal_type NVARCHAR(20)  NOT NULL,
        principal_id   NVARCHAR(255) NOT NULL,
        allow          BIT NOT NULL DEFAULT 1,
        updated_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(element_key, principal_type, principal_id)
      )`
  },
  // ── Normalize store tablolari (eskiden server/data/*.json + portal_config_blobs) ──
  {
    // Eskiden server/data/important-links.json + 'links' blob'u (bkz. server/links/index.cjs).
    name: 'portal_links',
    sql: `
      CREATE TABLE portal_links (
        id              NVARCHAR(64) NOT NULL PRIMARY KEY,
        label           NVARCHAR(255) NOT NULL,
        url             NVARCHAR(1000) NOT NULL,
        category        NVARCHAR(100) NOT NULL DEFAULT 'Genel',
        description     NVARCHAR(MAX),
        is_active       BIT NOT NULL DEFAULT 1,
        sort_order      INT NOT NULL DEFAULT 0,
        open_in_new_tab BIT NOT NULL DEFAULT 1,
        icon            NVARCHAR(100),
        visible_to      NVARCHAR(200) NOT NULL DEFAULT 'Admin,User',
        is_favorite     BIT NOT NULL DEFAULT 0,
        -- NE ISE YARAR / NASIL KULLANILIR. description kolonu kartta gorunen KISA
        -- metin; bu ikisi ayrinti panelinde. Portal bir "super app" gibi diger
        -- uygulamalara yonlendirirken, gidilen yerin ne oldugu ve nasil kullanildigi
        -- da yazsin (kullanici istegi).
        purpose         NVARCHAR(MAX),
        how_to_use      NVARCHAR(MAX),
        updated_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // BMW Hub (2026-11-08): ekibin acik isleri (otomasyon talepleri). Yalniz Admin.
    // Acan ve sahiplenen kisi AD kullanici adi + gorunen adla tutulur (ad degisse de kim
    // oldugu kaybolmaz). Kurallar: shared/bmwHub.cjs; API: server/bmw-hub/index.cjs.
    name: 'bmw_hub_isler',
    sql: `
      CREATE TABLE bmw_hub_isler (
        id              NVARCHAR(64)  NOT NULL PRIMARY KEY,
        baslik          NVARCHAR(300) NOT NULL,
        aciklama        NVARCHAR(MAX),
        durum           NVARCHAR(20)  NOT NULL DEFAULT 'acik',
        oncelik         NVARCHAR(20)  NOT NULL DEFAULT 'orta',
        kategori        NVARCHAR(100) NOT NULL DEFAULT 'Otomasyon',
        sahip           NVARCHAR(200),
        beklenen        NVARCHAR(500),
        son_tarih       DATE,
        acan_kullanici  NVARCHAR(255) NOT NULL,
        acan_ad         NVARCHAR(255),
        guncelleyen_ad  NVARCHAR(255),
        olusturma       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        guncelleme      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        kapanis         DATETIME2
      )`
  },
  {
    // Application Hub (2026-11-08): OpenShift canli okumalarinin son hali (server/app-hub/canli.cjs).
    // Okuma paylasilir: sonraki ziyaretci yeni AWX isi acmadan son okumayi ve zamanini gorur.
    // JVM env degerleri betikte ve Portal'da iki kez maskelenmis olarak yazilir.
    name: 'app_hub_ocp_canli',
    sql: `
      CREATE TABLE app_hub_ocp_canli (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        uygulama        NVARCHAR(128) NOT NULL,
        cluster         NVARCHAR(128) NOT NULL,
        namespace       NVARCHAR(256) NOT NULL,
        sonuc_json      NVARCHAR(MAX),
        ok              BIT NOT NULL DEFAULT 0,
        hata            NVARCHAR(2000),
        alan_kullanici  NVARCHAR(255) NOT NULL,
        alan_ad         NVARCHAR(255),
        awx_server_id   INT,
        awx_job_id      INT,
        alinma          DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Application Hub (2026-11-18): saatlik OpenShift filo taramasinin onbellegi (server/app-hub/filo.cjs).
    // (cluster, namespace, uygulama) basina TEK satir; her kosu FARK yazar (degismeyenin yalniz alinma'si).
    // Okunamayan kapsamdaki satir silinmez, eski alinma ile kalir (ekran bayat der). Boyut sabit (append yok).
    name: 'app_hub_ocp_filo',
    sql: `
      CREATE TABLE app_hub_ocp_filo (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        cluster         NVARCHAR(100) NOT NULL,
        namespace       NVARCHAR(63) NOT NULL,
        uygulama        NVARCHAR(253) NOT NULL,
        sonuc_json      NVARCHAR(MAX),
        ozet_sha        CHAR(40),
        tur             NVARCHAR(32),
        istenen         INT,
        hazir           INT,
        pod_toplam      INT,
        pod_hazir       INT,
        kosu_id         INT,
        alinma          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        degisti         DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Application Hub (2026-11-18): saatlik filo tarama kosulari (server/app-hub/filo-poller.cjs). anahtar UNIQUE:
    // ayni zaman dilimi iki kez kosmaz (iki Portal sureci); ayni anda tek kosu (BASLATILIYOR/CALISIYOR/ALINIYOR).
    name: 'app_hub_ocp_filo_kosu',
    sql: `
      CREATE TABLE app_hub_ocp_filo_kosu (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        anahtar         NVARCHAR(40) NOT NULL UNIQUE,
        durum           NVARCHAR(16) NOT NULL,
        awx_server_id   INT,
        awx_job_id      INT,
        baslangic       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        alim_baslangic  DATETIME2,
        bitis           DATETIME2,
        cluster_sayisi  INT,
        ozet_json       NVARCHAR(MAX),
        hata            NVARCHAR(2000)
      )`
  },
  {
    // Intranet SPA paket kurulumu (2026-11-23, server/nginx-console/spa-paket-kurulum.cjs): AWX isinin kalem x sunucu
    // sonucu. Ayni (server_id, job_id) bir kez yazilir; ekran uygulamanin son denemesini buradan gosterir.
    name: 'spa_paket_kurulum',
    sql: `
      CREATE TABLE spa_paket_kurulum (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        server_id       INT NOT NULL,
        job_id          INT NOT NULL,
        mod             NVARCHAR(8) NOT NULL,
        namespace       NVARCHAR(63) NOT NULL,
        application     NVARCHAR(253) NOT NULL,
        version         NVARCHAR(128),
        cluster         NVARCHAR(100),
        host            NVARCHAR(64),
        status          NVARCHAR(16) NOT NULL,
        step            NVARCHAR(32),
        message         NVARCHAR(1000),
        kullanici       NVARCHAR(255),
        zaman           DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Intranet SPA gecis takvimi (2026-11-27): Admin'in yukledigi CSV; anahtar (set, namespace, uygulama),
    // her uygulama DC basina bir satir. Yukleme / tarih duzeltme ekrani (Nginx ARK SPA > Intranet SPA)
    // 2026-12-04'te kalkti; tablo ve veri KALIR (DROP / DELETE yok). Portal artik yalniz OKUR:
    // server/nginx-console/spa-gecis-takvimi.cjs (SPA Uygulamalari > Nginx filolari > Intranet "Gecis" sutunu).
    name: 'intranet_spa_takvim',
    sql: `
      CREATE TABLE intranet_spa_takvim (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        set_adi          NVARCHAR(16)   NOT NULL,
        set_sira         INT            NOT NULL,
        gecis_tarihi     DATE           NOT NULL,
        sira             INT            NOT NULL,
        namespace        NVARCHAR(63)   NOT NULL,
        uygulama         NVARCHAR(253)  NOT NULL,
        ekip             NVARCHAR(1000),
        ekip_eposta      NVARCHAR(2000),
        route_adresleri  NVARCHAR(4000),
        dynatrace_durumu NVARCHAR(100),
        dynatrace_istek  NVARCHAR(32),
        aciklama         NVARCHAR(1000),
        yukleme_id       NVARCHAR(36)   NOT NULL,
        yukleyen         NVARCHAR(255),
        yukleme_zamani   DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
        surum            INT            NOT NULL DEFAULT 1,
        guncelleyen      NVARCHAR(255),
        elle_tarih       BIT            NOT NULL DEFAULT 0,
        guncelleme       DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_intranet_spa_takvim UNIQUE (set_adi, namespace, uygulama)
      )`
  },
  {
    // Intranet SPA set plani (2026-11-27): set basina gecis tarihi, DC, eski / yeni IP. Duzenleme / CSV
    // yukleme ekrani 2026-12-04'te kalkti; tablo ve veri KALIR. Portal yalniz DC'yi okur
    // (server/nginx-console/spa-gecis-takvimi.cjs).
    name: 'intranet_spa_set_plani',
    sql: `
      CREATE TABLE intranet_spa_set_plani (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        set_adi      NVARCHAR(16)  NOT NULL,
        set_sira     INT           NOT NULL,
        gecis_tarihi DATE          NOT NULL,
        dc           NVARCHAR(64),
        eski_ip      VARCHAR(15),
        yeni_ip      VARCHAR(15),
        surum        INT           NOT NULL DEFAULT 1,
        guncelleyen  NVARCHAR(255),
        guncelleme   DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_intranet_spa_set_plani UNIQUE (set_adi)
      )`
  },
  {
    // BMW Hub is gecmisi: notlar + otomatik kayitlar (olusturma, durum/sahip/tarih degisimi).
    name: 'bmw_hub_notlar',
    sql: `
      CREATE TABLE bmw_hub_notlar (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        is_id           NVARCHAR(64)  NOT NULL,
        tur             NVARCHAR(20)  NOT NULL DEFAULT 'not',
        metin           NVARCHAR(MAX) NOT NULL,
        yazan_kullanici NVARCHAR(255) NOT NULL,
        yazan_ad        NVARCHAR(255),
        olusturma       DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Self-service agacinin kok seviyesi (eskiden server/data/selfservice.json).
    name: 'selfservice_tabs',
    sql: `
      CREATE TABLE selfservice_tabs (
        id         NVARCHAR(64) NOT NULL PRIMARY KEY,
        name       NVARCHAR(255) NOT NULL,
        section    NVARCHAR(20) NOT NULL DEFAULT 'smart',
        sort_order INT NOT NULL DEFAULT 0,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // actions.md #5 (Bolum D) — eskiden Smart/Ansible/Digerleri src/components/SelfServicePage.tsx
    // icinde HARDCODED bir TOP_TABS sabitiydi (actions.md'nin acikca yasakladigi durum).
    // Artik ust-seviye grup KATALOGU burada — seed migration mevcut 3 degeri ekler
    // (geriye donuk uyumluluk, sifir veri kaybi).
    name: 'selfservice_groups',
    sql: `
      CREATE TABLE selfservice_groups (
        id         NVARCHAR(64) NOT NULL PRIMARY KEY,
        group_key  NVARCHAR(50) NOT NULL,
        label      NVARCHAR(100) NOT NULL,
        icon       NVARCHAR(50) NULL,
        sort_order INT NOT NULL DEFAULT 0,
        is_active  BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(group_key)
      )`
  },
  {
    name: 'selfservice_subtabs',
    sql: `
      CREATE TABLE selfservice_subtabs (
        id         NVARCHAR(64) NOT NULL PRIMARY KEY,
        tab_id     NVARCHAR(64) NOT NULL,
        name       NVARCHAR(255) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        FOREIGN KEY (tab_id) REFERENCES selfservice_tabs(id) ON DELETE CASCADE
      )`
  },
  {
    name: 'selfservice_items',
    sql: `
      CREATE TABLE selfservice_items (
        id              NVARCHAR(64) NOT NULL PRIMARY KEY,
        subtab_id       NVARCHAR(64) NOT NULL,
        tab_id          NVARCHAR(64) NOT NULL,
        title           NVARCHAR(255) NOT NULL,
        sort_order      INT NOT NULL DEFAULT 0,
        info            NVARCHAR(MAX),
        go_url          NVARCHAR(1000),
        request_example NVARCHAR(MAX),
        details         NVARCHAR(MAX),
        sample_type     NVARCHAR(10) NOT NULL DEFAULT 'text',
        sample_value    NVARCHAR(MAX),
        extra           NVARCHAR(MAX),
        updated_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        FOREIGN KEY (subtab_id) REFERENCES selfservice_subtabs(id) ON DELETE CASCADE
      )`
  },
  {
    // Eskiden server/data/duty-roster.json — merge anahtari (duty_date, email) dosyadaki
    // date::lower(email) stableKey semantigiyle birebir ayni.
    name: 'duty_roster',
    sql: `
      CREATE TABLE duty_roster (
        id         NVARCHAR(64) NOT NULL PRIMARY KEY,
        duty_date  DATE NOT NULL,
        first_name NVARCHAR(100) NOT NULL DEFAULT '',
        last_name  NVARCHAR(100) NOT NULL DEFAULT '',
        phone      NVARCHAR(50) NOT NULL DEFAULT '',
        email      NVARCHAR(255) NOT NULL DEFAULT '',
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(duty_date, email)
      )`
  },
  {
    // actions.md #6 (Bolum E) — nobetci/index.cjs'in bellek-ici cache'inin (NOBETCI_LIST_CACHE)
    // YANINDA (yerine degil) DB-yazma katmani: restart sonrasi harici gbnys API'si henuz
    // cevap vermemisse, en son basarili sonuc buradan okunur (bkz. server/nobetci/index.cjs).
    name: 'nobetci_cache',
    sql: `
      CREATE TABLE nobetci_cache (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        cache_key   NVARCHAR(100) NOT NULL,
        payload_json NVARCHAR(MAX) NOT NULL,
        source      NVARCHAR(50) NOT NULL DEFAULT 'api',
        fetched_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at  DATETIME2 NULL,
        UNIQUE(cache_key)
      )`
  },
  {
    // Eskiden server/ansible/ocp-clusters.json + 'ocp-clusters' blob'u (bkz. ocp-store.cjs).
    name: 'ansible_ocp_clusters',
    sql: `
      CREATE TABLE ansible_ocp_clusters (
        id          NVARCHAR(64) NOT NULL PRIMARY KEY,
        name        NVARCHAR(150) NOT NULL,
        display     NVARCHAR(150),
        env         NVARCHAR(10) NOT NULL DEFAULT 'prod',
        api_url     NVARCHAR(500),
        console_url NVARCHAR(500),
        token       NVARCHAR(MAX),
        description NVARCHAR(MAX),
        namespace   NVARCHAR(150),
        jump_host   NVARCHAR(255),
        updated_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // Eskiden server/data/ansible-ss-items.json — admin tarafindan derlenen self-service
    // Ansible kartlari (bkz. runner.cjs readSsItems/writeSsItems).
    name: 'ansible_ss_items',
    sql: `
      CREATE TABLE ansible_ss_items (
        id              NVARCHAR(64) NOT NULL PRIMARY KEY,
        title           NVARCHAR(255) NOT NULL,
        description     NVARCHAR(MAX),
        awx_server_id   INT NOT NULL DEFAULT 1,
        awx_template_id INT NOT NULL,
        enabled         BIT NOT NULL DEFAULT 0,
        sort_order      INT NOT NULL DEFAULT 0,
        access_mode     NVARCHAR(16) NULL,
        access_groups   NVARCHAR(MAX) NULL,
        updated_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(awx_server_id, awx_template_id)
      )`
  },
  {
    // Eskiden server/data/ansible-customizations/{srv}_{tpl}.json — survey alan override'lari
    // AWX survey spec'ine karsi tek birim olarak dogrulandigi icin payload JSON kalir.
    name: 'ansible_ss_customizations',
    sql: `
      CREATE TABLE ansible_ss_customizations (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        awx_server_id INT NOT NULL,
        template_id   INT NOT NULL,
        data          NVARCHAR(MAX) NOT NULL,
        updated_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(awx_server_id, template_id)
      )`
  },
  {
    // Self Service akislarinda "Smart onayi gerekli" isaretlenmis (bkz.
    // ansible_ss_customizations.data.smartApproval) bir servis calistirildiginda acilan
    // Smart/RFF talebinin durumunu tutar. AWX job'i APPROVED olana kadar TETIKLENMEZ —
    // pending_launch_json'da (extraVars + launch secenekleri) saklanip, onay geldiginde
    // server/smart/poller.cjs tarafindan launch edilir. Bkz. server/smart/README notlari.
    name: 'smart_tickets',
    sql: `
      CREATE TABLE smart_tickets (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        external_ticket_id  NVARCHAR(200) NOT NULL,
        username            NVARCHAR(200) NOT NULL,
        awx_server_id       INT NOT NULL,
        awx_template_id     INT NOT NULL,
        flow_key            NVARCHAR(200) NULL,
        status              NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        smart_state_name    NVARCHAR(200) NULL,
        pending_launch_json NVARCHAR(MAX) NOT NULL,
        awx_job_id          INT NULL,
        -- AWX'te olusturulan schedule kaydinin ID'si. Dolu ise isi PORTAL DEGIL AWX
        -- tetikler (status = 'AWX_SCHEDULED'); poller bu satirlara BAKMAZ.
        awx_schedule_id     INT NULL,
        -- Admin iptali: kim iptal etti + AWX tarafinda ne yapildi (schedule silindi mi,
        -- calisan job iptal edildi mi). Iptal sonrasi "AWX'te hala duruyor mu" sorusu
        -- kaydin kendisinden yanitlanabilsin.
        cancelled_by        NVARCHAR(200) NULL,
        cancel_note         NVARCHAR(1000) NULL,
        error_message       NVARCHAR(MAX) NULL,
        -- Onay gelmis ama OCO penceresi bekleniyor (Crypto Hub D8); durum PENDING kalir.
        approved_at         DATETIME2 NULL,
        created_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        resolved_at         DATETIME2 NULL
      )`
  },
  {
    // CLUSTER YETENEK ENVANTERI — kesifteki en pahali iki kalemin onbellegi.
    //
    // NEDEN AYRI TABLO (ocp_app_cache.payload_json yerine): TANECIK yanlis
    // olurdu. `ocp_app_cache` satiri UYGULAMA x NAMESPACE basinadir
    // (UNIQUE(env, tenant, cluster_name, namespace, kind, app_name)); CRD
    // listesi ise CLUSTER duzeyi bir olgudur — sahte bir app_name uydurmak
    // gerekirdi. Ustelik LogX'in supurmesi (is_deleted=1) o sahte satiri ilk
    // taramada silerdi ve TTL'ler (saatler vs gunler) cakisirdi.
    name: 'scalex_cluster_caps',
    sql: `
      CREATE TABLE scalex_cluster_caps (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        env           NVARCHAR(50)  NOT NULL,
        tenant        NVARCHAR(100) NOT NULL,
        cluster_name  NVARCHAR(200) NOT NULL,
        -- Olceklenebilir CRD tipleri, virgulle. BOS STRING ile NULL AYRI:
        -- '' = tarandi, hicbir ekstra CRD yok; NULL = hic taranmadi.
        kinds_csv     NVARCHAR(MAX) NULL,
        -- Yetki yoklamasi sonucu (JSON): { "deployments": true, ... }
        rbac_json     NVARCHAR(MAX) NULL,
        -- Tarama sirasinda API kaynak listesi okunabildi mi. 0 ise liste
        -- GUVENILMEZ: "okunamadi"yi "CRD yok" saymak, olceklenebilir operator
        -- nesnelerini sessizce dusurmek olurdu.
        resources_readable BIT NOT NULL DEFAULT 1,
        scanned_by    NVARCHAR(200) NULL,
        awx_job_id    INT NULL,
        fetched_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at    DATETIME2 NULL,
        CONSTRAINT UQ_scalex_cluster_caps UNIQUE (env, tenant, cluster_name)
      )`
  },
  {
    // OCO (ChangeManagement) kesinti penceresi icin ZAMANLANMIS Self Service
    // tetiklemeleri. smart_tickets'tan AYRI tutulur: orada beklenen sey bir INSAN
    // onayi (suresiz olabilir), burada bir SAAT (penceresi kapaninca gecersiz olur).
    name: 'oco_scheduled_launches',
    sql: `
      CREATE TABLE oco_scheduled_launches (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        username            NVARCHAR(200) NOT NULL,
        awx_server_id       INT NOT NULL,
        awx_template_id     INT NOT NULL,
        oco_number          NVARCHAR(40) NOT NULL,
        oco_subject         NVARCHAR(500) NULL,
        run_at              DATETIME2 NOT NULL,
        window_end          DATETIME2 NOT NULL,
        status              NVARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
        pending_launch_json NVARCHAR(MAX) NOT NULL,
        awx_job_id          INT NULL,
        error_message       NVARCHAR(MAX) NULL,
        -- Kaydi acan kullanicinin AD gruplari (JSON dizi). Gorunurluk icin:
        -- kullanici KENDI ve GRUBUNUN kayitlarini gorur, admin hepsini.
        -- NULL = grup bilgisi hic yazilmamis (eski kayit) ve bos diziden AYRI
        -- ele alinir: "grubu yok" ile "bilmiyoruz" ayni sey degildir.
        owner_groups        NVARCHAR(MAX) NULL,
        created_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at          DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        resolved_at         DATETIME2 NULL
      )`
  },
  // OCO kayitlarinin Portal DB'deki yeri (2026-12-14, server/oco/senkron.cjs): takvim cekimi her basarili
  // oldugunda yazilir (yalniz degisen). Servis okunamazken ayrinti sayfasi son senkronu buradan gosterir.
  { name: 'oco_kayit', sql: OCO_KAYIT_DDL },
  // OCO alan degisiklikleri (durum, planlanan / gerceklesen pencere, etki): eski -> yeni, zaman. Ayrinti sayfasinin
  // "Gecmis" sekmesi. Yalniz senkron yazar.
  { name: 'oco_kayit_gecmis', sql: OCO_KAYIT_GECMIS_DDL },
  { name: 'oco_ek_bilgi', sql: OCO_EK_BILGI_DDL },
  {
    // Eskiden server/data/inventory-saved-queries.json — kimlik anahtari 'name'
    // (bkz. server/inventory/index.cjs readSavedQueries/writeSavedQueries).
    name: 'inventory_saved_queries',
    sql: `
      CREATE TABLE inventory_saved_queries (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        name         NVARCHAR(255) NOT NULL UNIQUE,
        sql_text     NVARCHAR(MAX) NOT NULL,
        is_published BIT NOT NULL DEFAULT 1,
        is_default   BIT NOT NULL DEFAULT 0,
        published_by NVARCHAR(255) DEFAULT '',
        description  NVARCHAR(MAX) DEFAULT '',
        saved_at     DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  // ── Kimlik + kullanici tercihleri ──────────────────────────────────────────────
  {
    // Portal'a giris yapan her kullanicinin profili — /login basarisinda MERGE edilir
    // (last_login, login_count, LDAP profil alanlari). Bkz. server/auth/index.cjs.
    name: 'portal_users',
    sql: `
      CREATE TABLE portal_users (
        username     NVARCHAR(255) NOT NULL PRIMARY KEY,
        display_name NVARCHAR(255),
        mail         NVARCHAR(255),
        department   NVARCHAR(255),
        title        NVARCHAR(255),
        auth_source  NVARCHAR(50) NOT NULL DEFAULT 'local',
        first_seen   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        last_login   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        login_count  INT NOT NULL DEFAULT 1
      )`
  },
  {
    // Kullanici basina UI tercihleri (generic KV): tema, envanter kolon secimleri,
    // filtre/siralama/limit, aktif admin sekmesi vb. Restart ve tarayici degisiminde korunur.
    name: 'portal_user_preferences',
    sql: `
      CREATE TABLE portal_user_preferences (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        username   NVARCHAR(255) NOT NULL,
        pref_key   NVARCHAR(200) NOT NULL,
        pref_value NVARCHAR(MAX),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(username, pref_key)
      )`
  },
  // ── AI Analyst kalicilik ───────────────────────────────────────────────────────
  {
    // AI sohbet oturumlari — refresh/restart sonrasi devam edilebilir.
    name: 'ai_conversations',
    sql: `
      CREATE TABLE ai_conversations (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        username   NVARCHAR(255) NOT NULL,
        title      NVARCHAR(500) NOT NULL DEFAULT '',
        archived   BIT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    name: 'ai_messages',
    sql: `
      CREATE TABLE ai_messages (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        conversation_id INT NOT NULL,
        role            NVARCHAR(20) NOT NULL,
        content         NVARCHAR(MAX) NOT NULL DEFAULT '',
        tool_name       NVARCHAR(100),
        created_at      DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE
      )`
  },
  {
    // AI kullanim/performans telemetrisi — cagri basina token/latency/tool-call kaydi.
    name: 'ai_usage_log',
    sql: `
      CREATE TABLE ai_usage_log (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        username      NVARCHAR(255) NOT NULL,
        feature       NVARCHAR(30) NOT NULL,
        provider      NVARCHAR(30),
        model         NVARCHAR(100),
        input_tokens  INT,
        output_tokens INT,
        latency_ms    INT,
        tool_calls    INT NOT NULL DEFAULT 0,
        ok            BIT NOT NULL DEFAULT 1,
        error         NVARCHAR(500),
        created_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  // ── Ayar/config tablolari ──────────────────────────────────────────────────────
  {
    // Admin Sistem sekmesinin kalici env override'lari — .env.local dosyasina yazmak yerine.
    // Boot'ta dotenv yuklemesinden SONRA uygulanir (bkz. server/db/env-overrides.cjs).
    name: 'portal_env_overrides',
    sql: `
      CREATE TABLE portal_env_overrides (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        env_key    NVARCHAR(100) NOT NULL,
        env_value  NVARCHAR(MAX) NOT NULL DEFAULT '',
        updated_by NVARCHAR(255),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(env_key)
      )`
  },
  {
    // Runtime tunables (LogX TTL/limitler, AI MAX_TOKENS/rate limitleri vb.) — env
    // fallback'li getSetting() ile okunur (bkz. server/db/settings.cjs).
    name: 'portal_settings',
    sql: `
      CREATE TABLE portal_settings (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        setting_key   NVARCHAR(100) NOT NULL,
        setting_value NVARCHAR(MAX) NOT NULL DEFAULT '',
        description   NVARCHAR(500),
        updated_by    NVARCHAR(255),
        updated_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(setting_key)
      )`
  },
  {
    // PII maskeleme kurallari (eskiden server/logx/masker.cjs icinde hardcoded RULES).
    // sort_order KRITIK: PHONE_GEN, TCKN'den sonra kosmali (cifte maskeleme onlenir).
    name: 'logx_mask_rules',
    sql: `
      CREATE TABLE logx_mask_rules (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        name        NVARCHAR(50) NOT NULL,
        pattern     NVARCHAR(500) NOT NULL,
        flags       NVARCHAR(10) NOT NULL DEFAULT 'g',
        replacement NVARCHAR(200) NOT NULL,
        sort_order  INT NOT NULL DEFAULT 0,
        enabled     BIT NOT NULL DEFAULT 1,
        updated_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(name)
      )`
  },
  {
    // AWX sunucu kayitlari (eskiden yalnizca env AWX_1..9_*). Ilk boot'ta env'den seed
    // edilir; getServers() DB-oncelikli okur, bos secret alanlari icin env fallback surer.
    name: 'ansible_awx_servers',
    sql: `
      CREATE TABLE ansible_awx_servers (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        server_no     INT NOT NULL,
        name          NVARCHAR(150) NOT NULL,
        url           NVARCHAR(500) NOT NULL,
        token         NVARCHAR(MAX),
        username      NVARCHAR(255),
        password      NVARCHAR(MAX),
        client_id     NVARCHAR(255),
        client_secret NVARCHAR(MAX),
        -- AAP 2.5 ile controller API'si gateway arkasina alindi ve yolu degisti:
        -- /api/v2/... -> /api/controller/v2/... . Bos birakilirsa klasik AWX yolu
        -- (/api/v2) kullanilir, yani mevcut sunucularin davranisi DEGISMEZ.
        api_prefix    NVARCHAR(100) NULL,
        enabled       BIT NOT NULL DEFAULT 1,
        updated_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(server_no)
      )`
  },
  {
    // Splunk urun listesi (eskiden SPLUNK_PRODUCTS env virgullu listesi).
    name: 'splunk_products',
    sql: `
      CREATE TABLE splunk_products (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        product    NVARCHAR(100) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        enabled    BIT NOT NULL DEFAULT 1,
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(product)
      )`
  },
  // ── Portal geneli audit + telemetri ───────────────────────────────────────────
  {
    // Portal geneli hash-zincirli denetim kaydi (logx_audit_logs ile ayni v3 sema) —
    // login/logout, tum admin CRUD'lari, dogrudan Ansible launch, AI kullanim.
    name: 'portal_audit_logs',
    sql: `
      CREATE TABLE portal_audit_logs (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        session_id  NVARCHAR(36),
        username    NVARCHAR(255) NOT NULL,
        auth_source NVARCHAR(50),
        role        NVARCHAR(50),
        target_host NVARCHAR(255),
        target_ip   NVARCHAR(45),
        action      NVARCHAR(100) NOT NULL,
        result      NVARCHAR(50),
        detail      NVARCHAR(MAX),
        client_ip   NVARCHAR(45),
        prev_hash   NVARCHAR(80),
        entry_hash  NVARCHAR(80),
        created_at  DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`
  },
  {
    // AWX job stdout arsivi — job terminal duruma gecince bir kez cekilip saklanir
    // (AWX tarafinda job silinse bile gecmis portal'da kalir).
    name: 'ansible_job_output',
    sql: `
      CREATE TABLE ansible_job_output (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        awx_server_id INT NOT NULL,
        job_id        INT NOT NULL,
        stdout        NVARCHAR(MAX),
        fetched_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(awx_server_id, job_id)
      )`
  },
  {
    // Servis metrik anlik goruntusu — 5 dk'da bir yazilir; canli sayaclar (metrics.cjs)
    // proses ici kalir, bu tablo restart'lar arasi trend gecmisini saklar.
    name: 'metrics_snapshots',
    sql: `
      CREATE TABLE metrics_snapshots (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        captured_at       DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        requests          BIGINT NOT NULL DEFAULT 0,
        errors_5xx        BIGINT NOT NULL DEFAULT 0,
        p50_ms            INT,
        p95_ms            INT,
        p99_ms            INT,
        event_loop_lag_ms INT,
        rss_mb            INT,
        heap_used_mb      INT
      )`
  },
  {
    // Envanter gecmisi (SCD-2). Envanter tablolarini dolduran Ansible loader'lari her
    // calistirmada TRUNCATE edip yeniden yaziyor, yani gecmis HICBIR YERDE tutulmuyordu.
    // Burada her satirin gecerlilik araligi saklanir:
    //   satir T aninda gecerli  <=>  valid_from <= T AND (valid_to IS NULL OR valid_to > T)
    // Gunluk TAM kopya yerine yalnizca DEGISIKLIK yazilir - envanter cogu gun degismedigi
    // icin depolama degisimle orantili kalir.
    name: 'inventory_history',
    sql: `
      CREATE TABLE inventory_history (
        id          BIGINT IDENTITY(1,1) PRIMARY KEY,
        table_name  NVARCHAR(128) NOT NULL,
        row_key     NVARCHAR(450) NOT NULL,
        row_hash    CHAR(64) NOT NULL,
        row_json    NVARCHAR(MAX) NOT NULL,
        valid_from  DATETIME2 NOT NULL,
        valid_to    DATETIME2 NULL
      )`
  },
  {
    // Her anlik goruntu calistirmasinin sonucu. "Tarama Sagligi" metrigi bunun uzerine
    // kurulur: son basarili calistirma ne zaman, satir sayisi ani dustu mu (status
    // 'aborted'), kac satir eklendi/degisti/silindi.
    name: 'inventory_history_runs',
    sql: `
      CREATE TABLE inventory_history_runs (
        id           BIGINT IDENTITY(1,1) PRIMARY KEY,
        table_name   NVARCHAR(128) NOT NULL,
        started_at   DATETIME2 NOT NULL,
        finished_at  DATETIME2 NULL,
        source_rows  INT NULL,
        added        INT NULL,
        changed      INT NULL,
        removed      INT NULL,
        status       NVARCHAR(20) NOT NULL,
        message      NVARCHAR(1000) NULL
      )`
  },
  {
    // Hangi envanter tablosunun gecmisi tutulacak — Admin > Envanter Gorunurlugu'nden
    // yonetilir. Kod tarafindaki liste (server/inventory/history-config.cjs) VARSAYILAN
    // ve YEDEKtir: DB okunamazsa oradaki tanimlar kullanilir, boylece gecmis toplama
    // bir tablo hatasi yuzunden tamamen durmaz.
    //
    // key_columns AYRI TUTULUR cunku "ayni satir" tanimi tablodan tabloya degisir ve
    // YANLIS anahtar farki tamamen anlamsiz yapar (her satir hem "gelen" hem "giden"
    // gorunur). Bu yuzden admin ekrani anahtari da soruyor.
    name: 'inventory_history_config',
    sql: `
      CREATE TABLE inventory_history_config (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        table_name   NVARCHAR(128) NOT NULL,
        label        NVARCHAR(200) NULL,
        mode         NVARCHAR(20)  NOT NULL DEFAULT 'snapshot',
        key_columns  NVARCHAR(1000) NOT NULL,
        volatile_columns NVARCHAR(1000) NULL,
        enabled      BIT NOT NULL DEFAULT 1,
        updated_at   DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_by   NVARCHAR(150) NULL,
        UNIQUE(table_name)
      )`
  },
  {
    // Nginx ARK SPA Raporu > LOCATION BAZLI ekip beyani (2026-10-01, kullanici). Ekran 2026-12-04'te kalkti:
    // Portal kodu tabloyu artik okumaz / yazmaz; tablo ve veri KALIR (DROP / DELETE yok).
    // "ayni uygulamaya tanimli 3 tane location bulunuyor. Birine kullanilmiyor dedigim
    // zaman hepsine kullanilmiyor olarak isaretleniyor."
    //
    // Sebep: beyan nginx_migration_tracking.in_use alaninda tutuluyordu ve o tablo
    // UYGULAMA basina tek satir (UNIQUE(group_id, namespace, application)). Location
    // kirilimi oraya SIGMAZ; unique kisiti degistirmek, SPA Tasimalari ekraninin
    // dayandigi canli bir tabloyu riske atardi. Bu yuzden AYRI tablo.
    //
    // UYGULAMA SEVIYESI BEYAN KALDI: SPA Tasimalari'nda girilen deger burada hala
    // VARSAYILAN olarak gorunur (devralinan), location'a ozel beyan girilince onu EZER.
    // Boylece "hangisi gecerli" sorusunun tek cevabi var: EN OZEL olan kazanir.
    //
    // decl_key NEDEN VAR: (namespace, application, location_path) uzerinde UNIQUE kisit
    // SQL Server'in 900 baytlik indeks anahtari sinirini asiyor (200+200+400 NVARCHAR
    // karakter = 1600 bayt). Anahtar, bu uc degerin SHA-256 ozeti (Node tarafinda
    // hesaplanir); okunabilir degerler ayri sutunlarda DURUR.
    name: 'nginx_spa_location_in_use',
    sql: `
      CREATE TABLE nginx_spa_location_in_use (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        decl_key      CHAR(64)      NOT NULL,
        namespace     NVARCHAR(200) NOT NULL,
        application   NVARCHAR(200) NOT NULL,
        location_path NVARCHAR(400) NOT NULL,
        in_use        NVARCHAR(16)  NULL,
        in_use_by     NVARCHAR(128) NULL,
        in_use_at     DATETIME2 NULL,
        note          NVARCHAR(500) NULL,
        updated_by    NVARCHAR(128) NULL,
        updated_at    DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        UNIQUE(decl_key)
      )`
  },
  {
    // Crypto Hub CPU/bellek uygulama kilidi (2026-10-02) - compare-and-set, ScaleX
    // tryLockRestore deseni (bkz. server/crypto-hub/resources.cjs kilitAl). Anahtar
    // `<kiraci>|<release>` basina TEK satir; satir SILINMEZ, kilit `held = 0` UPDATE'iyle
    // birakilir (TBMWANS'ta DELETE yok). locked_until: yetim kilit (Portal coktu) bu sure
    // dolunca devralinir. lock_key disindaki kolonlar NULL olabilir.
    name: 'crypto_hub_locks',
    sql: `
      CREATE TABLE crypto_hub_locks (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        lock_key       NVARCHAR(200) NOT NULL,
        tenant_key     NVARCHAR(64) NULL,
        release_name   NVARCHAR(128) NULL,
        held           BIT NULL,
        holder         NVARCHAR(255) NULL,
        lock_id        NVARCHAR(64) NULL,
        awx_server_id  INT NULL,
        awx_job_id     INT NULL,
        locked_until   DATETIME2 NULL,
        last_result    NVARCHAR(64) NULL,
        created_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        updated_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        UNIQUE(lock_key)
      )`
  },
  {
    // Crypto Hub > Indexer / Node degisikligi talepleri (2026-11-02, Portal DB - TBMWANS DEGIL).
    // Bkz. server/crypto-hub/node.cjs ve docs/CRYPTO-HUB.md. Satir SILINMEZ (iz); kapanis
    // kapandi_at dolarak tek kez (CAS). "Kiraci + kilit basina tek acik talep" kurali asagidaki
    // filtreli tekil indeks UX_chnc_acik ile zorlanir. plan_sha = sha256(plan + expect + new_sha
    // base64'leri). es_talep_id: Ankara talebinde Istanbul satirinin id'si.
    // yeni_deger_secret: girilen yeni degerin (crypto_hub_node_yeni_b64 metni) encryptSecretValue
    // ile sifreli hali; is AWX'e verilince / talep kapaninca NULL. eski_ozet / yeni_ozet /
    // sonuc_json YALNIZ maskeli. (2026-11-03: node listesi kalkti; eski kurulumdaki yeni_node_id /
    // yeni_node_ad kolonlari dusurulmez, nullable yapilir ve kod onlari okumaz/yazmaz.)
    name: 'crypto_hub_node_changes',
    sql: `
      CREATE TABLE crypto_hub_node_changes (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        tenant_key          NVARCHAR(64)   NOT NULL,
        grup                NVARCHAR(128)  NOT NULL,
        kilit               NVARCHAR(128)  NOT NULL,
        lokasyon            NVARCHAR(16)   NOT NULL,
        eski_ozet           NVARCHAR(1000) NULL,
        yeni_ozet           NVARCHAR(1000) NULL,
        hedefler            NVARCHAR(2000) NOT NULL,
        plan_sha            CHAR(64)       NOT NULL,
        gerekce             NVARCHAR(500)  NOT NULL,
        username            NVARCHAR(100)  NOT NULL,
        durum               NVARCHAR(20)   NOT NULL,
        smart_ticket_id     INT            NULL,
        external_ticket_id  NVARCHAR(64)   NULL,
        awx_server_id       INT            NULL,
        awx_job_id          INT            NULL,
        sonuc_kod           NVARCHAR(32)   NULL,
        sonuc_json          NVARCHAR(MAX)  NULL,
        yeni_deger_secret   NVARCHAR(MAX)  NULL,
        es_talep_id         INT            NULL,
        oco_no              NVARCHAR(32)   NULL,
        oco_pencere_bas     DATETIME2      NULL,
        oco_pencere_son     DATETIME2      NULL,
        created_at          DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_at          DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
        kapandi_at          DATETIME2      NULL
      )`
  },
  {
    // Nginx Hub > Yuk Testi (2026-10-27) - senaryo: YALNIZ yol satirlari (HAR tarayicidan cikmaz).
    // tsv kanonik (basliksiz, LF), sha256 onun ozeti; playbook ayni ozeti dogrular. Yumusak silme:
    // gecmis kosular (durdurma dahil) govdeye erismeye devam eder. Bkz. docs/NGINX-YUK-TESTI.md.
    name: 'nginx_loadtest_senaryolar',
    sql: `
      CREATE TABLE nginx_loadtest_senaryolar (
        id           INT IDENTITY(1,1) PRIMARY KEY,
        ad           NVARCHAR(120) NOT NULL,
        aciklama     NVARCHAR(500) NULL,
        vhost        NVARCHAR(255) NULL,
        senaryo_tur  CHAR(1) NOT NULL,
        tsv          NVARCHAR(MAX) NOT NULL,
        sha256       CHAR(64) NOT NULL,
        yol_sayisi   INT NOT NULL,
        ozet         NVARCHAR(MAX) NULL,
        kaynak       NVARCHAR(20) NOT NULL,
        created_by   NVARCHAR(100) NULL,
        created_at   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        silindi      BIT NOT NULL DEFAULT 0
      )`
  },
  {
    // Yuk Testi kosulari: on kontrol (islem='on_kontrol', yuk uretmez) ve kosu (islem='kosu').
    // AWX sunucu/is numarasi YALNIZ burada tutulur; uclar istemciden almaz. durum:
    // QUEUED|RUNNING|FINALIZING|DONE|FAILED|CANCELED|OKUNAMADI. OKUNAMADI basari DEGILDIR.
    // sonuc = maskeli set_stats (+ portal_analiz). Saklama: housekeeping 365 gun, TOP(@n) partileri.
    // kilit_id: kosunun kilit kimligi (Durdur kilitleri bununla durdur isine baglar);
    // durdur_awx_*: son Durdur isi; sonuclandirma_denemesi: poller'in FINALIZING sayaci (> 3 ise /sw
    // okunmaz - cokme dongusu kalkani; "yeniden oku" ucu sifirlar).
    // Tur 3 (2026-10-28): hedef_turu 'sunucu' | 'serbest' (serbest = LB VIP / yonetilmeyen sunucu;
    // hedef_host '' - NULL'a cevrilmez), motor 'k6' | 'wrk' (parametreler.motor'un liste / suzgec
    // kopyasi, ayni INSERT), plan_uyarilari (on kontrolun onay isteyen plan uyarilari, JSON dizi; bos
    // ise NULL). Tablo bir ortamda onceki bicimiyle yaratilmis olabilir: kolonlar asagidaki alters
    // listesinde de var (mevcut satirlar sunucu / k6 / NULL olur).
    name: 'nginx_loadtest_kosular',
    sql: `
      CREATE TABLE nginx_loadtest_kosular (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        senaryo_id          INT NOT NULL,
        on_kontrol_kosu_id  INT NULL,
        islem               NVARCHAR(20) NOT NULL,
        etiket              NVARCHAR(120) NULL,
        adim                NVARCHAR(20) NULL,
        hedef_host          NVARCHAR(64) NOT NULL,
        hedef_ip            VARCHAR(45) NOT NULL,
        vhost               NVARCHAR(255) NOT NULL,
        yuk_host            NVARCHAR(64) NOT NULL,
        parametreler        NVARCHAR(MAX) NULL,
        durum               NVARCHAR(20) NOT NULL,
        awx_server_id       INT NULL,
        awx_job_id          INT NULL,
        sw_dizin            NVARCHAR(400) NULL,
        sonuc               NVARCHAR(MAX) NULL,
        on_kontrol_ozet     NVARCHAR(MAX) NULL,
        gecerlilik          NVARCHAR(20) NULL,
        gecersiz_nedenleri  NVARCHAR(MAX) NULL,
        created_by          NVARCHAR(100) NULL,
        created_at          DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        started_at          DATETIME2 NULL,
        finished_at         DATETIME2 NULL,
        finalized_at        DATETIME2 NULL,
        iptal_eden          NVARCHAR(100) NULL,
        kilit_id            NVARCHAR(64) NULL,
        durdur_awx_server_id INT NULL,
        durdur_awx_job_id   INT NULL,
        sonuclandirma_denemesi INT NOT NULL DEFAULT 0,
        hedef_turu          NVARCHAR(10) NOT NULL DEFAULT 'sunucu',
        motor               NVARCHAR(8) NOT NULL DEFAULT 'k6',
        plan_uyarilari      NVARCHAR(2000) NULL,
        arac_id             INT NULL,
        hedef_nginx         BIT NULL
      )`
  },
  {
    // Kosu basina TUR satiri (R<id>_<K|B>_<kip>_<ae>_<hiz>_r<n>). Metrik kolonlari NULL olabilir:
    // NULL = olculmedi (asla 0 sayilmaz). Zaman serisi TUTULMAZ; ham = analizin geri kalani (JSON).
    name: 'nginx_loadtest_adimlar',
    sql: `
      CREATE TABLE nginx_loadtest_adimlar (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        kosu_id          INT NOT NULL,
        tur              NVARCHAR(120) NOT NULL,
        senaryo          CHAR(1) NULL,
        kip              NVARCHAR(8) NULL,
        ae               NVARCHAR(10) NULL,
        hiz              INT NULL,
        deneme           INT NULL,
        gecerlilik       NVARCHAR(20) NOT NULL,
        nedenler         NVARCHAR(MAX) NULL,
        p50              FLOAT NULL,
        p95              FLOAT NULL,
        p99              FLOAT NULL,
        ttfb_p95         FLOAT NULL,
        tls_p95          FLOAT NULL,
        connect_p95      FLOAT NULL,
        hata_orani       FLOAT NULL,
        gercek_rps       FLOAT NULL,
        bayt_istek       FLOAT NULL,
        n_istek          FLOAT NULL,
        n_429            FLOAT NULL,
        n_5xx            FLOAT NULL,
        dropped          FLOAT NULL,
        istek_sunucu     FLOAT NULL,
        rps_sunucu       FLOAT NULL,
        cpu_ms_istek     FLOAT NULL,
        host_cpu_ort     FLOAT NULL,
        kapasite_rps     FLOAT NULL,
        srt_p50          FLOAT NULL,
        srt_p95          FLOAT NULL,
        srt_p99          FLOAT NULL,
        sikistirma_turu  NVARCHAR(16) NULL,
        ham              NVARCHAR(MAX) NULL
      )`
  },
  {
    // Yuk Testi kilidi - opsx_was_locks ile AYNI bicim (compare-and-set, server/nginx-loadtest/kilit.cjs).
    // Anahtarlar: G|global, T|<HEDEF>, L|<YUK>. Satir SILINMEZ, kilit `held = 0` ile birakilir.
    // TTL 75 dk (AWX template timeout <= 60 dk). Tutulan kilit AWX sunucusunu kapatmayi engeller.
    // bag_turu: bagli isin turu (on_kontrol | kosu | durdur); AWX iptali / hatasinda kosu ve durdur
    // kilidi BIRAKILMAZ, isten cozulur ve TTL ile duser (kilit.bagliIsKarari).
    name: 'nginx_loadtest_kilitleri',
    sql: `
      CREATE TABLE nginx_loadtest_kilitleri (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        lock_key       NVARCHAR(450) NOT NULL,
        held           BIT NULL,
        holder         NVARCHAR(255) NULL,
        lock_id        NVARCHAR(64) NULL,
        target_desc    NVARCHAR(500) NULL,
        locked_until   DATETIME2 NULL,
        awx_server_id  INT NULL,
        awx_job_id     INT NULL,
        bag_turu       NVARCHAR(12) NULL,
        last_op_finished_at NVARCHAR(40) NULL,
        created_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        updated_at     DATETIME2 NULL DEFAULT GETUTCDATE(),
        UNIQUE(lock_key)
      )`
  },
  {
    // Yuk Testi arac setleri (tur 4, 2026-11-02): her satir bir 'araclar' AWX isi VE bir /sw arac seti.
    // Etkin set = en yeni DONE + geri cekilmemis (geri_cekme_at NULL) + arsiv ozetleri su anki env sabitleriyle
    // (NGINX_LOADTEST_K6_ARSIV_SHA256 / _WRK_KAYNAK_SHA256) ayni. kaynak_onay / onaylayan / onay_at eski onay
    // toreninden kalir, OKUNMAZ (yikici goc yok). sha256'lar playbook set_stats'tan (derleme + /sw geri okuma) gelir;
    // yuk makinesi kopyayi YALNIZ bu degerle dogrular. Satir silinmez (kucuk tablo). Kilit A|araclar + L|<DERLEME>
    // (nginx_loadtest_kilitleri, bag_turu 'araclar'). Saklama (housekeeping) bu tabloya dokunmaz.
    name: 'nginx_loadtest_araclar',
    sql: `
      CREATE TABLE nginx_loadtest_araclar (
        id                        INT IDENTITY(1,1) PRIMARY KEY,
        durum                     NVARCHAR(20) NOT NULL,
        derleme_host              NVARCHAR(64) NOT NULL,
        k6_surum                  NVARCHAR(20) NOT NULL,
        wrk_surum                 NVARCHAR(20) NOT NULL,
        istenen_k6_arsiv_sha256   CHAR(64) NULL,
        istenen_wrk_kaynak_sha256 CHAR(64) NULL,
        k6_sha256                 CHAR(64) NULL,
        wrk_sha256                CHAR(64) NULL,
        k6_arsiv_sha256           CHAR(64) NULL,
        wrk_kaynak_sha256         CHAR(64) NULL,
        kaynak_onay               BIT NOT NULL DEFAULT 0,
        onaylayan                 NVARCHAR(100) NULL,
        onay_at                   DATETIME2 NULL,
        sw_dizin                  NVARCHAR(400) NULL,
        derleme_rhel              NVARCHAR(8) NULL,
        derleme_glibc             NVARCHAR(16) NULL,
        wrk_glibc_gerekli         NVARCHAR(16) NULL,
        hata                      NVARCHAR(1000) NULL,
        sonuc                     NVARCHAR(MAX) NULL,
        awx_server_id             INT NULL,
        awx_job_id                INT NULL,
        kilit_id                  NVARCHAR(64) NULL,
        sonuclandirma_denemesi    INT NOT NULL DEFAULT 0,
        created_by                NVARCHAR(100) NULL,
        created_at                DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        started_at                DATETIME2 NULL,
        finished_at               DATETIME2 NULL,
        finalized_at              DATETIME2 NULL,
        geri_ceken                NVARCHAR(100) NULL,
        geri_cekme_at             DATETIME2 NULL
      )`
  },
  {
    // Yuk Testi YUK MAKINESI IZIN LISTESI (2026-11-13, server/nginx-loadtest/yuk-makineleri.cjs): Admin Yuk Testi >
    // Araclar'dan ekler / cikarir. Tablo bossa NGINX_LOADTEST_YUK_HOSTLARI (yoksa ORNGXT34) gecerlidir; ilk degisiklik
    // o listeyi tabloya tasir. Liste kapiyi gevsetemez (dogrula.yukHostKapisi her kosuda yeniden olcer).
    name: 'nginx_loadtest_yuk_hostlari',
    sql: `
      CREATE TABLE nginx_loadtest_yuk_hostlari (
        host        NVARCHAR(64)  NOT NULL PRIMARY KEY,
        note        NVARCHAR(300) NULL,
        created_by  NVARCHAR(128) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )`
  },
  {
    // Yuk Testi GECE KUYRUGU (2026-11-03, server/nginx-loadtest/kuyruk.cjs): ardisik kosular, aralarinda dinlenme.
    // durum: BEKLIYOR | CALISIYOR | DINLENME | BITTI | IPTAL | HATALI. hazir = 0 iken (olusturma yarim) yurutucu
    // gormez. kira_id / kira_bitis: kuyrugu isleyen Portal sureci (kosullu UPDATE; surec olurse kira dolar,
    // baskasi devralir). onay_hedefi: olusturulurken yazilarak onaylanan hedef (sunucu adi ya da serbestte IP).
    // onaylanan_turler: onaylanan uyari TURLERI (JSON [{kod, ornek}]). Satir silinmez (kucuk tablo). duraklat_at /
    // duraklatan: duraklatma bayragi (2026-11-04; durumdan bagimsiz, dolu iken yeni is baslamaz).
    name: 'nginx_loadtest_kuyruk',
    sql: `
      CREATE TABLE nginx_loadtest_kuyruk (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        ad                NVARCHAR(120) NULL,
        durum             NVARCHAR(20) NOT NULL,
        bekleme_dk        INT NOT NULL DEFAULT 5,
        baslangic_at      DATETIME2 NULL,
        en_gec_bitis      DATETIME2 NULL,
        onay_hedefi       NVARCHAR(64) NOT NULL,
        hedef_turu        NVARCHAR(10) NOT NULL DEFAULT 'sunucu',
        onaylanan_turler  NVARCHAR(MAX) NULL,
        created_by        NVARCHAR(100) NULL,
        created_at        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        iptal_eden        NVARCHAR(100) NULL,
        iptal_at          DATETIME2 NULL,
        dinlenme_kosu_id  INT NULL,
        dinlenme_bitis    DATETIME2 NULL,
        hata_sayisi       INT NOT NULL DEFAULT 0,
        son_hata          NVARCHAR(1000) NULL,
        bitis_at          DATETIME2 NULL,
        kira_id           NVARCHAR(64) NULL,
        kira_bitis        DATETIME2 NULL,
        hazir             BIT NOT NULL DEFAULT 0,
        duraklat_at       DATETIME2 NULL,
        duraklatan        NVARCHAR(100) NULL
      )`
  },
  {
    // Gece kuyrugu ogeleri: govde = on kontrol govdesi (kanonik parametreler); etiket zorunlu, kosu etiketine
    // "[K<kuyruk>] <etiket>" olarak yazilir. durum: BEKLIYOR | CALISIYOR | BITTI | ATLANDI | HATALI | IPTAL;
    // asama: on_kontrol | kosu. on_kontrol_kosu_id / kosu_id AWX launch'tan ONCE yazilir (kosullu UPDATE,
    // deneme_id + kira): numarasi olmayan CALISIYOR oge hic baslamamistir. Kuyruk basina tek CALISIYOR oge:
    // UX_nlko_calisan (filtreli tekil indeks). sonraki_deneme_at: gecici hatadan sonra geri cekilme (bu ana kadar
    // yeniden denenmez).
    name: 'nginx_loadtest_kuyruk_ogeler',
    sql: `
      CREATE TABLE nginx_loadtest_kuyruk_ogeler (
        id                  INT IDENTITY(1,1) PRIMARY KEY,
        kuyruk_id           INT NOT NULL,
        sira                INT NOT NULL,
        etiket              NVARCHAR(120) NOT NULL,
        govde               NVARCHAR(MAX) NOT NULL,
        butce_sn            INT NULL,
        uyari_turleri       NVARCHAR(MAX) NULL,
        durum               NVARCHAR(20) NOT NULL,
        asama               NVARCHAR(12) NULL,
        deneme_id           NVARCHAR(64) NULL,
        on_kontrol_kosu_id  INT NULL,
        kosu_id             INT NULL,
        neden               NVARCHAR(1000) NULL,
        deneme              INT NOT NULL DEFAULT 0,
        baslama_at          DATETIME2 NULL,
        bitis_at            DATETIME2 NULL,
        created_at          DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        sonraki_deneme_at   DATETIME2 NULL
      )`
  },
  {
    // Yuk Testi KAYITLI TEST (2026-11-04, server/nginx-loadtest/sablon.cjs): Yeni kosu formunun on kontrol govdesi
    // (etiketsiz). HAR icermez, senaryoId'ye baglidir. Yumusak silme; ad silinmemislerde tekil (UX_nls_ad).
    name: 'nginx_loadtest_sablonlar',
    sql: `
      CREATE TABLE nginx_loadtest_sablonlar (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        ad          NVARCHAR(120) NOT NULL,
        govde       NVARCHAR(MAX) NOT NULL,
        created_by  NVARCHAR(100) NULL,
        created_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_by  NVARCHAR(100) NULL,
        updated_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        silindi     BIT NOT NULL DEFAULT 0
      )`
  }
];

// LogX v2 EAR-klasor-son-eki → ortam etiketi varsayilan seed'i (admin ekranindan duzenlenebilir).
const ENV_SUFFIX_SEED = [
  { suffix: '-T', env_label: 'TEST', sort_order: 1 },
  { suffix: '-D', env_label: 'DEV', sort_order: 2 },
  { suffix: '', env_label: 'PROD', sort_order: 3 }
];

async function seedEnvSuffixMap(pool) {
  for (const row of ENV_SUFFIX_SEED) {
    try {
      const exists = await pool
        .request()
        .input('suffix', row.suffix)
        .query(`SELECT 1 FROM logx_env_suffix_map WHERE suffix = @suffix`);
      if (exists.recordset.length) {
        continue;
      }
      await pool
        .request()
        .input('suffix', row.suffix)
        .input('env_label', row.env_label)
        .input('sort_order', row.sort_order).query(`
          INSERT INTO logx_env_suffix_map (suffix, env_label, sort_order)
          VALUES (@suffix, @env_label, @sort_order)
        `);
      console.log(`[DB] Ortam son-eki eslemesi eklendi: '${row.suffix}' -> ${row.env_label}`);
    } catch (err) {
      console.warn(`[DB] Ortam son-eki eslemesi eklenemedi ('${row.suffix}'):`, err.message);
    }
  }
}

// page_visibility varsayilan seed'i — server/auth/index.cjs'teki DEFAULT_VISIBILITY ile
// AYNI degerler (o dosya DB bosken/erisilemezken fallback olarak kendi kopyasini kullanir;
// burada yalnizca ilk kurulumda tabloyu doldurmak icin).
const PAGE_VISIBILITY_SEED = [
  { page_name: 'Dashboard', roles: 'Admin,User' },
  { page_name: 'Envanter', roles: 'Admin' },
  { page_name: 'Denetim', roles: 'Admin' },
  { page_name: 'NginxConsole', roles: 'Admin' },
  { page_name: 'ServerHub', roles: 'Admin' },
  { page_name: 'CryptoHub', roles: 'Admin' },
  { page_name: 'BmwHub', roles: 'Admin' },
  { page_name: 'AppHub', roles: 'Admin,User' },
  { page_name: 'LogX', roles: 'Admin,User' },
  { page_name: 'OpsX', roles: 'Admin,User' },
  { page_name: 'FileX', roles: 'Admin,User' },
  { page_name: 'Telnet', roles: 'Admin,User' },
  { page_name: 'Self Service', roles: 'Admin,User' },
  { page_name: 'Ansible', roles: 'Admin' },
  { page_name: 'Performance', roles: 'Admin,User' },
  { page_name: 'AI Analist', roles: 'Admin,User' },
  { page_name: 'Nöbet', roles: 'Admin,User' },
  { page_name: 'Admin', roles: 'Admin' }
];

async function seedPageVisibility(pool) {
  for (const row of PAGE_VISIBILITY_SEED) {
    try {
      const exists = await pool
        .request()
        .input('page_name', row.page_name)
        .query(`SELECT 1 FROM page_visibility WHERE page_name = @page_name`);
      if (exists.recordset.length) {
        continue;
      }
      await pool
        .request()
        .input('page_name', row.page_name)
        .input('roles', row.roles)
        .query(`INSERT INTO page_visibility (page_name, roles) VALUES (@page_name, @roles)`);
      console.log(`[DB] Sayfa gorunurlugu eklendi: ${row.page_name} -> ${row.roles}`);
    } catch (err) {
      console.warn(`[DB] Sayfa gorunurlugu eklenemedi (${row.page_name}):`, err.message);
    }
  }
}

// ── Dinamik gorunurluk element katalogu seed'i ────────────────────────────────
// Sayfalar mevcut anahtar isimleriyle (frontend canViewPage ile birebir uyumlu) tutulur —
// boylece Faz 1'de frontend bozulmaz. Tab anahtarlari da mevcut "Perf:*" ile ayni. Admin
// sekmeleri ve butonlar yeni semada ("admintab:*", "btn:*"). `roles` verilmisse element
// kisitlidir (default_visible=0 + o roller icin allow); verilmemisse default-open.
const ELEMENT_SEED = [
  // actions.md #19 (Bolum O.2) — ana menu ust-seviye grup basliklari artik burada, DB
  // kaydi olarak. Asagidaki PAGE satirlarinin parent_key'i bu grup anahtarlarina isaret
  // eder (mevcut kurulumlarda parent_key UPDATE'i icin bkz. migratePageParentKeysToNavGroups —
  // idempotent seed INSERT deseni VAR OLAN satirlari GUNCELLEMEZ, bu yuzden ayri bir migration
  // adimi gerekiyor).
  { element_key: 'navgroup:genel', element_type: 'nav_group', label: 'Genel', sort_order: 1 },
  // navgroup:envanter ve navgroup:operasyon (Nobetciler) 2026-11-08'de KALDIRILDI: sayfalari BMW Hub
  // grubunda (kullanici). Mevcut kurulumlar icin moveToBmwHub() tasir ve bos gruplari siler.
  // Nginx Hub kendi basina bir sekme (kullanici, 2026-09-19): Envanter grubundan AYRILDI.
  {
    element_key: 'navgroup:nginxhub',
    element_type: 'nav_group',
    label: 'Nginx Hub',
    sort_order: 3
  },
  // Server Hub (2026-09-21): reboot hazirligi + atil kaynak raporu, kendi grubu (Nginx Hub gibi)
  {
    element_key: 'navgroup:serverhub',
    element_type: 'nav_group',
    label: 'Server Hub',
    sort_order: 3
  },
  // Crypto Hub (2026-09-25): ekibin yonettigi ucuncu parti uygulamalar (Metaco, Wyden)
  {
    element_key: 'navgroup:cryptohub',
    element_type: 'nav_group',
    label: 'Crypto Hub',
    sort_order: 3
  },
  // Application Hub (2026-11-08): uygulama adiyla JBoss / WAS / OpenShift birlesik gorunum
  {
    element_key: 'navgroup:apphub',
    element_type: 'nav_group',
    label: 'Application Hub',
    sort_order: 2
  },
  // BMW Hub (2026-11-08): ekibin acik isleri, yalniz Admin
  {
    element_key: 'navgroup:bmwhub',
    element_type: 'nav_group',
    label: 'BMW Hub',
    sort_order: 3
  },
  // Nginx ARK SPA grubu (navgroup:arkspa; SPA Raporu + Intranet SPA) 2026-12-04'te kaldirildi; mevcut DB
  // kaydini removeRetiredPages siler.
  // SPA Tasima Plani (2026-09-26): EKIPLERE acik, Nginx Hub'in DISINDA duran planlama ekrani
  {
    element_key: 'navgroup:performance',
    element_type: 'nav_group',
    label: 'Performance',
    sort_order: 4
  },
  {
    element_key: 'navgroup:otomasyon',
    element_type: 'nav_group',
    label: 'Self Servis',
    sort_order: 6
  },
  { element_key: 'navgroup:ai', element_type: 'nav_group', label: 'AI Analist', sort_order: 7 },
  { element_key: 'navgroup:admin', element_type: 'nav_group', label: 'Admin', sort_order: 9 },
  // Sayfalar (mevcut PAGE_VISIBILITY_SEED ile ayni roller)
  {
    element_key: 'Dashboard',
    element_type: 'page',
    parent_key: 'navgroup:genel',
    label: 'Dashboard',
    route: '/dashboard',
    sort_order: 1,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'Envanter',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Envanter',
    route: '/envanter',
    sort_order: 2,
    // 2026-11-08: YALNIZ Admin (kullanici: "genel erisime kapat, simdilik sadece Admin'ler").
    roles: ['Admin']
  },
  {
    element_key: 'Denetim',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Middleware İç Denetim',
    route: '/denetim',
    sort_order: 3,
    // 2026-09-17: YALNIZ Admin. Baska kullanici/AD grubuna Admin > "Denetim Erisimi"
    // panelinden sekme sekme acilir (user/group kurallari). Mevcut kurulumlar icin
    // closeDenetimToUsers() tek seferlik kapatir.
    roles: ['Admin']
  },
  {
    // Nginx Hub (2026-09-19): konfigurasyon agaci/icerik/sertifika + push. YALNIZ Admin
    // (push zaten sunucu tarafinda da Admin'e kapali).
    element_key: 'NginxConsole',
    element_type: 'page',
    parent_key: 'navgroup:nginxhub',
    label: 'Nginx Hub',
    route: '/nginx-console',
    sort_order: 1,
    roles: ['Admin']
  },
  {
    // Server Hub (2026-09-21): gunluk tarama raporu (init uyumu, JBoss auto-start/kapali/
    // restart-required, RHA/IHS/Nginx sozdizimi + yuk, bosta IP) + "simdi tara" + "duzelt". YALNIZ Admin.
    element_key: 'ServerHub',
    element_type: 'page',
    parent_key: 'navgroup:serverhub',
    label: 'Server Hub',
    route: '/server-hub',
    sort_order: 1,
    roles: ['Admin']
  },
  {
    // Server Hub > Toplu Auto-Start (2026-11-14): sekme gorunurluk anahtari, varsayilan KAPALI. Admin her
    // zaman gorur (visibility.cjs); uclar zaten yalniz Admin (server-hub router'i), bu yuzden ayri bir Admin
    // erisim paneli EKLENMEDI: anahtar baskasina acilsa bile veri donmez.
    element_key: 'tab:serverhub:topluautostart',
    element_type: 'tab',
    parent_key: 'ServerHub',
    label: 'Toplu Auto-Start',
    sort_order: 30,
    default_visible: 0
  },
  {
    // Server Hub > Toplu Restart (2026-11-14, JVM_PARAM_FARKI): Toplu Auto-Start ile ayni desen - sekme anahtari
    // varsayilan KAPALI, Admin her zaman gorur, uclar yalniz Admin (server-hub router'i).
    element_key: 'tab:serverhub:toplurestart',
    element_type: 'tab',
    parent_key: 'ServerHub',
    label: 'Toplu Restart',
    sort_order: 31,
    default_visible: 0
  },
  {
    // Server Hub > EAR Temizligi (2026-11-16, ear-temizlik.cjs): Toplu Auto-Start ile ayni desen - sekme anahtari
    // varsayilan KAPALI, Admin her zaman gorur, uclar yalniz Admin (server-hub router'i).
    element_key: 'tab:serverhub:eartemizlik',
    element_type: 'tab',
    parent_key: 'ServerHub',
    label: 'EAR Temizliği',
    sort_order: 32,
    default_visible: 0
  },
  {
    // Server Hub > Kopya Durumu (2026-11-14, kopya-durumu.cjs): salt okunur kopya grubu ozeti ("calisan x / y").
    // Bulgular sekmesi gibi varsayilan ACIK (Bulgular'in ayri anahtari yok: ServerHub sayfasini goren gorur);
    // anahtar yalniz Admin'in sekmeyi gizleyebilmesi icin. Uc zaten yalniz Admin (server-hub router'i).
    element_key: 'tab:serverhub:kopyadurumu',
    element_type: 'tab',
    parent_key: 'ServerHub',
    label: 'Kopya Durumu',
    sort_order: 29,
    default_visible: 1
  },
  {
    // Crypto Hub (2026-09-25): Metaco + Wyden icin ortam secimi -> durum ve surumler
    // (faz 1 salt okunur). Prod islemleri sonraki fazlarda OCO + Smart onayina baglanacak.
    element_key: 'CryptoHub',
    element_type: 'page',
    parent_key: 'navgroup:cryptohub',
    label: 'Crypto Hub',
    route: '/crypto-hub',
    sort_order: 1,
    roles: ['Admin']
    // SIKI DEGIL (2026-10-01, kullanici: "Adminler default olarak her seyi gorebilir ve
    // her seyi yapabiliyor olsun"). Sayfa yine HERKESE KAPALI - `roles: ['Admin']`
    // default_visible=0 yaziyor, yani acik kurali olmayan normal kullanici goremez.
    // Degisen tek sey: yoneticiler kapida kalmiyor.
  },
  {
    // Application Hub (2026-11-08). Kullanici: "baglanan kisi sadece uygulamasinin ismini yazip
    // bu uygulamaya dair her sey gozuksun". 2026-12-16'dan beri herkese acik (Admin + User; kurulu
    // ortamlar icin migration openAppHubToUsers).
    element_key: 'AppHub',
    element_type: 'page',
    parent_key: 'navgroup:apphub',
    label: 'Application Hub',
    route: '/application-hub',
    sort_order: 1,
    roles: ['Admin', 'User']
  },
  {
    // BMW Hub (2026-11-08): acik isler / otomasyon talepleri. Kullanici: "sadece adminlerin
    // goruntuleyebilecegi bir sayfa olsun". Sunucu ayrica her uca Admin kapisi koyar: bir
    // gorunurluk kurali sayfayi baskasina acsa bile veri yalniz Admin'e doner.
    element_key: 'BmwHub',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Açık İşler',
    route: '/bmw-hub',
    sort_order: 1,
    roles: ['Admin']
  },
  {
    // REBOOT KONTROLU / RETIREMENT (kullanici, 2026-11-13: "Reboot Kontrolu ile Retirement'i Acik Islerin icine
    // koydun, BMW Hub'a eklemeni istemistim"): 2026-11-11'den beri BMW Hub sayfasinda (Acik Isler) sekmeydi; sol
    // menude AYRI sayfa, Acik Isler'in hemen altinda. Kitle DEGISMEZ: sekmeyi BmwHub (roles Admin) goren goruyordu,
    // uclar da yalniz Admin (+ ServerHub gorunurlugu; yeni anahtar ek-sayfa-kapisi ile EK olarak gecer). Mevcut
    // kurulumda sirayi placeBmwHubFlowPages() duzeltir (seed yalniz eksik satiri ekler).
    element_key: 'RebootKontrolu',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Reboot Kontrolü',
    route: '/reboot-kontrolu',
    sort_order: 2,
    roles: ['Admin']
  },
  {
    element_key: 'Retirement',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Retirement',
    route: '/retirement',
    sort_order: 3,
    roles: ['Admin']
  },
  // CRYPTO HUB UYGULAMA AYRIMI (kullanici, 2026-10-01): "Metaco ve Wyden tarafini farkli
  // ekiplere gosterecegiz." Sayfanin TAMAMI yerine uygulama bazinda yetki verilir; bu
  // ogeler Admin > Crypto Hub Erisimi panelinden yonetilir.
  //
  // SIKI: sayfanin kendisi gibi bunlar da acik kural olmadan KAPALI. Aksi halde sayfaya
  // erisen herkes her iki uygulamayi da gorurdu - ayrimin anlami kalmazdi.
  {
    element_key: 'cryptohub:app:metaco',
    element_type: 'feature',
    parent_key: 'CryptoHub',
    label: 'Crypto Hub — Metaco',
    sort_order: 1,
    // default_visible=0 YETER: acik kurali olmayan normal kullanici goremez. `strict`
    // KULLANILMIYOR cunku o, yoneticileri de disarida birakirdi (2026-10-01 karari).
    default_visible: 0
  },
  {
    element_key: 'cryptohub:app:wyden',
    element_type: 'feature',
    parent_key: 'CryptoHub',
    label: 'Crypto Hub — Wyden',
    sort_order: 2,
    // default_visible=0 YETER: acik kurali olmayan normal kullanici goremez. `strict`
    // KULLANILMIYOR cunku o, yoneticileri de disarida birakirdi (2026-10-01 karari).
    default_visible: 0
  },
  {
    // INDEXER / NODE DEGISIKLIGI TALEBI (kullanici karari D5, 2026-11-02: "yalniz yetkisi olan
    // kullanicilar"). Talep acmanin TEK kapisi; tek basina Crypto Hub'da yalniz Indexer / Node
    // sekmesini gosterir (app:metaco tek basina talep actirmaz). Metaco ogeleri gibi
    // default_visible=0, `strict` YOK (2026-10-01: yoneticiler her seyi yapabilir; Smart onayi
    // yine zorunlu, atlama yok).
    element_key: 'cryptohub:node:degistir',
    element_type: 'feature',
    parent_key: 'CryptoHub',
    label: 'Crypto Hub — Indexer / Node değişikliği talebi',
    sort_order: 3,
    default_visible: 0
  },
  {
    // PROD SALT GORUNTULEME (kullanici, 2026-12-10: "production'i yalniz goruntuleme modunda;
    // en kisitli izin"). Tek basina Metaco production ortamlarinda YALNIZ Indexer / Node okumasini
    // acar (maskeli, denetimli); talep, /ops ve test ortamlari kapali kalir. default_visible=0.
    element_key: 'cryptohub:prod:goruntule',
    element_type: 'feature',
    parent_key: 'CryptoHub',
    label: 'Crypto Hub — Production görüntüleme (salt okunur)',
    sort_order: 4,
    default_visible: 0
  },
  {
    // OCO TAKVIMI (kullanici, 2026-09-28): "ekibime ait production operational change
    // order'lari ... solda bir sekme olustur ve kronolojik listele". SALT OKUNUR bir
    // liste; OCO acmaz/kapatmaz. Ekip disina kapali degil - roller Admin+User, cunku
    // takvimi gormek bir yetki degil, koordinasyon ihtiyacidir.
    element_key: 'OcoTakvimi',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'OCO Takvimi',
    route: '/oco-takvimi',
    sort_order: 5,
    roles: ['Admin', 'User']
  },
  {
    // BMW HUB MENUSU (kullanici, 2026-11-13: "IP Sorgu / OCP Uygulama Sorgu buraya gelmiyor"): onceki gun BMW Hub
    // sayfasinda sekmeydi; sol menude AYRI sayfa. Salt okunur sorgular, Otomasyon'daki gibi Admin + User.
    element_key: 'IpSorgu',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'IP/Sunucu Sorgu',
    route: '/ip-sorgu',
    sort_order: 6,
    roles: ['Admin', 'User']
  },
  {
    // URUN SORGU (kullanici, 2026-12-07): sunucu / IP listesinde her sunucudaki urunler (dbo.Inventory). IP/Sunucu
    // Sorgu ile ayni salt okunur sorgu ailesi, ayni kitle (Admin + User). Mevcut kurulumda IP/Sunucu Sorgu'nun
    // hemen altina placeUrunSorgu() yerlestirir (seed yalniz eksik satiri ekler).
    element_key: 'UrunSorgu',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Ürün Sorgu',
    route: '/urun-sorgu',
    sort_order: 7,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'OcpSorgu',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'OCP Uygulama Sorgu',
    route: '/ocp-sorgu',
    sort_order: 8,
    roles: ['Admin', 'User']
  },
  {
    // YUK TESTI (kullanici, 2026-11-13: "Yuk Testi ozelligini de BMW Hub altina koyalim"): Nginx Hub sekmesinden
    // tasindi. Eski sekme varsayilan KAPALI idi; sayfa da yalniz Admin (baslatma zaten yalniz Admin).
    element_key: 'YukTesti',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Yük Testi',
    route: '/yuk-testi',
    sort_order: 9,
    roles: ['Admin']
  },
  {
    element_key: 'LogX',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'LogX',
    route: '/logx',
    sort_order: 7,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'OpsX',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'OpsX',
    route: '/opsx',
    sort_order: 8,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'FileX',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'FileX',
    route: '/filex',
    sort_order: 8,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'Telnet',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'Telnet',
    route: '/telnet',
    sort_order: 9,
    roles: ['Admin', 'User']
  },
  // OpsX/LogX ile AYNI varsayilan (kullanici karari): Admin + User, varsayilan ACIK.
  // Kisitlama kaynak bazinda yapilir (namespace/uygulama), sayfa bazinda degil.
  {
    element_key: 'ScaleX',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'ScaleX',
    route: '/scalex',
    sort_order: 10,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'Self Service',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'Otomasyon',
    route: '/self-service',
    sort_order: 5,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'Ansible',
    element_type: 'page',
    parent_key: 'navgroup:otomasyon',
    label: 'Ansible',
    route: '/ansible',
    sort_order: 6,
    roles: ['Admin']
  },
  {
    element_key: 'Performance',
    element_type: 'page',
    parent_key: 'navgroup:performance',
    label: 'Performance',
    route: '/performance',
    sort_order: 7,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'AI Analist',
    element_type: 'page',
    parent_key: 'navgroup:ai',
    label: 'AI Analist',
    route: '/ai-analyst',
    sort_order: 8,
    roles: ['Admin', 'User']
  },
  {
    element_key: 'Nöbet',
    element_type: 'page',
    parent_key: 'navgroup:bmwhub',
    label: 'Nöbet',
    route: '/duty-roster',
    sort_order: 4,
    roles: ['Admin', 'User']
  },
  // 'navgroup:kaynaklar' + 'Linkler' seed'leri 2026-09-19'da KALDIRILDI (menuden cikti);
  // mevcut kurulumlarda kayitlari removeKaynaklarNavGroup() her aciliste temizler.
  {
    element_key: 'Admin',
    element_type: 'page',
    parent_key: 'navgroup:admin',
    label: 'Admin',
    route: '/admin',
    sort_order: 11,
    roles: ['Admin']
  },
  // Performance alt-tab'lari (bugun default-open — koru)
  {
    element_key: 'Perf:problems',
    element_type: 'tab',
    parent_key: 'Performance',
    label: 'Problems',
    sort_order: 1,
    default_visible: 1
  },
  {
    element_key: 'Perf:events',
    element_type: 'tab',
    parent_key: 'Performance',
    label: 'Events',
    sort_order: 2,
    default_visible: 1
  },
  {
    element_key: 'Perf:entities',
    element_type: 'tab',
    parent_key: 'Performance',
    label: 'Entities',
    sort_order: 3,
    default_visible: 1
  },
  {
    element_key: 'Perf:metrics',
    element_type: 'tab',
    parent_key: 'Performance',
    label: 'Metrics',
    sort_order: 4,
    default_visible: 1
  },
  {
    element_key: 'Perf:instana',
    element_type: 'tab',
    parent_key: 'Performance',
    label: 'Instana',
    sort_order: 5,
    default_visible: 1
  },
  {
    element_key: 'Perf:splunk',
    element_type: 'tab',
    parent_key: 'Performance',
    label: 'Splunk',
    sort_order: 6,
    default_visible: 1
  },
  // Admin sekmeleri (yeni sema; Admin zaten hepsini gorur — default-open yeterli)
  // ORTAK SEKME: cluster / vault / bastion / kisitlama tablolari LogX'e ozel degil,
  // LogX + OpsX + Telnet + ScaleX tarafindan PAYLASILIYOR. Anahtar (`logxv2`)
  // BILEREK korunuyor — kayitli gorunurluk kurallari ve sekme sirasi bozulmasin.
  {
    element_key: 'admintab:logxv2',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'OCP Yapılandırma',
    sort_order: 1,
    default_visible: 1
  },
  {
    // 2026-10-02: LogX'e ozgu yonetim ayri sekme (ScaleX Yonetimi gibi).
    element_key: 'admintab:logx',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'LogX Yönetimi',
    sort_order: 2,
    default_visible: 1
  },
  {
    element_key: 'admintab:scalex',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'ScaleX Yönetimi',
    sort_order: 2,
    default_visible: 1
  },
  {
    element_key: 'admintab:audit',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Denetim Kaydı',
    sort_order: 3,
    default_visible: 1
  },
  // Bu dordu `AdminPage`te VARDI ama seed'de YOKTU: sekmeler goruntyor ama Sayfa
  // Erisimi ekranindan YONETILEMIYORDU (kayitsiz anahtar varsayilan-gorunur sayilir).
  {
    element_key: 'admintab:smarttickets',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Smart Talepleri',
    sort_order: 4,
    default_visible: 1
  },

  {
    element_key: 'admintab:dbbackup',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'DB Yedekleme',
    sort_order: 12,
    default_visible: 1
  },

  {
    element_key: 'admintab:ansible',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Ansible Info',
    sort_order: 6,
    default_visible: 1
  },
  {
    element_key: 'admintab:playbooks',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Playbook Kayıtları',
    sort_order: 7,
    default_visible: 1
  },
  {
    element_key: 'admintab:sstasima',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Self Servis Taşıma',
    sort_order: 7,
    default_visible: 1
  },
  {
    // Veri Isleri (2026-12-09): ekranlarin verisini yazan AWX isleri, tazelik ve "Simdi calistir".
    element_key: 'admintab:veriisleri',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Veri İşleri',
    sort_order: 7,
    default_visible: 1
  },
  {
    element_key: 'admintab:system',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Sistem',
    sort_order: 8,
    default_visible: 1
  },
  {
    element_key: 'admintab:users',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Kullanıcılar',
    sort_order: 9,
    default_visible: 1
  },
  {
    element_key: 'admintab:visibility',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Sayfa Erişimi',
    sort_order: 10,
    default_visible: 1
  },
  {
    element_key: 'admintab:inventoryvis',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Envanter Görünürlüğü',
    sort_order: 11,
    default_visible: 1
  },
  {
    // Denetim Erisimi (2026-09-17): Denetim sekmelerini kullanici / AD grubuna acan panel.
    element_key: 'admintab:denetimaccess',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Denetim Erişimi',
    sort_order: 11,
    default_visible: 1
  },
  {
    // Nginx Hub Erisimi (2026-09-23): Nginx Hub sekmelerini kullanici / AD grubu bazinda
    // SINIRLAYAN panel (sekmeler varsayilan acik oldugu icin secilmeyene deny yazilir).
    element_key: 'admintab:nginxaccess',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Nginx Hub Erişimi',
    sort_order: 11,
    default_visible: 1
  },
  {
    // Elle girilmis (envanterde olmayan) adlarin takip ekrani. Kayitsiz birakilirsa
    // sekme "varsayilan gorunur" olur ve Sayfa Erisimi'nden YONETILEMEZ.
    element_key: 'admintab:cryptoaccess',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Crypto Hub Erişimi',
    sort_order: 12,
    default_visible: 1
  },

  {
    // Kurum Ayari (2026-11-27): KURUM_AYAR_DOSYASI'ni Portal'dan duzenleme (yalniz Admin).
    element_key: 'admintab:kurumayari',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Kurum Ayarı',
    sort_order: 13,
    default_visible: 1
  },
  {
    element_key: 'admintab:branding',
    element_type: 'admin_tab',
    parent_key: 'Admin',
    label: 'Logo',
    sort_order: 13,
    default_visible: 1
  },
  // AI-tetiklemeli altyapi launch kill-switch'i (guvenlik-hassas). Kapatinca AI, altyapi
  // job'i baslatamaz (bkz. server/ai-analyst/portal-tools.cjs feature:ai_infra_launch).
  {
    element_key: 'feature:ai_infra_launch',
    element_type: 'feature',
    parent_key: 'AI Analist',
    label: 'AI → Altyapı Job Başlatma',
    sort_order: 1,
    default_visible: 1
  },
  // Denetim sekmeleri (2026-09-17): varsayilan KAPALI; Admin > "Denetim Erisimi" paneli
  // kullanici/AD grubu bazinda acar. Sayfa (parent) gorunmuyorsa kaskadla sekme de gorunmez.
  // Anahtarlar DenetimPage sekme id'leriyle birebir (tab:denetim:<id>).
  // nginx / nginxapi / nginxenv / nginxaudit 2026-09-22'de Nginx Hub'a tasindi (Admin);
  // eski satirlar removeMovedDenetimTabs ile silinir.
  {
    element_key: 'tab:denetim:ocp',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'OpenShift',
    sort_order: 5,
    default_visible: 0
  },
  {
    // OpenShift Route (2026-10-14): OpenShift sekmesinin aynisi, kaynak route envanteri
    element_key: 'tab:denetim:ocproute',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'OpenShift Route',
    sort_order: 5,
    default_visible: 0
  },
  {
    element_key: 'tab:denetim:init',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Init Script',
    sort_order: 6,
    default_visible: 0
  },
  {
    // Deployment Scripts (2026-09-18): /vhosting[8]/HYSUXSCRIPTS/*.sh sha512 sapmasi
    element_key: 'tab:denetim:deploy',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Deployment Scripts',
    sort_order: 6,
    default_visible: 0
  },
  {
    // Route Trafigi (2026-09-21): OpenShift route basina istek - yasiyor mu / atil mi / emekli mi
    element_key: 'tab:denetim:routetraffic',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Route Trafiği',
    sort_order: 7,
    default_visible: 0
  },
  {
    element_key: 'tab:denetim:envanter',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Envanter',
    sort_order: 7,
    default_visible: 0
  },
  {
    element_key: 'tab:denetim:degisim',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Envanter Değişim',
    sort_order: 8,
    default_visible: 0
  },
  {
    element_key: 'tab:denetim:appenvs',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'JBoss/WAS',
    sort_order: 9,
    default_visible: 0
  },
  {
    element_key: 'tab:denetim:webapp',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Web-App',
    sort_order: 10,
    default_visible: 0
  },
  {
    // Veri Katalogu (2026-11-13): Portal DB + TBMWANS tablolari kim yaziyor/okuyor, ne icin
    element_key: 'tab:denetim:katalog',
    element_type: 'tab',
    parent_key: 'Denetim',
    label: 'Veri Kataloğu',
    sort_order: 11,
    default_visible: 0
  },
  // Nginx Hub sekmeleri (2026-09-23): varsayilan KAPALI (kullanici karari). Sayfa zaten
  // yalniz Admin; baska bir kullaniciya/AD grubuna Admin > "Nginx Hub Erisimi" panelinden
  // sayfa + SECILEN sekmeler acilir. Denetim ile ayni model.
  // NOT: bu varsayilan onceki turda 1'di; mevcut kurulumlarda sayfaya erisimi olan
  // principal'larin bos ekran gormemesi icin tek seferlik migration tum sekmeleri onlara
  // acar (grantNginxTabsToExistingPrincipals).
  {
    element_key: 'tab:nginx:dashboard',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Dashboard',
    sort_order: 20,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:instances',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Instances',
    sort_order: 21,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:config',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Konfigürasyon',
    sort_order: 22,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:changes',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Değişiklikler',
    sort_order: 23,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:certs',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Sertifikalar',
    sort_order: 24,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:orphans',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Kullanılmayan',
    sort_order: 25,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:drift',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Tutarlılık',
    sort_order: 26,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:cis',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'CIS',
    sort_order: 27,
    default_visible: 0
  },
  {
    // Rate Limit (2026-09-26, kullanici: "tum Nginx sunucularinin rate limitlerini ayri
    // bir sekmede gorup raporu indirebilmek istiyorum").
    element_key: 'tab:nginx:ratelimit',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Rate Limit',
    sort_order: 28,
    default_visible: 0
  },
  {
    // RP Secimi (2026-10-05, kullanici: "hangi sunucuya deployment yapacagini bilmiyor, hangi
    // sunucuda Nginx konfigurasyonlarinin yapilacagini bilmiyor"). Salt okunur sihirbaz.
    element_key: 'tab:nginx:rvpsecim',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'RP Secimi',
    sort_order: 29,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:spa',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'SPA',
    sort_order: 28,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:spadiscovery',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Gerçek SPA Keşfi',
    sort_order: 29,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:api',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'API Envanteri',
    sort_order: 29,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:envanter',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Envanter',
    sort_order: 30,
    default_visible: 0
  },
  {
    element_key: 'tab:nginx:audit',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Audit',
    sort_order: 31,
    default_visible: 0
  },
  {
    // Yuk Testi (2026-10-27): k6 ile non-prod nginx yuk testi + sonuclar. Varsayilan KAPALI;
    // panelden acilan Admin olmayan kullanici yalniz sonuclari okur (baslatma Admin'de).
    element_key: 'tab:nginx:yuktesti',
    element_type: 'tab',
    parent_key: 'NginxConsole',
    label: 'Yük Testi',
    sort_order: 32,
    default_visible: 0
  }
];

const NGINX_TAB_KEYS_SEED = [
  'dashboard',
  'instances',
  'config',
  'changes',
  'certs',
  'orphans',
  'drift',
  'cis',
  'spa',
  'api',
  'envanter',
  'audit',
  'ratelimit',
  'rvpsecim',
  'yuktesti'
];

// Application Hub herkese acik (2026-12-16, kullanici karari). Seed yalniz YENI satir yazar; kurulu
// ortamlarda AppHub yalniz Admin rol kuraliyla kalirdi. Tek seferlik, isaretli: User rol kurali eklenir
// (zaten varsa dokunulmaz) ve legacy page_visibility satiri senkronlanir. Sonradan Admin ekranindan
// yapilan daraltma, isaret yazildigi icin bir daha ezilmez.
async function openAppHubToUsers(pool) {
  const MARK = 'migration:apphub-herkese-acik-2026-12-16';
  try {
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (done.recordset.length) {
      return;
    }
    const var_ = await pool
      .request()
      .query(
        `SELECT 1 FROM portal_element_visibility WHERE element_key = 'AppHub' AND principal_type = 'role' AND principal_id = 'User'`
      );
    if (!var_.recordset.length) {
      await pool
        .request()
        .query(
          `INSERT INTO portal_element_visibility (element_key, principal_type, principal_id, allow) VALUES ('AppHub', 'role', 'User', 1)`
        );
    }
    await pool
      .request()
      .query(`UPDATE page_visibility SET roles = 'Admin,User' WHERE page_name = 'AppHub'`);
    await pool
      .request()
      .input('n', MARK)
      .input('d', JSON.stringify({ at: new Date().toISOString() }))
      .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, @d)`);
    console.log('[DB] Application Hub herkese acildi (migration isaretlendi).');
  } catch (err) {
    console.warn('[DB] apphub-herkese-acik migration uygulanamadi:', err.message);
  }
}

async function seedPortalElements(pool) {
  // 1) Element satirlari — idempotent
  for (const el of ELEMENT_SEED) {
    try {
      const exists = await pool
        .request()
        .input('k', el.element_key)
        .query(`SELECT 1 FROM portal_elements WHERE element_key = @k`);
      if (exists.recordset.length) {
        continue;
      }
      const restricted = Array.isArray(el.roles);
      let elVis = 1;
      if (el.default_visible != null) {
        elVis = el.default_visible ? 1 : 0;
      }
      const defaultVisible = restricted ? 0 : elVis;
      await pool
        .request()
        .input('k', el.element_key)
        .input('t', el.element_type)
        .input('p', el.parent_key || null)
        .input('l', el.label || null)
        .input('r', el.route || null)
        .input('o', el.sort_order || 0)
        .input('dv', defaultVisible)
        // metadata: siki ogeler icin {"strict":true} - admin muafiyeti DE gecerli olmaz
        // (bkz. auth/visibility.cjs decide()).
        .input('md', el.metadata ? JSON.stringify(el.metadata) : null)
        .query(`INSERT INTO portal_elements (element_key, element_type, parent_key, label, route, sort_order, enabled, default_visible, metadata)
                VALUES (@k, @t, @p, @l, @r, @o, 1, @dv, @md)`);
    } catch (err) {
      console.warn(`[DB] portal_elements seed eklenemedi (${el.element_key}):`, err.message);
    }
  }
  // 2026-09-17: Denetim sayfasi HERKESE KAPATILDI (yalniz Admin). Seed yalniz eksik
  // kaydi ekledigi icin mevcut kurulumlarda role=User allow kurali ve default_visible=1
  // kalirdi; asagidaki tek seferlik migration (isaret: portal_config_blobs) bunu kapatir.
  // Admin'in verecegi kullanici/grup grant'lari (Denetim Erisimi paneli) dokunulmaz.
  // CRYPTO HUB SIKILIGI KALDIRILIR (2026-10-01). Kullanici: "adminlerin yetkisi gitti bu
  // sefer. Adminler default olarak her seyi gorebilir."
  //
  // SEED YALNIZ EKSIK KAYDI EKLER (yukarida `continue`), yani seed'deki metadata
  // degisikligi MEVCUT kurulumlara ULASMAZ. Bu migration o uc satirin strict bayragini
  // temizler. Kullanici/grup/e-posta kurallari ve default_visible DOKUNULMAZ - sayfa
  // normal kullaniciya kapali kalir, yalniz yoneticiler kapida kalmaz.
  try {
    const MARK = 'migration:cryptohub-strict-off-2026-10-01';
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (!done.recordset.length) {
      await pool.request().query(
        `UPDATE portal_elements SET metadata = NULL
          WHERE element_key IN ('CryptoHub', 'cryptohub:app:metaco', 'cryptohub:app:wyden')`
      );
      await pool
        .request()
        .input('n', MARK)
        .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, '{"done":true}')`);
      console.log('[DB] Crypto Hub sikiligi kaldirildi (admin muafiyeti geri geldi).');
    }
  } catch (err) {
    console.warn('[DB] cryptohub-strict-off migration:', err.message);
  }

  try {
    const MARK = 'migration:denetim-admin-only-2026-09-17';
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (!done.recordset.length) {
      await pool
        .request()
        .query(`UPDATE portal_elements SET default_visible = 0 WHERE element_key = 'Denetim'`);
      await pool
        .request()
        .query(
          `DELETE FROM portal_element_visibility WHERE element_key = 'Denetim' AND principal_type = 'role' AND principal_id = 'User'`
        );
      await pool
        .request()
        .input('n', MARK)
        .input('d', JSON.stringify({ at: new Date().toISOString() }))
        .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, @d)`);
      console.log('[DB] Denetim sayfasi yalniz Admin olarak kapatildi (migration isaretlendi).');
    }
  } catch (err) {
    console.warn('[DB] Denetim admin-only migration uygulanamadi:', err.message);
  }

  // 2026-09-23: Nginx Hub sekmeleri varsayilan KAPALI'ya cevrildi. Bu degisiklik, sayfaya
  // zaten erisimi olan (user/group allow kurali yazilmis) kisileri bos ekranda birakabilirdi;
  // tek seferlik migration onlara TUM sekmeleri acar. Admin'in sonradan yaptigi sinirlamalar
  // etkilenmez (migration yalnizca bir kez kosar).
  try {
    const MARK = 'migration:nginx-hub-tabs-default-closed-2026-09-23';
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (!done.recordset.length) {
      const holders = await pool.request().query(
        `SELECT principal_type, principal_id FROM portal_element_visibility
          WHERE element_key = 'NginxConsole' AND allow = 1 AND principal_type IN ('user', 'group')`
      );
      for (const row of holders.recordset || []) {
        for (const tab of NGINX_TAB_KEYS_SEED) {
          try {
            await pool
              .request()
              .input('k', 'tab:nginx:' + tab)
              .input('pt', row.principal_type)
              .input('pi', row.principal_id)
              .query(`IF NOT EXISTS (SELECT 1 FROM portal_element_visibility WHERE element_key = @k AND principal_type = @pt AND principal_id = @pi)
                      INSERT INTO portal_element_visibility (element_key, principal_type, principal_id, allow) VALUES (@k, @pt, @pi, 1)`);
          } catch (e) {
            console.warn('[DB] nginx sekme grant eklenemedi:', row.principal_id, tab, e.message);
          }
        }
      }
      await pool
        .request()
        .input('n', MARK)
        .input(
          'd',
          JSON.stringify({
            at: new Date().toISOString(),
            principals: (holders.recordset || []).length
          })
        )
        .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, @d)`);
      console.log(
        `[DB] Nginx Hub sekmeleri varsayilan kapaliya alindi; mevcut ${(holders.recordset || []).length} erisim sahibine tum sekmeler acildi.`
      );
    }
  } catch (err) {
    console.warn('[DB] Nginx Hub sekme migration uygulanamadi:', err.message);
  }

  // 2026-09-19: Nginx Hub Envanter grubundan kendi grubuna tasindi. Seed var olan satiri
  // guncellemez; yalniz hala eski grupta duran kayit tasinir (admin baska yere koyduysa dokunulmaz).
  try {
    await pool
      .request()
      .query(
        `UPDATE portal_elements SET parent_key = 'navgroup:nginxhub' WHERE element_key = 'NginxConsole' AND parent_key = 'navgroup:envanter'`
      );
  } catch (err) {
    console.warn('[DB] Nginx Hub nav grubu guncellenemedi:', err.message);
  }

  // 2026-08-25: sayfa adi "Denetim" -> "Middleware Ic Denetim". ELEMENT_SEED yalnizca
  // EKSIK kaydi ekler (yukarida "if (exists) continue"), bu yuzden mevcut kurulumlarda
  // etiket eski halinde kalirdi. Asagidaki guncelleme YALNIZCA etiket hala eski
  // varsayilan ise calisir - admin elle baska bir ad verdiyse ona DOKUNMAZ.
  try {
    await pool.request().query(
      `UPDATE portal_elements SET label = N'Middleware İç Denetim'
        WHERE element_key = 'Denetim' AND label = N'Denetim'`
    );
  } catch (err) {
    console.warn('[DB] Denetim etiketi guncellenemedi:', err.message);
  }

  // 2) Gorunurluk kurallari — ELEMENT BAZINDA idempotent ("bu elementin HIC kurali yoksa ekle").
  //
  // ESKIDEN "tablo TAMAMEN bossa" idi ve bu, YENI EKLENEN her sayfayi URETIMDE gorunmez
  // birakiyordu: `roles` tasiyan bir element `default_visible = 0` ile eklenir ve
  // gorunurlugunu YALNIZCA bu tablodaki satirlardan alir. Mevcut bir kurulumda tablo
  // dolu oldugu icin blok bastan donuyor, satirlar hic yazilmiyor ve sayfa `User`
  // rolune ACILMIYORDU. Ilk kurulumda dogru calistigi icin de fark edilmiyordu.
  //
  // Element bazina inmek admin duzenlemelerini KORUR: bir elementin en az bir kurali
  // varsa ona DOKUNULMAZ. Yalnizca hic kurali olmayan (= hic seed edilmemis) elementler
  // varsayilanlarini alir.
  try {
    const existing = await pool
      .request()
      .query(`SELECT DISTINCT element_key FROM portal_element_visibility`);
    const hasRules = new Set(existing.recordset.map((r) => r.element_key));
    const pv = await pool.request().query(`SELECT page_name, roles FROM page_visibility`);
    const pvMap = {};
    for (const r of pv.recordset) {
      pvMap[r.page_name] = String(r.roles)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    const seeded = [];
    for (const el of ELEMENT_SEED) {
      if (!Array.isArray(el.roles)) {
        continue;
        // yalnizca kisitli elementler rol kurali alir
      }
      if (hasRules.has(el.element_key)) {
        continue;
        // admin duzenlemesi olabilir — DOKUNMA
      }
      const roles = pvMap[el.element_key] || el.roles;
      for (const role of roles) {
        await pool
          .request()
          .input('k', el.element_key)
          .input('pt', 'role')
          .input('pid', role)
          .input('a', 1)
          .query(`INSERT INTO portal_element_visibility (element_key, principal_type, principal_id, allow)
                  VALUES (@k, @pt, @pid, @a)`);
      }
      seeded.push(el.element_key);
    }
    if (seeded.length) {
      console.log(`[DB] portal_element_visibility seed edildi: ${seeded.join(', ')}`);
    }
  } catch (err) {
    console.warn('[DB] portal_element_visibility seed hata:', err.message);
  }
}

// ── Playbook registry seed — idempotent ("yoksa ekle") ────────────────────────
// awx_template_id her zaman NULL baslar; admin ekranindan veya ilgili env_var_name
// (.env) ile doldurulur — ikisi de desteklenir (bkz. getEffectiveTemplateId).
const NGINX_CONFIG_AUDIT_ACIKLAMA =
  'bmw_nginx/nginx_config_audit/nginx_config_audit.yml - SPA/proxy tanimlarini tarar, dbo.Nginx_Config_Audit tablolarina yazar. Gunluk zamanlayin. Survey: tbmwans_pwd credential.';
const PLAYBOOK_REGISTRY_SEED = [
  {
    key_name: 'jvm_heap_status',
    display_name: 'JVM Heap/GC Durumu',
    category: 'jvm',
    handler: 'host_target',
    description:
      'JBoss/WildFly/EAP JVM prosesinin heap/GC istatistiklerini ve başlangıç bayraklarını (jstat/jmap, salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/jvm_heap_status.yml',
    env_var_name: 'AWX_JVM_HEAP_TEMPLATE_ID'
  },
  {
    key_name: 'ocp_pod_status',
    display_name: 'OpenShift Pod Durumu',
    category: 'openshift',
    handler: 'ocp_cluster',
    description:
      "Kayıtlı bir OpenShift cluster'ının pod/node/cluster-operator durumunu (oc get, salt-okunur) getirir.",
    playbook_path: 'server/ansible/playbooks/ocp_pod_status.yml',
    env_var_name: 'AWX_OCP_POD_STATUS_TEMPLATE_ID'
  },
  {
    key_name: 'network_connectivity_check',
    display_name: 'Network Bağlantı Durumu',
    category: 'network',
    handler: 'host_target',
    description: 'Ağ arayüzleri, route, DNS çözümleme ve dinleyen portları (salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/network_connectivity_check.yml',
    env_var_name: 'AWX_NETWORK_CHECK_TEMPLATE_ID'
  },
  {
    key_name: 'disk_usage_status',
    display_name: 'Disk Kullanım Durumu',
    category: 'system',
    handler: 'host_target',
    description: 'Disk/inode kullanımı ve en büyük dizinleri (salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/disk_usage_status.yml',
    env_var_name: 'AWX_DISK_USAGE_TEMPLATE_ID'
  },
  {
    key_name: 'system_health_overview',
    display_name: 'Sistem Sağlığı Genel Görünüm',
    category: 'system',
    handler: 'host_target',
    description: 'Uptime, bellek, CPU ve en yoğun prosesleri (salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/system_health_overview.yml',
    env_var_name: 'AWX_SYSTEM_HEALTH_TEMPLATE_ID'
  },
  {
    key_name: 'web_server_status',
    display_name: 'Web Sunucu Durumu',
    category: 'network',
    handler: 'host_target',
    description:
      'Nginx/Apache/Tomcat proses ve config durumunu, 80/443 bağlantılarını (salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/web_server_status.yml',
    env_var_name: 'AWX_WEB_SERVER_STATUS_TEMPLATE_ID'
  },
  {
    key_name: 'service_status_check',
    display_name: 'Servis Durumu Kontrolü',
    category: 'system',
    handler: 'host_target',
    description:
      'Yaygın servislerin (nginx/httpd/docker/podman/jbossas/tomcat) durumunu (salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/service_status_check.yml',
    env_var_name: 'AWX_SERVICE_STATUS_TEMPLATE_ID'
  },
  // ── LogX v2 job tipleri — kilitli (admin UI'dan yeni satir olusturulamaz, yalnizca
  // template ID + awx_server_id duzenlenebilir), ocp_pod_status ile ayni "locked" desen.
  {
    key_name: 'logx_legacy_discovery',
    display_name: 'LogX — Legacy Log Keşfi',
    category: 'logx',
    handler: 'legacy_discovery',
    description:
      'Bir uygulamanın /vhosting ve /vhosting8 altındaki log dosyalarını (salt-okunur, find) keşfeder.',
    playbook_path: 'server/ansible/playbooks/bmw_portal/logx/legacy/logx_legacy_discovery.yml',
    env_var_name: 'AWX_LOGX_LEGACY_DISCOVERY_TEMPLATE_ID'
  },
  {
    key_name: 'logx_legacy_transfer',
    display_name: 'LogX — Legacy Log Transferi',
    category: 'logx',
    handler: 'legacy_transfer',
    description:
      "Seçilen log dosyalarını zip'leyip portalın okuyabildiği staging dizinine bırakır.",
    playbook_path: 'server/ansible/playbooks/bmw_portal/logx/legacy/logx_legacy_transfer.yml',
    env_var_name: 'AWX_LOGX_LEGACY_TRANSFER_TEMPLATE_ID'
  },
  {
    key_name: 'logx_ocp_namespace_discovery',
    display_name: 'LogX — OCP Namespace Keşfi',
    category: 'logx',
    handler: 'ocp_namespace_discovery',
    description:
      'Seçilen cluster(lar)da kullanıcının erişebildiği namespace/proje listesini (oc get projects, salt-okunur) getirir.',
    playbook_path: 'server/ansible/playbooks/bmw_portal/logx/ocp/logx_ocp_namespace_discovery.yml',
    env_var_name: 'AWX_LOGX_OCP_NAMESPACE_DISCOVERY_TEMPLATE_ID'
  },
  {
    key_name: 'logx_ocp_app_discovery',
    display_name: 'LogX — OCP Uygulama/Obje Keşfi',
    category: 'logx',
    handler: 'ocp_app_discovery',
    description:
      'Seçilen namespace(ler)de çalışan uygulama ve objeleri (deployment, statefulset, pod, service, route…) salt-okunur listeler; sonuç portalda önbelleğe alınır.',
    playbook_path: 'server/ansible/playbooks/bmw_portal/logx/ocp/logx_ocp_app_discovery.yml',
    env_var_name: 'AWX_LOGX_OCP_APP_DISCOVERY_TEMPLATE_ID'
  },
  {
    key_name: 'logx_ocp_discover_fetch',
    display_name: 'LogX — OCP Pod Log Keşfi+Çekme',
    category: 'logx',
    handler: 'ocp_discover_fetch',
    description:
      "Seçilen cluster(lar)da uygulama adına eşleşen tüm pod'ların loglarını çeker, zip'ler, staging dizinine bırakır.",
    playbook_path: 'server/ansible/playbooks/bmw_portal/logx/ocp/logx_ocp_discover_fetch.yml',
    env_var_name: 'AWX_LOGX_OCP_DISCOVER_FETCH_TEMPLATE_ID'
  },
  // ── OpsX islem tipleri — LogX ile AYNI desen: satirlar seed'den gelir, admin
  // yalnizca awx_template_id + awx_server_id degerlerini duzenler (Admin > Playbook
  // Kayitlari). Template ID bos oldugu surece OpsX ilgili platformda calismaz ve
  // kullaniciya "yonetici tanimlamali" mesaji doner.
  {
    key_name: 'opsx_legacy_operation',
    display_name: 'OpsX — Legacy Uygulama Operasyonu',
    category: 'opsx',
    handler: 'opsx_legacy',
    description:
      'JBoss geleneksel Linux sunucularda uygulama restart/stop/start/thread dump/heap dump islemi.',
    playbook_path: null,
    env_var_name: 'OPSX_LEGACY_TEMPLATE_ID'
  },
  // ── OpsX WAS (WebSphere, 2026-10-02) — JBoss akisindan AYRI iki template. Ikisinde de
  // AWX'e limit GONDERILMEZ (AWX, Limit icin "Prompt on launch" kapaliyken limit'i
  // SESSIZCE yutar); hedef target_host(s) extra_var'i + playbook icinde add_host ile kurulur.
  // playbook_path DOLU: Portal launch'tan once AWX template'inin playbook dosya adini
  // bununla karsilastirir, uyusmazsa 409 (yanlis template'e restart gitmesin).
  {
    key_name: 'opsx_was_discover',
    display_name: 'OpsX — WAS JVM Keşfi (salt okunur)',
    category: 'opsx',
    handler: 'opsx_was_discover',
    description:
      'bmw_portal/opsx_was/opsx_was_discover.yml — target_hosts (virgulle, en cok 10) uzerinde was kullanicisiyla profil/cell/node/server ve durum (ps + serverStatus) okur, hicbir seyi degistirmez; sonuc set_stats opsx_was_discover_result. Erisilemeyen host listeden dusmez (olculemedi). Prompt on launch > Variables ACIK olmali.',
    playbook_path: 'server/ansible/playbooks/bmw_portal/opsx_was/opsx_was_discover.yml',
    env_var_name: 'OPSX_WAS_DISCOVER_TEMPLATE_ID'
  },
  {
    key_name: 'opsx_was_operation',
    display_name: 'OpsX — WAS JVM Restart/Stop/Start',
    category: 'opsx',
    handler: 'opsx_was_operation',
    description:
      'bmw_portal/opsx_was/opsx_was_operation.yml — TEK host + TEK JVM (target_host, was_profile/cell/node/server, operation, consent, confirm_text); was kullanicisiyla stopServer/startServer/serverStatus; sonuc set_stats opsx_was_op_result, FAIL/OLCULEMEDI ise job FAILED. dbo.WASAppsInventory yalniz olculmus running/stopped ile tek satir UPDATE (ORLABT02, tbmwans_pwd credential). Template timeout en cok 30 dk, allow_simultaneous KAPALI (Portal kilidi 60 dk).',
    playbook_path: 'server/ansible/playbooks/bmw_portal/opsx_was/opsx_was_operation.yml',
    env_var_name: 'OPSX_WAS_OPERATION_TEMPLATE_ID'
  },
  {
    key_name: 'opsx_openshift_operation',
    display_name: 'OpsX — Openshift Uygulama Operasyonu',
    category: 'opsx',
    handler: 'opsx_openshift',
    description: 'ARK/Non-ARK container uygulamalarinda restart/stop/start islemi.',
    playbook_path: null,
    env_var_name: 'OPSX_OPENSHIFT_TEMPLATE_ID'
  },
  // ── OpsX Thread/Heap Dump — restart/stop/start'tan AYRI template'ler (dosya
  // staging/indirme gerektirdigi icin mimari olarak farkli, bkz. server/opsx/downloads.cjs).
  {
    key_name: 'opsx_legacy_dump',
    display_name: 'OpsX — Legacy Thread/Heap Dump',
    category: 'opsx',
    handler: 'opsx_legacy_dump',
    description:
      'JBoss7/8 sunucularda jmap/jstack ile heap/thread dump alir, paylasilan staging dizinine birakir.',
    playbook_path: 'server/ansible/playbooks/bmw_portal/opsx_legacy_dump/opsx_legacy_dump.yml',
    env_var_name: 'OPSX_LEGACY_DUMP_TEMPLATE_ID'
  },
  {
    key_name: 'opsx_openshift_dump',
    display_name: 'OpsX — Openshift Thread/Heap Dump',
    category: 'opsx',
    handler: 'opsx_openshift_dump',
    description:
      "Secilen pod'lardan heap/thread dump alir (bmw_portal/opsx_openshift_dump/opsx_openshift_dump.yaml) - dump'lar tek arsivde toplanip portalin staging dizinine birakilir, kullanici portaldan indirir.",
    playbook_path: null,
    env_var_name: 'OPSX_OPENSHIFT_DUMP_TEMPLATE_ID'
  },
  {
    // 2026-09-18: "Calisan podlarimi silmek (restart etmek) istiyorum" - pod kesfinden secilen
    // pod'lari oc delete pod ile siler (bmw_openshift_jobs/pod_restart'in Portal surumu).
    key_name: 'opsx_openshift_pod_delete',
    display_name: 'OpsX — Openshift Pod Silme/Restart',
    category: 'opsx',
    handler: 'opsx_openshift_pod_delete',
    description:
      "Secilen pod'lari siler; OpenShift yeni pod'u ayaga kaldirir (restart). bmw_portal/opsx_openshift_pod_delete/opsx_openshift_pod_delete.yaml - sonuc Portal'a set_stats ile doner, istegi acana e-posta gider.",
    playbook_path: null,
    env_var_name: 'OPSX_OPENSHIFT_POD_DELETE_TEMPLATE_ID'
  },
  {
    // Nginx Hub (2026-09-19): secilen nginx sunucularinin konfigurasyon agaci + dosya
    // icerikleri + sertifikalari (salt okunur) -> /sw/BMW_PORTAL/nginx_console/raw/<HOST>.txt
    key_name: 'nginx_console_fetch',
    display_name: 'Nginx Hub — Dokum (salt okunur)',
    category: 'nginx',
    handler: 'nginx_console_fetch',
    description:
      'bmw_portal/nginx_console/nginx_console_fetch.yml — target_hosts listesindeki sunucularda conf.d/conf agaci, dosya icerikleri ve sertifika bilgileri (www ile) dokulur, ORLABT02 uzerinden /sw/BMW_PORTAL/nginx_console/raw/ altina yazilir. Tum filo 30-40 dk: gece zamanlayin, ekrandan yalniz secili sunucular yenilenir.',
    playbook_path: null,
    env_var_name: 'NGINX_CONSOLE_FETCH_TEMPLATE_ID'
  },
  {
    // Crypto Hub (2026-09-26): ekrandan tetiklenen islemler - pod listesi, log (salt okunur),
    // pod silme, rollout restart ve replika. Kullanici: "LogX/OpsX'e girmeden yapabilsinler."
    key_name: 'crypto_hub_ops',
    display_name: 'Crypto Hub — Islemler (log / pod / rollout / replika)',
    category: 'openshift',
    handler: 'crypto_hub_ops',
    description:
      'bmw_automation_folder/crypto_hub/crypto_hub_ops.yml — crypto_hub_action ile pods|logs|pod_delete|rollout|scale. Hedefler acikca verilir (--all/-l YOK), yazan islemler Portal tarafinda onay penceresinden gecer, sonuc set_stats ile doner.',
    playbook_path: null,
    env_var_name: 'CRYPTO_HUB_OPS_TEMPLATE_ID'
  },
  {
    // Crypto Hub (2026-09-25): Metaco/Wyden kiracilarinin durum + surum taramasi.
    // SALT OKUNUR (oc get / helm list / helm search / skopeo list-tags).
    key_name: 'crypto_hub_inventory',
    display_name: 'Crypto Hub — Durum ve Surum Taramasi',
    category: 'openshift',
    handler: 'crypto_hub_inventory',
    description:
      'bmw_automation_folder/crypto_hub/crypto_hub_inventory.yml — crypto_hub_keys ile secilen kiracilarin (bos ise hepsi) bilesen/replika, helm release ve depodaki chart surumleri toplanir; dbo.Crypto_Hub_* tablolarina yazilir.',
    playbook_path: null,
    env_var_name: 'CRYPTO_HUB_INVENTORY_TEMPLATE_ID'
  },
  {
    // Server Hub (2026-09-21): gunluk tarama; target_hosts ile tek sunucu (reboot oncesi)
    key_name: 'server_hub_scan',
    display_name: 'Server Hub — Tarama',
    category: 'system',
    handler: 'server_hub_scan',
    description:
      'bmw_automation_folder/server_hub/server_hub_scan.yml — init script referans uyumu, JBoss7/8 JVM auto-start/kapali/restart-required, RHA/IHS/Nginx sozdizimi + vhost yuku (hc haric), bosta IP -> dbo.Server_Hub_*. Gunluk zamanlayin; ekrandan target_hosts ile tek sunucu yenilenir. Survey: tbmwans_pwd credential.',
    playbook_path: null,
    env_var_name: 'SERVER_HUB_SCAN_TEMPLATE_ID'
  },
  {
    // Gunluk AWX zamanlamasi. Portal'daki "Taramayi tazele" tetikleyicisi (Production
    // Tasimalari, target_hosts) ekranla birlikte 2026-11-30 kaldirildi.
    key_name: 'nginx_config_audit',
    display_name: 'Nginx Config Audit — Tarama',
    category: 'nginx',
    handler: 'nginx_config_audit',
    description: NGINX_CONFIG_AUDIT_ACIKLAMA,
    playbook_path: null,
    env_var_name: 'NGINX_CONFIG_AUDIT_TEMPLATE_ID'
  },
  {
    key_name: 'nginx_cis_scan',
    display_name: 'Nginx CIS — Tarama',
    category: 'nginx',
    handler: 'nginx_cis_scan',
    description:
      'bmw_nginx/nginx_cis/nginx_cis_scan.yml — CIS NGINX Benchmark maddeleri nginx -T ciktisi ve dosya izinlerinden olculur, dbo.Nginx_Cis_* tablolarina yazilir. Gunluk zamanlayin; Portal "Skoru tazele" dugmesi target_hosts ile tek sunucu koşturur. Survey: tbmwans_pwd credential.',
    playbook_path: null,
    env_var_name: 'NGINX_CIS_SCAN_TEMPLATE_ID'
  },
  {
    // Kullanilmayan dosya temizligi (2026-09-26): SILMEZ, karantinaya alir. Varsayilan mod
    // plan; "apply"i kullanici Portal'da acikca secer.
    key_name: 'nginx_orphan_cleanup',
    display_name: 'Nginx — Kullanilmayan dosya temizligi',
    category: 'nginx',
    handler: 'nginx_orphan_cleanup',
    description:
      'bmw_nginx/nginx_orphan_cleanup/nginx_orphan_cleanup.yml — Portal > Nginx Hub > "Kullanilmayan" sekmesinde secilen conf/sertifika/ssl dosyalarini /usr/nginx/.portal_karantina/<damga>/ altina TASIR (silmez). Tasimadan once sunucuda taze nginx -T kosar; yuklu ya da referansli bir yol secilmisse reddeder. Tasima sonrasi nginx -t duserse hepsini geri alir. Girdiler: target_host, paths_b64, cleanup_mode (plan|apply). Zamanlanmaz, yalniz dugmeyle kosar.',
    playbook_path: null,
    env_var_name: 'NGINX_ORPHAN_CLEANUP_TEMPLATE_ID'
  },
  {
    // Uygulama Retirement STOP adimi (2026-09-21): tek sunucu + tek uygulama; plan_only once
    key_name: 'app_retirement_stop',
    display_name: 'Retirement — STOP adimi',
    category: 'system',
    handler: 'app_retirement_stop',
    description:
      'bmw_automation_folder/app_retirement/app_retirement_stop.yml — auto-start kapat, stop-servers, paketi .<smart_no>.old yap; plan_only=true once plan, onayla uygular; prod ortaminda SCC maili. Survey: yok (Portal extra vars). Yalniz Admin.',
    playbook_path: null,
    env_var_name: 'APP_RETIREMENT_STOP_TEMPLATE_ID'
  },
  {
    // DELETE ve GERI AL (2026-10-08 kullanici bulgusu: "template id kayitli olmasina ragmen
    // tanimli degil hatasi"). Bu iki adim eklendiginde (2026-10-06 / 10-07) TOHUM SATIRI
    // EKLENMEMISTI; Portal anahtari `app_retirement_delete` / `app_retirement_rollback`
    // olan satiri ariyor, admin ekrandan ELLE satir acinca anahtar farkli yazilabiliyordu.
    key_name: 'app_retirement_delete',
    display_name: 'Retirement — DELETE adimi',
    category: 'system',
    handler: 'app_retirement_delete',
    description:
      "bmw_automation_folder/app_retirement/app_retirement_delete.yml — durdurulmus uygulamanin *.<smart_no>.old paketlerini siler, deployment kaydini ve bossa server-group'u kaldirir. GERI ALINAMAZ. Portal zamanlayicisi silme gunu 23:00 (TR) tetikler. Yalniz Admin.",
    playbook_path: null,
    env_var_name: 'APP_RETIREMENT_DELETE_TEMPLATE_ID'
  },
  {
    key_name: 'app_retirement_rollback',
    display_name: 'Retirement — GERI AL adimi',
    category: 'system',
    handler: 'app_retirement_rollback',
    description:
      "bmw_automation_folder/app_retirement/app_retirement_rollback.yml — STOP'un tersi: *.<smart_no>.old paketleri geri adlandirir, auto-start=true, JVM'i baslatir. Silinmis uygulamada calismaz. plan_only=true once plan. Yalniz Admin.",
    playbook_path: null,
    env_var_name: 'APP_RETIREMENT_ROLLBACK_TEMPLATE_ID'
  },
  {
    key_name: 'reboot_check',
    display_name: 'Server Hub — Reboot Kontrolu',
    category: 'system',
    handler: 'reboot_check',
    description:
      'bmw_automation_folder/patch_remediation/reboot_check.yml — rc_faz=once: secilen sunucularin anlik goruntusu (Portal saklar); rc_faz=sonra: once ile fark, DOWN olani baslatir / NEW olani durdurur (TEK JVM: /host/server-config; domain/grup islemi yok), son goruntuyle dogrular. Variables prompt-on-launch acik olmali. Yalniz Admin.',
    playbook_path: null,
    env_var_name: 'REBOOT_CHECK_TEMPLATE_ID'
  },
  {
    // Server Hub > Uygulama Envanteri (2026-11-04): /vhosting + /vhosting8 EAR/WAR, SALT OKUNUR.
    key_name: 'server_hub_ear_envanter',
    display_name: 'Server Hub — Uygulama Envanteri',
    category: 'system',
    handler: 'server_hub_ear_envanter',
    description:
      "bmw_portal/ear_envanter/ear_envanter.yml — hedeflerde tek raw gorevi (python3 -B -, tirnakli heredoc; dosya kopyalanmaz, hicbir sey yazilmaz) ile EAR/WAR, JSP/TLD/JAR sayilari, Spring/log4j surumleri ve (TAM kip) dosya agaci; sonuc /sw (EAR_ENVANTER_DIR) uzerinden Portal DB'ye alinir. Portal hedefleri partilere boler (hedefler, ear_kip, ear_kosu_no, ear_parti_no, ear_dizin, ear_okuma_kullanicisi, ear_kokler). Variables prompt-on-launch ACIK olmali; Forks 50. Yalniz Admin.",
    playbook_path: null,
    env_var_name: 'EAR_ENVANTER_TEMPLATE_ID'
  },
  {
    key_name: 'server_hub_fix',
    display_name: 'Server Hub — Duzelt',
    category: 'system',
    handler: 'server_hub_fix',
    description:
      'bmw_automation_folder/server_hub/server_hub_fix.yml — tek sunucu, tek eylem (jboss_autostart_on/off, jboss_retire, apache_comment_line, apache_retire_vhost, ear_cleanup); plan_only=true once plan, onayla uygular; yedek + dogrulama + geri alma. Yalniz Admin tetikler.',
    playbook_path: null,
    env_var_name: 'SERVER_HUB_FIX_TEMPLATE_ID'
  },
  {
    key_name: 'nginx_console_push',
    display_name: 'Nginx Hub — Konfigurasyon Push',
    category: 'nginx',
    handler: 'nginx_console_push',
    description:
      'bmw_portal/nginx_console/nginx_console_push.yml — tek sunucuda tek dosya (create/update): yol beyaz listesi, deployment kilidi, yedek (.console_backup), nginx -t, dusserse geri alma, reload; ardindan dokum yenilenir. Yalniz Admin tetikler.',
    playbook_path: null,
    env_var_name: 'NGINX_CONSOLE_PUSH_TEMPLATE_ID'
  },
  {
    // Nginx Hub > Yuk Testi (2026-10-27): TEK playbook, uc kip (yuk_islem on_kontrol | kosu | durdur).
    // Sunucu secilmezse NGINX_LOADTEST_AWX_SERVER_ID, o da yoksa #1 (0'a dusulmez). Tur 3: k6 / wrk
    // ve serbest hedef (var olan DB satiri guncellenmez; yalniz yeni kurulumun gorunen adi).
    key_name: 'nginx_loadtest_run',
    display_name: 'Nginx Hub — Yük Testi (k6 / wrk)',
    category: 'nginx',
    handler: 'nginx_loadtest_run',
    description:
      "bmw_portal/nginx_loadtest/nginx_loadtest.yml — izinli yuk makinesinden k6 (acik dongu, sabit istek/sn) ya da wrk (kapali dongu, sabit baglanti, hiz tavanli) ile yuk; hedef non-prod bir nginx sunucusu (CPU kaydedici + nginx logu) ya da serbest hedef (izinli agdaki LB VIP / yonetilmeyen sunucu: yalniz istemci olcumu, hedefe SSH yok). On kontrol (yuk yok), kosu (sonuclar /sw/BMW_PORTAL/nginx_loadtest/<kosu>/), durdur ve araclar kipi (k6 + wrk /sw'ye; yalniz Admin). Prompt on launch (Variables) ACIK, Limit kullanilmaz, template timeout <= 60 dk, Concurrent Jobs ACIK, Execute / Admin rolu yalniz Portal servis hesabinda. Yalniz Admin tetikler; bkz. docs/NGINX-YUK-TESTI.md.",
    playbook_path: null,
    env_var_name: 'NGINX_LOADTEST_RUN_TEMPLATE_ID'
  },
  {
    // Application Hub (2026-11-08): tek uygulamanin OpenShift canli durumu - tur (Deployment /
    // Argo Rollout / DC / StatefulSet), replika, imaj, kaynak, MASKELI JVM env'leri, pod -> node.
    // SALT OKUNUR (oc get).
    key_name: 'app_hub_ocp_canli',
    display_name: 'Application Hub — OpenShift Canlı Okuma',
    category: 'openshift',
    handler: 'app_hub_ocp_canli',
    description:
      'bmw_portal/app_hub/app_hub_ocp.yml - app_hub_app + app_hub_targets [{cluster, namespace}] (en cok 20) icin bastion basina oc login + oc get (deployment, deploymentconfig, statefulset, rollouts.argoproj.io, pods, hpa). Sonuc set_stats app_hub_ocp_result.',
    playbook_path: null,
    env_var_name: 'APP_HUB_OCP_TEMPLATE_ID'
  },
  {
    // Application Hub (2026-11-18): saatlik filo taramasi - tum katalog cluster'larinda cluster basina tek login +
    // oc get -A (deployment, deploymentconfig, statefulset, rollouts, pods, hpa). SALT OKUNUR. Sonuc /sw'ye dosya.
    key_name: 'app_hub_ocp_filo',
    display_name: 'Application Hub — OpenShift Saatlik Tarama',
    category: 'openshift',
    handler: 'app_hub_ocp_filo',
    description:
      'bmw_portal/app_hub/app_hub_fleet.yml - Portal saatte bir baslatir (APP_HUB_FILO_ARALIK_DK). Bastion basina cluster basina oc login + oc get -A; sonuc cluster basina tek dosya olarak app_hub_fleet_writer uzerinden app_hub_fleet_dir/run-<kosu>/raw/ altina, ozet set_stats app_hub_fleet_result. Variables prompt-on-launch ACIK; template kimligi bastion ve yazici sunucuda gecerli olmali.',
    playbook_path: null,
    env_var_name: 'APP_HUB_OCP_FILO_TEMPLATE_ID'
  },
  {
    // Intranet SPA paket kurulumu (2026-11-23): Nginx'e gelmeyen PROD intranet SPA paketini Artifactory'den
    // ceker, application.json'u uygulamanin route'undaki /config'ten alir (bastionsuz) ve mevcut deployment
    // betikleriyle ilk kez kurar. Portal tarafi server/nginx-console/spa-paket-kurulum.cjs (Nginx Hub > SPA
    // Uygulamalari > Nginx filolari > Intranet; 2026-12-04'e kadar Nginx ARK SPA > Intranet SPA).
    key_name: 'spa_package_install',
    display_name: 'Intranet SPA — Paket Kurulumu',
    category: 'nginx',
    handler: 'spa_package_install',
    description:
      'bmw_portal/spa_package_install/spa_package_install.yml - spi_mode plan|apply + spi_items [{id, namespace, application, version, cluster, hosts, config_urls}] (en cok 50 kalem, kalem basina en cok 8 sunucu, en cok 3 config adresi). Bastion yok; envanter ve makine kimligi nginx_deployment_spa ile ayni. Nginx (www): application.json route /config adresinden (JSON nesnesi), /vhosting/HYSUXSCRIPTS betikleriyle kurulum, hata olursa nginx_delete.sh ile geri alma. Sonuc set_stats spa_package_install_result. Variables: spi_package_base_url, spi_allowed_hosts (zorunlu); prompt-on-launch ACIK.',
    playbook_path: null,
    env_var_name: 'SPA_PACKAGE_INSTALL_TEMPLATE_ID'
  },
  {
    key_name: 'opsx_openshift_pods',
    display_name: 'OpsX — Openshift Pod Keşfi',
    category: 'opsx',
    handler: 'opsx_openshift_pods',
    description:
      "Bir namespace'teki pod'lari listeler (salt-okunur, oc get pods) - dump sihirbazi kullaniciya pod sectirmek icin ANLIK tetikler. bmw_portal/opsx_openshift_dump/opsx_openshift_pods.yaml",
    playbook_path: null,
    env_var_name: 'OPSX_OPENSHIFT_PODS_TEMPLATE_ID'
  },
  {
    key_name: 'opsx_legacy_jvm_discover',
    display_name: 'OpsX — Legacy JVM Keşfi',
    category: 'opsx',
    handler: 'opsx_legacy_jvm_discover',
    description:
      "Secili sunucularda uygulama adina calisan JVM'leri (PID + komut satiri) listeler (salt-okunur, ps) - dump sihirbazi kullaniciya JVM sectirmek icin ANLIK tetikler. server/ansible/playbooks/bmw_portal/opsx_legacy_dump/opsx_legacy_jvm_discover.yml",
    playbook_path:
      'server/ansible/playbooks/bmw_portal/opsx_legacy_dump/opsx_legacy_jvm_discover.yml',
    env_var_name: 'OPSX_LEGACY_JVM_DISCOVER_TEMPLATE_ID'
  },
  {
    key_name: 'opsx_legacy_serverconfig_discover',
    display_name: 'OpsX — Legacy Server-Config (JVM) Keşfi',
    category: 'opsx',
    handler: 'opsx_legacy_svrcfg_discover',
    description:
      "Secili sunucularda uygulama adina uyan JBoss domain-mode server-config'leri (JVM'leri) VE her birinin STARTED/STOPPED durumunu listeler (salt-okunur, jboss-cli) - restart/stop/start sihirbazi kullaniciya HANGI JVM(ler)e dokunulacagini sectirmek icin ANLIK tetikler. bmw_portal/java_app_check/java_app_check.yml",
    playbook_path: 'bmw_portal/java_app_check/java_app_check.yml',
    env_var_name: 'OPSX_LEGACY_SERVERCONFIG_DISCOVER_TEMPLATE_ID'
  },
  // ── Telnet baglanti testi — OpsX ile AYNI desen (bkz. server/telnet/index.cjs) ────
  {
    key_name: 'telnet_legacy_operation',
    display_name: 'Telnet — Legacy Baglanti Testi',
    category: 'telnet',
    handler: 'telnet_legacy',
    description: "JBoss/WAS sunucularindan verilen IP/Port'a Telnet baglanti testi.",
    playbook_path: null,
    env_var_name: 'TELNET_LEGACY_TEMPLATE_ID'
  },
  {
    key_name: 'telnet_openshift_operation',
    display_name: 'Telnet — Openshift Baglanti Testi',
    category: 'telnet',
    handler: 'telnet_openshift',
    description: "ARK/Non-ARK container ortamlarindan verilen IP/Port'a Telnet baglanti testi.",
    playbook_path: null,
    env_var_name: 'TELNET_OPENSHIFT_TEMPLATE_ID'
  },
  // ── FileX — Self Servis dosya listeleme (SADECE Legacy) ──────────────────────
  // OpsX/Telnet ile AYNI desen: satir seed'den gelir, admin yalniz awx_template_id +
  // awx_server_id doldurur. Playbook'un kendisi bu repo'nun DISINDA tutulur
  // (middleware_inventory.yml/openshift_inventory.yml ile ayni konvansiyon) — bu yuzden
  // playbook_path null (OpsX/Telnet gibi).
  // ── ScaleX — OCP replica durdurma / geri alma / olcekleme ──────────────
  // Playbook'lar AWX projesinde calisir; bu deponun icindeki kaynak kopya
  // `server/ansible/playbooks/bmw_portal/scalex/` altindadir (LogX ile ayni duzen: depoda referans,
  // AWX'te calisan kopya). `playbook_path` yine de null — dogrulama LogX'teki gibi
  // dosya adi eslemesiyle DEGIL, portal/playbook sozlesme testleriyle yapiliyor
  // (server/ansible/__tests__/scalex-awx-package.test.js).
  // Admin yalnizca awx_template_id + awx_server_id doldurur.
  //
  // IKI AYRI TEMPLATE, TEK PLAYBOOK KLASORU. Her ikisinde de "Prompt on launch >
  // Variables" ACIK olmali; kapaliysa AWX gonderilen extra_vars'i SESSIZCE yutar
  // (bu tuzak uretimde yasandi) ve playbook kendi katalog dosyasina duser. Portal
  // launch oncesi bunu kontrol edip 409 ile keser.
  //
  // SURVEY ARTIK ACIK ama HER SORUSU OPSIYONEL. Zorunlu bir survey sorusu, portalin
  // API launch'ini `400 variables_needed_to_start` ile duserirdi; ayrica survey
  // degisken adlari portalin gonderdigi extra_var adlariyla BIREBIR ayni olmak
  // zorunda (uretimdeki eski survey uygulama alanini `oc_app` diye tanimliyordu,
  // portal ise `target_app_names` gonderiyor). Bkz. bmw_portal/scalex/SCALEX_AWX_SETUP.md.
  {
    key_name: 'scalex_run',
    display_name: 'ScaleX — Replica Islemi (OCP)',
    category: 'scalex',
    handler: 'scalex_operation',
    description:
      'OpenShift uygulamalarinda replica durdurma/geri alma/olcekleme. Prompt on launch ACIK, survey sorulari OPSIYONEL olmali.',
    playbook_path: null,
    env_var_name: 'SCALEX_TEMPLATE_ID'
  },
  {
    key_name: 'scalex_discovery',
    display_name: 'ScaleX — Kesif (salt okunur)',
    category: 'scalex',
    handler: 'scalex_discovery',
    description:
      'Workload/durum/saglik kesfi. Hicbir mutasyon yapmaz; ekranin uygulama secim listesini ve sapma tespitini besler.',
    playbook_path: null,
    env_var_name: 'SCALEX_DISCOVERY_TEMPLATE_ID'
  },
  {
    key_name: 'filex_list_files',
    display_name: 'FileX — Dosya Listeleme (Legacy)',
    category: 'filex',
    handler: 'filex_list_files',
    description:
      'Secilen uygulamanin .ear dizinindeki (logs haric) tum dosyalari ls -la + sha512sum bilgisiyle salt-okunur listeler.',
    playbook_path: null,
    env_var_name: 'FILEX_LIST_FILES_TEMPLATE_ID'
  }
];

// Admin'in bilerek sildigi varsayilan satirlar (ansible_playbook_registry_silinen). Tablo YOKSA
// (olusturma basarisiz) hic iz yazilamamistir - silme izi ayni islemde yazar - bos kume doner
// ve seed bugunku gibi calisir. BASKA bir okuma hatasinda null doner: seed bu acilista HIC
// ekleme yapmaz (silinmis satiri geri getirmektense yeni anahtari bir sonraki acilisa birakmak).
async function silinenVarsayilanAnahtarlari(pool) {
  try {
    const r = await pool.request().query(`SELECT key_name FROM ansible_playbook_registry_silinen`);
    return new Set((r.recordset || []).map((x) => x.key_name));
  } catch (err) {
    // 208 = tablo yok (oturum dilinden bagimsiz); metin yalniz yedek.
    const no = err?.number ?? err?.originalError?.info?.number;
    if (no === 208 || /Invalid object name/i.test(String(err?.message))) {
      return new Set();
    }
    console.warn(
      '[DB] Silinen varsayilan playbook kayitlari okunamadi; seed bu acilista atlandi:',
      err.message
    );
    return null;
  }
}

async function seedPlaybookRegistry(pool) {
  const silinenler = await silinenVarsayilanAnahtarlari(pool);
  for (const row of silinenler ? PLAYBOOK_REGISTRY_SEED : []) {
    if (silinenler.has(row.key_name)) {
      continue;
    }
    try {
      const exists = await pool
        .request()
        .input('key_name', row.key_name)
        .query(`SELECT 1 FROM ansible_playbook_registry WHERE key_name = @key_name`);
      if (exists.recordset.length) {
        continue;
      }
      await pool
        .request()
        .input('key_name', row.key_name)
        .input('display_name', row.display_name)
        .input('description', row.description)
        .input('category', row.category)
        .input('handler', row.handler)
        .input('playbook_path', row.playbook_path)
        .input('env_var_name', row.env_var_name).query(`
          INSERT INTO ansible_playbook_registry
            (key_name, display_name, description, category, handler, playbook_path, env_var_name)
          VALUES (@key_name, @display_name, @description, @category, @handler, @playbook_path, @env_var_name)
        `);
      console.log(`[DB] Playbook kaydi eklendi: ${row.key_name}`);
    } catch (err) {
      console.warn(`[DB] Playbook kaydi eklenemedi (${row.key_name}):`, err.message);
    }
  }
  // opsx_legacy_operation aciklamasi "JBoss/WAS" diyordu ama o akis WAS'i HIC calistirmiyor
  // (WAS artik opsx_was_* kayitlarinda). Seed "yoksa ekle" oldugu icin mevcut satir eski
  // metinle kalirdi; YALNIZ metin hala BIREBIR eski seed ise tek satir duzeltilir - admin
  // aciklamayi elle degistirdiyse dokunulmaz.
  try {
    await pool
      .request()
      .input(
        'old_desc',
        'JBoss/WAS geleneksel Linux sunucularda uygulama restart/stop/start/thread dump/heap dump islemi.'
      )
      .input(
        'new_desc',
        'JBoss geleneksel Linux sunucularda uygulama restart/stop/start/thread dump/heap dump islemi.'
      )
      .query(
        `UPDATE ansible_playbook_registry SET description = @new_desc
          WHERE key_name = 'opsx_legacy_operation' AND CAST(description AS NVARCHAR(400)) = @old_desc`
      );
  } catch (err) {
    console.warn('[DB] opsx_legacy_operation aciklamasi guncellenemedi:', err.message);
  }
  // nginx_config_audit aciklamasi kaldirilan "Taramayi tazele" dugmesini (Production Tasimalari,
  // 2026-11-30) anlatiyordu. Ayni kural: YALNIZ metin BIREBIR eski seed ise guncellenir.
  try {
    await pool
      .request()
      .input('old_desc', NGINX_CONFIG_AUDIT_ESKI_ACIKLAMA)
      .input('new_desc', NGINX_CONFIG_AUDIT_ACIKLAMA)
      .query(
        `UPDATE ansible_playbook_registry SET description = @new_desc
          WHERE key_name = 'nginx_config_audit' AND CAST(description AS NVARCHAR(MAX)) = @old_desc`
      );
  } catch (err) {
    console.warn('[DB] nginx_config_audit aciklamasi guncellenemedi:', err.message);
  }
  // spa_package_install ilk surumu (bd14d224) bastionlu akisi anlatiyordu, ikincisi kalem tavanini 10 yaziyordu
  // (kod 50, 2026-12-04 duzeltildi); o surumlerle acilmis DB'de satir eski metinle kalirdi. Ayni kural: YALNIZ
  // metin BIREBIR eski seed ise guncellenir.
  const spaPaket = PLAYBOOK_REGISTRY_SEED.find((r) => r.key_name === 'spa_package_install');
  for (const eski of SPA_PACKAGE_INSTALL_ESKI_ACIKLAMALAR) {
    try {
      await pool
        .request()
        .input('old_desc', eski)
        .input('new_desc', spaPaket.description)
        .query(
          `UPDATE ansible_playbook_registry SET description = @new_desc
            WHERE key_name = 'spa_package_install' AND CAST(description AS NVARCHAR(MAX)) = @old_desc`
        );
    } catch (err) {
      console.warn('[DB] spa_package_install aciklamasi guncellenemedi:', err.message);
    }
  }
}

// nginx_config_audit'in "Taramayi tazele" dugmesini anlatan eski seed aciklamasi (yalniz yukaridaki
// birebir guncelleme icin).
const NGINX_CONFIG_AUDIT_ESKI_ACIKLAMA =
  'bmw_nginx/nginx_config_audit/nginx_config_audit.yml — SPA/proxy tanimlarini tarar, dbo.Nginx_Config_Audit tablolarina yazar. Gunluk zamanlayin; Portal > Denetim > Production Tasimalari "Taramayi tazele" dugmesi target_hosts ile tek grup kosturur. Survey: tbmwans_pwd credential.';

// spa_package_install'in eski seed aciklamalari (yalniz yukaridaki birebir guncelleme icin): bastionlu ilk surum
// ve kalem tavanini 10 yazan ikinci surum.
const SPA_PACKAGE_INSTALL_ESKI_ACIKLAMALAR = Object.freeze([
  'bmw_portal/spa_package_install/spa_package_install.yml - spi_mode plan|apply + spi_items [{id, namespace, application, version, cluster, hosts}] (en cok 10 kalem, kalem basina en cok 8 sunucu). Bastion: oc get ile kosan imaj etiketi ve application.json ConfigMap (salt okunur); Nginx (www): /vhosting/HYSUXSCRIPTS betikleriyle kurulum, hata olursa nginx_delete.sh ile geri alma. Sonuc set_stats spa_package_install_result. Variables: spi_package_base_url, spi_allowed_hosts (zorunlu); prompt-on-launch ACIK.',
  'bmw_portal/spa_package_install/spa_package_install.yml - spi_mode plan|apply + spi_items [{id, namespace, application, version, cluster, hosts, config_urls}] (en cok 10 kalem, kalem basina en cok 8 sunucu, en cok 3 config adresi). Bastion yok; envanter ve makine kimligi nginx_deployment_spa ile ayni. Nginx (www): application.json route /config adresinden (JSON nesnesi), /vhosting/HYSUXSCRIPTS betikleriyle kurulum, hata olursa nginx_delete.sh ile geri alma. Sonuc set_stats spa_package_install_result. Variables: spi_package_base_url, spi_allowed_hosts (zorunlu); prompt-on-launch ACIK.'
]);

// ── Maskeleme kurallari seed'i — server/logx/masker.cjs'teki RULES ile birebir ayni.
// Regex kaynaklari string olarak saklanir; masker bunlari new RegExp(pattern, flags) ile
// derler. sort_order regex calisma sirasidir (PHONE_GEN en sonda kalmali).
const MASK_RULES_SEED = [
  {
    name: 'TCKN',
    pattern: String.raw`\b[1-9]\d{10}\b`,
    flags: 'g',
    replacement: '[TCKN]',
    sort_order: 1
  },
  {
    name: 'IBAN',
    pattern: String.raw`\bTR\d{2}(?:[ -]?\d{4}){5}[ -]?\d{2}\b`,
    flags: 'gi',
    replacement: '[IBAN]',
    sort_order: 2
  },
  {
    name: 'IBAN_INTL',
    pattern: String.raw`\b[A-Z]{2}\d{2}[0-9A-Z]{11,30}\b`,
    flags: 'g',
    replacement: '[IBAN]',
    sort_order: 3
  },
  {
    name: 'CARD',
    pattern: String.raw`\b(?:\d[ -]?){13,16}\b`,
    flags: 'g',
    replacement: '[CARD]',
    sort_order: 4
  },
  {
    name: 'BEARER',
    // Yeni kurulumda sabit kuralla birebir ('gi': [a-z] buyuk harfi de kapsar; eski kayitla ayni davranis).
    pattern: String.raw`Bearer\s+[a-z0-9._~+/-]+=*`,
    flags: 'gi',
    replacement: 'Bearer [TOKEN]',
    sort_order: 5
  },
  {
    name: 'JWT',
    pattern: String.raw`eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*`,
    flags: 'g',
    replacement: '[JWT]',
    sort_order: 6
  },
  {
    name: 'AUTH_HDR',
    pattern: String.raw`Authorization:[ \t]*(?:[a-z]+[ \t]+)?[^\s,;]+`,
    flags: 'gi',
    replacement: 'Authorization: [REDACTED]',
    sort_order: 7
  },
  {
    name: 'PASSWORD',
    pattern: String.raw`("password"\s*:\s*)"[^"]*"`,
    flags: 'gi',
    replacement: '$1"[REDACTED]"',
    sort_order: 8
  },
  {
    name: 'PASSWORD2',
    pattern: String.raw`(password=)[^&\s]+`,
    flags: 'gi',
    replacement: '$1[REDACTED]',
    sort_order: 9
  },
  {
    name: 'EMAIL',
    pattern: String.raw`\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b`,
    flags: 'g',
    replacement: '[EMAIL]',
    sort_order: 10
  },
  {
    name: 'PHONE_TR',
    pattern: String.raw`(\+90|0)[\s-]?(5\d{2})[\s\-]?(\d{3})[\s\-]?(\d{2})[\s\-]?(\d{2})\b`,
    flags: 'g',
    replacement: '[PHONE]',
    sort_order: 11
  },
  {
    name: 'PHONE_GEN',
    pattern: String.raw`(?<!\d)\d{10,12}(?!\d)`,
    flags: 'g',
    replacement: '[PHONE]',
    sort_order: 12
  }
];

// AUTH_HDR'in ilk seed deseni: yalniz semayi siliyordu (Basic degeri acik kaliyordu). Yalniz BIREBIR
// bu desenle kalan (admin'in degistirmedigi) kayit guncellenir; admin'in duzenledigi desene dokunulmaz.
const AUTH_HDR_ESKI_DESEN = String.raw`Authorization:\s*\S+`;

async function seedMaskRules(pool) {
  const authHdr = MASK_RULES_SEED.find((r) => r.name === 'AUTH_HDR');
  try {
    const g = await pool
      .request()
      .input('old_pattern', AUTH_HDR_ESKI_DESEN)
      .input('new_pattern', authHdr.pattern)
      .query(
        `UPDATE logx_mask_rules SET pattern = @new_pattern, updated_at = GETUTCDATE()
          WHERE name = 'AUTH_HDR' AND pattern = @old_pattern`
      );
    if (g.rowsAffected?.[0]) {
      console.log('[DB] Maskeleme kurali guncellendi: AUTH_HDR (Basic degeri)');
    }
  } catch (err) {
    console.warn('[DB] AUTH_HDR maskeleme kurali guncellenemedi:', err.message);
  }
  for (const row of MASK_RULES_SEED) {
    try {
      const exists = await pool
        .request()
        .input('name', row.name)
        .query(`SELECT 1 FROM logx_mask_rules WHERE name = @name`);
      if (exists.recordset.length) {
        continue;
      }
      await pool
        .request()
        .input('name', row.name)
        .input('pattern', row.pattern)
        .input('flags', row.flags)
        .input('replacement', row.replacement)
        .input('sort_order', row.sort_order).query(`
          INSERT INTO logx_mask_rules (name, pattern, flags, replacement, sort_order)
          VALUES (@name, @pattern, @flags, @replacement, @sort_order)
        `);
      console.log(`[DB] Maskeleme kurali eklendi: ${row.name}`);
    } catch (err) {
      console.warn(`[DB] Maskeleme kurali eklenemedi (${row.name}):`, err.message);
    }
  }
}

// AWX sunucu kayitlarini env'den DB'ye tasi (ilk kurulum) — env'de tanimli olup DB'de
// olmayan server_no satirlari eklenir; mevcut satirlara dokunulmaz (admin duzenlemeleri kazanir).
// Sirlar tabloya DUZ METIN yazilmaz: sifreleme anahtari varsa sifreli, yoksa NULL (env'den okunur).
async function seedAwxServersFromEnv(pool) {
  const { tohumSirri } = require('../ansible/awx-sunucu-token.cjs');
  for (let i = 1; i <= 9; i++) {
    const url = (process.env[`AWX_${i}_URL`] || '').trim();
    if (!url) {
      continue;
    }
    try {
      const exists = await pool
        .request()
        .input('no', i)
        .query(`SELECT 1 FROM ansible_awx_servers WHERE server_no = @no`);
      if (exists.recordset.length) {
        continue;
      }
      await pool
        .request()
        .input('no', i)
        .input('name', (process.env[`AWX_${i}_NAME`] || `AWX ${i}`).trim())
        .input('url', url)
        .input('token', tohumSirri(process.env[`AWX_${i}_TOKEN`]))
        .input('username', (process.env[`AWX_${i}_USER`] || '').trim() || null)
        .input('password', tohumSirri(process.env[`AWX_${i}_PASSWORD`]))
        .input('client_id', (process.env[`AWX_${i}_CLIENT_ID`] || '').trim() || null)
        .input('client_secret', tohumSirri(process.env[`AWX_${i}_CLIENT_SECRET`])).query(`
          INSERT INTO ansible_awx_servers (server_no, name, url, token, username, password, client_id, client_secret)
          VALUES (@no, @name, @url, @token, @username, @password, @client_id, @client_secret)
        `);
      console.log(`[DB] AWX sunucusu env'den eklendi: #${i}`);
    } catch (err) {
      console.warn(`[DB] AWX sunucusu eklenemedi (#${i}):`, err.message);
    }
  }
}

// Splunk urun listesini env'den seed et (tablo bossa) — sonrasi admin/DB yonetiminde.
// Envanter gecmisi kapsami: kod tarafindaki VARSAYILAN tablolari (bes tanesi, anahtarlari
// bmw_inventory yukleyicilerinin kendi DELETE/INSERT ifadelerinden dogrulanmis) tabloya
// ACIK olarak yazar. Zaten satiri olan tabloya DOKUNULMAZ — admin bir tabloyu kapattiysa
// her restart onu geri acmamali.
async function seedInventoryHistoryConfig(pool) {
  let defaults;
  try {
    ({ TABLES: defaults } = require('../inventory/history-config.cjs'));
  } catch (err) {
    console.warn('[DB] Envanter gecmisi varsayilanlari okunamadi:', err.message);
    return;
  }
  for (const t of defaults) {
    try {
      const exists = await pool
        .request()
        .input('t', t.table)
        .query(`SELECT 1 FROM inventory_history_config WHERE table_name = @t`);
      if (exists.recordset.length) {
        continue;
      }
      await pool
        .request()
        .input('t', t.table)
        .input('label', t.label || t.table)
        .input('mode', t.mode || 'snapshot')
        .input('keys', JSON.stringify(t.key || []))
        .input('vol', JSON.stringify(t.volatile || [])).query(`
          INSERT INTO inventory_history_config
            (table_name, label, mode, key_columns, volatile_columns, enabled, updated_by)
          VALUES (@t, @label, @mode, @keys, @vol, 1, 'seed')
        `);
      console.log(`[DB] Envanter gecmisi kapsamina eklendi (acik): ${t.table}`);
    } catch (err) {
      console.warn(`[DB] Envanter gecmisi kaydi eklenemedi (${t.table}):`, err.message);
    }
  }
}

async function seedSplunkProducts(pool) {
  try {
    const any = await pool.request().query(`SELECT TOP 1 1 AS x FROM splunk_products`);
    if (any.recordset.length) {
      return;
    }
    const products = String(process.env.SPLUNK_PRODUCTS || 'httpd,nginx,tomcat,jboss')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    let order = 1;
    for (const product of products) {
      await pool
        .request()
        .input('product', product)
        .input('sort_order', order++)
        .query(`INSERT INTO splunk_products (product, sort_order) VALUES (@product, @sort_order)`);
    }
    if (products.length) {
      console.log(`[DB] Splunk urunleri seed edildi (${products.length})`);
    }
  } catch (err) {
    console.warn('[DB] Splunk urunleri seed hata:', err.message);
  }
}

// actions.md #5 (Bolum D) — Smart/Ansible/Digerleri artik veri, seed migration mevcut
// 3 degeri (eskiden SelfServicePage.tsx TOP_TABS sabitindeki) ekler.
async function seedSelfServiceGroups(pool) {
  try {
    const any = await pool.request().query(`SELECT TOP 1 1 AS x FROM selfservice_groups`);
    if (any.recordset.length) {
      return;
    }
    const groups = [
      { id: 'grp-smart', key: 'smart', label: 'Smart', icon: 'SparklesIcon', sort: 1 },
      { id: 'grp-ansible', key: 'ansible', label: 'Ansible', icon: 'CommandLineIcon', sort: 2 },
      {
        id: 'grp-others',
        key: 'others',
        label: 'Diğerleri',
        icon: 'EllipsisHorizontalIcon',
        sort: 3
      }
    ];
    for (const g of groups) {
      await pool
        .request()
        .input('id', g.id)
        .input('key', g.key)
        .input('label', g.label)
        .input('icon', g.icon)
        .input('sort', g.sort)
        .query(
          `INSERT INTO selfservice_groups (id, group_key, label, icon, sort_order) VALUES (@id, @key, @label, @icon, @sort)`
        );
    }
    console.log('[DB] selfservice_groups seed edildi (3 varsayilan grup).');
  } catch (err) {
    console.warn('[DB] selfservice_groups seed hata:', err.message);
  }
}

// group_id sutunu ALTER ile eklendikten SONRA calisir (setupTables sonunda cagrilir) —
// mevcut selfservice_tabs satirlarinin section='smart'|'others' degerini ilgili
// selfservice_groups satirina baglar. Idempotent: yalniz group_id IS NULL satirlari etkiler.
async function migrateSelfServiceSectionsToGroups(pool) {
  try {
    const pending = await pool
      .request()
      .query(`SELECT COUNT(*) AS n FROM selfservice_tabs WHERE group_id IS NULL`);
    if (!Number(pending.recordset[0]?.n || 0)) {
      return;
    }
    await pool.request().query(
      `UPDATE t SET t.group_id = g.id
         FROM selfservice_tabs t
         JOIN selfservice_groups g ON g.group_key = t.section
        WHERE t.group_id IS NULL`
    );
    console.log('[DB] selfservice_tabs.section -> group_id gocuruldu.');
  } catch (err) {
    console.warn('[DB] selfservice_tabs group_id gocurulemedi:', err.message);
  }
}

// actions.md #19 (Bolum O.2) — seedPortalElements idempotent INSERT deseni VAR OLAN satirlari
// gormezden gelir (element_key zaten varsa atlar), bu yuzden mevcut kurulumlarda sayfa
// elementlerinin parent_key'ini navgroup:*'a baglamak icin AYRI bir migration adimi gerekir.
// Yalniz parent_key IS NULL olan (henuz baglanmamis) satirlari etkiler — idempotent.
// 2026-08-26: "Yardimci Araclar" nav grubu ve tek ogesi "Linkler" GECICI olarak
// kaldirildi (kullanici talebi). Seed'den cikarmak tek basina YETMEZ: ELEMENT_SEED
// yalnizca EKSIK kaydi ekler, mevcut kurulumlardaki satirlar DB'de kalir ve Sidebar
// nav gruplarini DB'den cektigi icin grup ekranda gorunmeye devam ederdi.
//
// GERI ALMAK ICIN: bu fonksiyonun cagrisini kaldirmak ve seed satirlarini geri koymak
// yeterli - ELEMENT_SEED bir sonraki aciliste kayitlari yeniden olusturur.
// 2026-09-22: bir CIS maddesi icin BIRDEN FAZLA kurum referans degeri girilebilsin (kullanici).
// Ilk surumde item_id tekil UNIQUE idi; o kisit dusurulup (item_id, expected) ciftine gecilir.
async function allowMultipleCisOverrides(pool) {
  try {
    const r = await pool.request().query(`
      SELECT kc.name FROM sys.key_constraints kc
        JOIN sys.index_columns ic ON ic.object_id = kc.parent_object_id AND ic.index_id = kc.unique_index_id
        JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
       WHERE kc.parent_object_id = OBJECT_ID('nginx_cis_overrides') AND kc.type = 'UQ'
       GROUP BY kc.name HAVING COUNT(*) = 1 AND MAX(c.name) = 'item_id'`);
    for (const row of r.recordset || []) {
      await pool.request().query(`ALTER TABLE nginx_cis_overrides DROP CONSTRAINT [${row.name}]`);
      console.log(
        '[DB] nginx_cis_overrides: tekil item_id kisiti kaldirildi (coklu referans degeri)'
      );
    }
    const has = await pool
      .request()
      .query(
        `SELECT 1 AS x FROM sys.key_constraints WHERE name = 'UQ_nginx_cis_override' AND parent_object_id = OBJECT_ID('nginx_cis_overrides')`
      );
    if (!(has.recordset || []).length) {
      await pool
        .request()
        .query(
          `ALTER TABLE nginx_cis_overrides ADD CONSTRAINT UQ_nginx_cis_override UNIQUE (item_id, expected)`
        );
    }
  } catch (e) {
    console.warn('[DB] allowMultipleCisOverrides:', e.message);
  }
}

// 2026-09-22: Denetim'in nginx sekmeleri Nginx Hub'a tasindi; eski tab elementleri ve
// gorunurluk kurallari silinir ki Admin > Denetim Erisimi'nde olu secenek kalmasin.
async function removeMovedDenetimTabs(pool) {
  try {
    let removed = 0;
    for (const key of [
      'tab:denetim:nginx',
      'tab:denetim:nginxapi',
      'tab:denetim:nginxenv',
      'tab:denetim:nginxaudit'
    ]) {
      await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_element_visibility WHERE element_key = @k`);
      const r = await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_elements WHERE element_key = @k`);
      removed += r.rowsAffected?.[0] || 0;
    }
    if (removed) {
      console.log(
        `[DB] Denetim nginx sekmeleri temizlendi (Nginx Hub'a tasindi): ${removed} element`
      );
    }
  } catch (e) {
    console.warn('[DB] removeMovedDenetimTabs:', e.message);
  }
}

// 2026-10-02: kaldirilan / tasinan admin sekmeleri. "Test Senaryolari" ve "Akis
// Testleri" dosyalari silindi; "Envanter Bosluklari" LogX Yonetimi'nin bolumu oldu.
// Ogeler kalirsa Admin > Sayfa Erisimi var olmayan sekmeleri listeler.
async function removeRetiredAdminTabs(pool) {
  try {
    let removed = 0;
    // tab:nginx:upstream (2026-11-19): Upstream Envanteri Nginx Hub > Envanter alt sekmesi oldu,
    // tab:nginx:envanter anahtarini kullanir; ayri oge Nginx Hub Erisimi'nde bos sekme gosterirdi.
    for (const key of [
      'admintab:testscenarios',
      'admintab:flowtests',
      'admintab:inventorygaps',
      'tab:nginx:upstream'
    ]) {
      await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_element_visibility WHERE element_key = @k`);
      const r = await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_elements WHERE element_key = @k`);
      removed += r.rowsAffected?.[0] || 0;
    }
    if (removed) {
      console.log(`[DB] kaldirilan admin sekmeleri temizlendi: ${removed} element`);
    }
  } catch (e) {
    console.warn('[DB] removeRetiredAdminTabs:', e.message);
  }
}

// 2026-11-23: kaldirilan sayfalar (kullanici: "Glomo Gecis Plani sayfasini komple kaldiralim").
// Seed'den cikarmak YETMEZ: ELEMENT_SEED yalniz eksik kaydi ekler, mevcut kurulumda menu ogesi ve
// gorunurluk kurallari kalir (removeRetiredAdminTabs ile ayni kalip). YALNIZ menu kaydi silinir;
// sayfanin veri tablolari (spa_gecis_set / spa_gecis_app / spa_gecis_goc) DOKUNULMADAN durur.
// 2026-12-04: Nginx ARK SPA grubu ve iki sayfasi (SPA Raporu, Intranet SPA) da; tablolari
// (nginx_migration_tracking, nginx_spa_location_in_use, intranet_spa_takvim, intranet_spa_set_plani,
// spa_paket_kurulum) DOKUNULMADAN durur.
async function removeRetiredPages(pool) {
  try {
    let removed = 0;
    for (const key of ['ArkGlomoGecis', 'ArkSpaRaporu', 'ArkIntranetSpa', 'navgroup:arkspa']) {
      await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_element_visibility WHERE element_key = @k`);
      const r = await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_elements WHERE element_key = @k`);
      removed += r.rowsAffected?.[0] || 0;
    }
    if (removed) {
      console.log(`[DB] kaldirilan sayfalar menuden temizlendi: ${removed} element`);
    }
  } catch (e) {
    console.warn('[DB] removeRetiredPages:', e.message);
  }
}

// portal_links tablosu ve server/links/* API'si HIC ELLENMEDI, link verisi duruyor.
async function removeKaynaklarNavGroup(pool) {
  try {
    let removed = 0;
    for (const key of ['Linkler', 'navgroup:kaynaklar']) {
      await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_element_visibility WHERE element_key = @k`);
      const r = await pool
        .request()
        .input('k', key)
        .query(`DELETE FROM portal_elements WHERE element_key = @k`);
      removed += r.rowsAffected?.[0] || 0;
    }
    // Bu grubun altinda BASKA bir sayfa birakilmis olabilir (admin Element CRUD'undan
    // tasinmis olabilir). Oyle bir sayfa varsa grup menude GORUNMEYE DEVAM EDERDI -
    // bagi koparilir, sayfanin kendisine DOKUNULMAZ.
    const orphan = await pool
      .request()
      .query(
        `UPDATE portal_elements SET parent_key = NULL WHERE parent_key = 'navgroup:kaynaklar'`
      );
    const detached = orphan.rowsAffected?.[0] || 0;
    if (removed || detached) {
      console.log(
        `[DB] "Yardimci Araclar" temizligi: ${removed} element silindi, ${detached} sayfanin bagi koparildi.`
      );
    }
  } catch (err) {
    console.warn('[DB] "Yardimci Araclar" nav grubu temizlenemedi:', err.message);
  }
}

// BMW HUB GRUBU (2026-11-08, kullanici): "Nobetciler ve OCO takvimini, Envanter ve Denetim'i BMW Hub'in
// altina koy; Envanter'i genel erisime kapat, simdilik yalniz Admin'ler gorsun."
// Seed yalniz EKSIK satiri ekler; mevcut kurulumda parent_key / etiket / default_visible eski kalirdi.
// Tek seferlik (isaret portal_config_blobs). Envanter: default_visible=0 + role=User allow silinir
// (Denetim'in 2026-09-17 kapanisiyla ayni). Admin'in tek tek verdigi kullanici / grup kurallari
// DOKUNULMAZ. Bos kalan eski gruplar (envanter, operasyon) ve onlara bagli gorunurluk satirlari silinir.
async function moveToBmwHub(pool) {
  const MARK = 'migration:bmwhub-grubu-2026-11-08';
  try {
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (done.recordset.length) {
      return;
    }
    const sira = { BmwHub: 1, Envanter: 2, Denetim: 3, Nöbet: 4, OcoTakvimi: 5 };
    for (const [k, o] of Object.entries(sira)) {
      await pool
        .request()
        .input('k', k)
        .input('o', o)
        .query(
          `UPDATE portal_elements SET parent_key = 'navgroup:bmwhub', sort_order = @o WHERE element_key = @k`
        );
    }
    await pool
      .request()
      .query(`UPDATE portal_elements SET label = N'Açık İşler' WHERE element_key = 'BmwHub'`);
    await pool
      .request()
      .query(`UPDATE portal_elements SET default_visible = 0 WHERE element_key = 'Envanter'`);
    await pool
      .request()
      .query(
        `DELETE FROM portal_element_visibility WHERE element_key = 'Envanter' AND principal_type = 'role' AND principal_id = 'User'`
      );
    await pool
      .request()
      .query(
        `UPDATE page_visibility SET roles = 'Admin' WHERE page_name IN ('Envanter', 'Denetim')`
      );
    for (const g of ['navgroup:envanter', 'navgroup:operasyon']) {
      const kalan = await pool
        .request()
        .input('g', g)
        .query(`SELECT COUNT(*) AS n FROM portal_elements WHERE parent_key = @g`);
      if (Number(kalan.recordset[0].n) > 0) {
        console.warn(`[DB] ${g} bos degil (admin tasimis olabilir); grup SILINMEDI.`);
        continue;
      }
      await pool
        .request()
        .input('g', g)
        .query(`DELETE FROM portal_element_visibility WHERE element_key = @g`);
      await pool
        .request()
        .input('g', g)
        .query(`DELETE FROM portal_elements WHERE element_key = @g`);
    }
    await pool
      .request()
      .input('n', MARK)
      .input('d', JSON.stringify({ at: new Date().toISOString() }))
      .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, @d)`);
    console.log(
      '[DB] BMW Hub grubu: Envanter, Denetim, Nobet, OCO Takvimi tasindi; Envanter yalniz Admin.'
    );
  } catch (err) {
    console.warn('[DB] BMW Hub grubu migration uygulanamadi:', err.message);
  }
}

// REBOOT KONTROLU / RETIREMENT MENU SIRASI (2026-11-13, kullanici): iki yeni sayfa BMW Hub grubunda Acik Isler'in
// HEMEN ALTINDA. Seed yalniz eksik satiri ekler ve mevcut kurulumda Envanter=2, Denetim=3 ... zaten dolu; ayni
// sort_order'da sira belirsizdir. Tek seferlik (isaret portal_config_blobs): Acik Isler'in (BmwHub) sirasindan
// SONRAKI grup sayfalari 2 kaydirilir, yeni iki sayfa araya girer. Adminin elle verdigi goreli sira korunur; yeni
// sayfalar baska gruba tasinmissa (admin) dokunulmaz. Gorunurluk kurallarina dokunmaz.
async function placeBmwHubFlowPages(pool) {
  const MARK = 'migration:bmwhub-reboot-retirement-sira-2026-11-13';
  const YENI = ['RebootKontrolu', 'Retirement'];
  try {
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (done.recordset.length) {
      return;
    }
    const r = await pool
      .request()
      .query(
        `SELECT element_key, sort_order FROM portal_elements WHERE parent_key = 'navgroup:bmwhub' AND element_type = 'page'`
      );
    const satirlar = r.recordset || [];
    const acik = satirlar.find((x) => x.element_key === 'BmwHub');
    const yeniler = YENI.filter((k) => satirlar.some((x) => x.element_key === k));
    if (!acik || yeniler.length !== YENI.length) {
      // Isaret YAZILMAZ: seed bir sonraki aciliste eksigi ekler, sira o zaman duzelir.
      console.warn(
        '[DB] BMW Hub Reboot Kontrolu / Retirement sirasi: Acik Isler ya da yeni sayfa grupta yok; atlandi.'
      );
      return;
    }
    const taban = Number(acik.sort_order) || 0;
    await pool
      .request()
      .input('t', taban)
      .query(
        `UPDATE portal_elements SET sort_order = sort_order + 2
          WHERE parent_key = 'navgroup:bmwhub' AND element_type = 'page'
            AND element_key NOT IN ('BmwHub', 'RebootKontrolu', 'Retirement') AND sort_order > @t`
      );
    for (const [i, k] of YENI.entries()) {
      await pool
        .request()
        .input('k', k)
        .input('o', taban + 1 + i)
        .query(
          `UPDATE portal_elements SET sort_order = @o WHERE element_key = @k AND parent_key = 'navgroup:bmwhub'`
        );
    }
    await pool
      .request()
      .input('n', MARK)
      .input('d', JSON.stringify({ at: new Date().toISOString() }))
      .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, @d)`);
    console.log('[DB] BMW Hub: Reboot Kontrolu ve Retirement Acik Isler altina siralandi.');
  } catch (err) {
    console.warn('[DB] BMW Hub Reboot Kontrolu / Retirement sirasi uygulanamadi:', err.message);
  }
}

// URUN SORGU MENU SIRASI (2026-12-07, kullanici: "IP/Sunucu Sorgu gibi Urun Sorgu eklemek istiyorum"): yeni sayfa
// BMW Hub grubunda IP/Sunucu Sorgu'nun HEMEN ALTINDA. Seed yalniz eksik satiri ekler; mevcut kurulumda sonraki
// sayfalarin sort_order'i dolu, ayni degerde sira belirsiz. Tek seferlik (isaret portal_config_blobs): IpSorgu'dan
// SONRAKI grup sayfalari 1 kaydirilir, UrunSorgu araya girer. placeBmwHubFlowPages'ten SONRA calisir (o da sira
// kaydirir). Iki sayfadan biri grupta yoksa (seed basarisiz / admin tasidi) dokunulmaz, isaret yazilmaz.
async function placeUrunSorgu(pool) {
  const MARK = 'migration:bmwhub-urun-sorgu-sira-2026-12-07';
  try {
    const done = await pool
      .request()
      .input('n', MARK)
      .query(`SELECT 1 FROM portal_config_blobs WHERE name = @n`);
    if (done.recordset.length) {
      return;
    }
    const r = await pool
      .request()
      .query(
        `SELECT element_key, sort_order FROM portal_elements WHERE parent_key = 'navgroup:bmwhub' AND element_type = 'page'`
      );
    const satirlar = r.recordset || [];
    const ip = satirlar.find((x) => x.element_key === 'IpSorgu');
    const urun = satirlar.find((x) => x.element_key === 'UrunSorgu');
    if (!ip || !urun) {
      console.warn(
        '[DB] BMW Hub Urun Sorgu sirasi: IP/Sunucu Sorgu ya da Urun Sorgu grupta yok; atlandi.'
      );
      return;
    }
    const taban = Number(ip.sort_order) || 0;
    await pool
      .request()
      .input('t', taban)
      .query(
        `UPDATE portal_elements SET sort_order = sort_order + 1
          WHERE parent_key = 'navgroup:bmwhub' AND element_type = 'page'
            AND element_key NOT IN ('IpSorgu', 'UrunSorgu') AND sort_order > @t`
      );
    await pool
      .request()
      .input('k', 'UrunSorgu')
      .input('o', taban + 1)
      .query(
        `UPDATE portal_elements SET sort_order = @o WHERE element_key = @k AND parent_key = 'navgroup:bmwhub'`
      );
    await pool
      .request()
      .input('n', MARK)
      .input('d', JSON.stringify({ at: new Date().toISOString() }))
      .query(`INSERT INTO portal_config_blobs (name, data) VALUES (@n, @d)`);
    console.log('[DB] BMW Hub: Urun Sorgu IP/Sunucu Sorgu altina siralandi.');
  } catch (err) {
    console.warn('[DB] BMW Hub Urun Sorgu sirasi uygulanamadi:', err.message);
  }
}

async function migratePageParentKeysToNavGroups(pool) {
  const pageToGroup = {
    Dashboard: 'navgroup:genel',
    Envanter: 'navgroup:bmwhub',
    Denetim: 'navgroup:bmwhub',
    LogX: 'navgroup:otomasyon',
    OpsX: 'navgroup:otomasyon',
    FileX: 'navgroup:otomasyon',
    Nöbet: 'navgroup:bmwhub',
    Linkler: 'navgroup:kaynaklar',
    'Self Service': 'navgroup:otomasyon',
    Ansible: 'navgroup:otomasyon',
    Performance: 'navgroup:performance',
    'AI Analist': 'navgroup:ai',
    Admin: 'navgroup:admin'
  };
  try {
    for (const [pageKey, groupKey] of Object.entries(pageToGroup)) {
      await pool
        .request()
        .input('p', pageKey)
        .input('g', groupKey)
        .query(
          `UPDATE portal_elements SET parent_key = @g WHERE element_key = @p AND parent_key IS NULL`
        );
    }
  } catch (err) {
    console.warn('[DB] Sayfa -> nav-grup parent_key gocurulemedi:', err.message);
  }
}

async function setupTables() {
  let pool;
  try {
    pool = await getPool();
  } catch {
    console.warn('[DB] Tablo kurulumu atlandi — MSSQL baglantisi yok.');
    return;
  }
  if (!pool) {
    console.warn('[DB] Tablo kurulumu atlandi — MSSQL pool null.');
    return;
  }

  for (const { name, sql } of TABLES) {
    try {
      const exists = await pool
        .request()
        // TABLE_SCHEMA IN ('dbo', SCHEMA_NAME()): DEV ortami ayni TBMWANS icinde ayri SEMADA (dev)
        // calisir (bkz. docs/DEV-PROD.md); filtre olmasa dev, prod'un dbo tablosunu gorup
        // kendi semasinda CREATE'i atlar ve ilk sorguda "Invalid object name" alirdi.
        .query(
          `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = '${name}' AND TABLE_SCHEMA IN ('dbo', SCHEMA_NAME())`
        );
      if (!exists.recordset.length) {
        await pool.request().query(sql);
        console.log(`[DB] Tablo olusturuldu: ${name}`);
      }
    } catch (err) {
      console.warn(`[DB] Tablo olusturulamadi (${name}):`, err.message);
    }
  }

  // Denetim tablolarina scan_date indeksi (2026-09-21, Nginx Audit 30 sn zaman asimi) —
  // arka planda, boot'u bloklamaz; olan indekse dokunmaz.
  setTimeout(() => {
    require('./external-indexes.cjs')
      .ensureExternalIndexes(pool)
      .then((done) => {
        if (done.length) {
          console.log(`[DB] ${done.length} indeks olusturuldu: ${done.join(', ')}`);
        }
      })
      .catch((err) => console.warn('[DB] Indeks kontrolu basarisiz:', err.message));
  }, 15000);

  await seedPlaybookRegistry(pool);
  await seedEnvSuffixMap(pool);
  await seedPageVisibility(pool);
  await seedPortalElements(pool);
  await openAppHubToUsers(pool);
  await migratePageParentKeysToNavGroups(pool);
  // 2026-09-19: Yardimci Araclar / Faydali Linkler menuden kaldirildi (bkz. elements.ts)
  await removeKaynaklarNavGroup(pool);
  await moveToBmwHub(pool);
  await placeBmwHubFlowPages(pool);
  await placeUrunSorgu(pool);
  await removeMovedDenetimTabs(pool);
  await removeRetiredAdminTabs(pool);
  await removeRetiredPages(pool);
  await allowMultipleCisOverrides(pool);
  // removeKaynaklarNavGroup ARTIK CAGRILMIYOR (2026-09-07): "Linkler" sayfasi geri
  // acildi. Cagri kalsaydi kayit HER ACILISTA silinir, sayfa her restart'ta menuden
  // duser ve sebebi hicbir yerde gorunmezdi. Fonksiyon SILINMEDI — ileride yeniden
  // kaldirilmak istenirse tek satirla geri acilir.
  await seedMaskRules(pool);
  await seedAwxServersFromEnv(pool);
  await seedSplunkProducts(pool);
  await seedInventoryHistoryConfig(pool);
  await seedSelfServiceGroups(pool);

  // NOT: OCP katalog seed'i BURADA DEGIL, setupTables'in EN SONUNDA calisir — kullandigi
  // kolonlar (api_url, vault_credential_key, source, terminal_host) asagidaki ALTER
  // dongusuyle ekleniyor. Burada calistirilsaydi her INSERT "Invalid column name" ile
  // patlar, hatalar yutulur ve "yapildi" isareti yine de yazilirdi → katalog KALICI
  // OLARAK BOS kalirdi.

  // Not: Eski portal_config_blobs uzlastirmasi (config-mirror.cjs) kaldirildi — store'lar
  // artik normalize tablolara dogrudan yazar; blob'lar yalnizca her store'un kendi
  // tek-seferlik goc adiminda (tablo bosken) okunur. Blob satirlari geri donus emniyeti
  // icin silinmez ama bir daha guncellenmez.

  // ── Olu tablolari dusur (eski port-1111 LogX proxy'sinden kalma) ──────────────
  // logx_sessions ve logx_permissions inventory_hosts'a FOREIGN KEY tutuyor; bu yuzden
  // bir inventory_hosts satiri silinmek istendiginde "DELETE conflicted with REFERENCE
  // constraint FK__logx_sess__..." hatasi veriyordu. Bu tablolara YENI kodda hicbir yerde
  // yazilmiyor/okunmuyor (LogX v2 tamamen farkli tablolar kullaniyor) — guvenle
  // dusurulurler. DROP idempotent: tablo yoksa sessizce atlanir.
  for (const deadTable of ['logx_sessions', 'logx_permissions']) {
    try {
      const exists = await pool
        .request()
        .query(
          `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = '${deadTable}' AND TABLE_SCHEMA IN ('dbo', SCHEMA_NAME())`
        );
      if (exists.recordset.length) {
        await pool.request().query(`DROP TABLE ${deadTable}`);
        console.log(`[DB] Olu tablo dusuruldu: ${deadTable} (eski LogX proxy kalintisi)`);
      }
    } catch (err) {
      console.warn(`[DB] Olu tablo dusurulemedi (${deadTable}):`, err.message);
    }
  }

  // KULLANICI ADI NORMALIZASYONU (2026-09-26): rol override'lari eskiden kullanicinin
  // YAZDIGI bicimde kaydediliyordu ("OrnekKisi"), okuma ise kucuk harfle yapiliyordu. Harf
  // duyarli bir collation'da satir bulunamiyor ve kullanici rolunu sessizce kaybediyor.
  // Kod artik iki tarafta da kucuk harf kullaniyor; mevcut satirlar da bir kez duzeltilir.
  // Cakisma olursa (hem 'OrnekKisi' hem 'ornekkisi' varsa) BUYUK harfli olan SILINMEZ,
  // dokunulmadan birakilir ve loglanir - veri kaybetmektense gorunur kalsin.
  try {
    const dup = await pool.request().query(`
      SELECT a.username FROM user_role_overrides a
       WHERE a.username <> LOWER(a.username)
         AND EXISTS (SELECT 1 FROM user_role_overrides b WHERE b.username = LOWER(a.username))`);
    for (const r of dup.recordset || []) {
      console.warn(
        `[DB] user_role_overrides: '${r.username}' icin kucuk harfli satir ZATEN VAR - elle temizlenmeli.`
      );
    }
    const upd = await pool.request().query(`
      UPDATE user_role_overrides SET username = LOWER(username)
       WHERE username <> LOWER(username)
         AND NOT EXISTS (SELECT 1 FROM user_role_overrides b WHERE b.username = LOWER(user_role_overrides.username))`);
    if (upd.rowsAffected?.[0]) {
      console.log(
        `[DB] user_role_overrides: ${upd.rowsAffected[0]} kullanici adi kucuk harfe cevrildi.`
      );
    }
    const vis = await pool.request().query(`
      UPDATE portal_element_visibility SET principal_id = LOWER(principal_id)
       WHERE principal_type <> 'role' AND principal_id <> LOWER(principal_id)`);
    if (vis.rowsAffected?.[0]) {
      console.log(
        `[DB] portal_element_visibility: ${vis.rowsAffected[0]} principal kucuk harfe cevrildi.`
      );
    }
  } catch (err) {
    console.warn('[DB] kullanici adi normalizasyonu atlandi:', err.message);
  }

  // Alter existing tables to add missing columns
  const alters = [
    // Oturum modeli (2026-10-02): oturum iptali `sess` JSON'unda LIKE yerine sutunla
    // eslesir; Faz D "aktif oturumlarim" listesi de buradan okur. Portalin KENDI
    // tablosu, NULL'a izin veren sutun = yalnizca meta veri islemi. Indeks YOK
    // (tablo kucuk; dis DB'de otomatik indeks dersi).
    {
      table: 'portal_sessions',
      col: 'username',
      sql: `ALTER TABLE portal_sessions ADD username NVARCHAR(256) NULL`
    },
    {
      table: 'portal_sessions',
      col: 'created_at',
      sql: `ALTER TABLE portal_sessions ADD created_at DATETIME2 NULL`
    },
    {
      table: 'portal_sessions',
      col: 'last_seen_at',
      sql: `ALTER TABLE portal_sessions ADD last_seen_at DATETIME2 NULL`
    },
    {
      // Yuk Testi gece kuyrugu (2026-11-03): gecici hata geri cekilmesi. Tablo ilk surumle kurulduysa eklenir
      // (NULL'a izin veren sutun = yalniz meta veri islemi).
      table: 'nginx_loadtest_kuyruk_ogeler',
      col: 'sonraki_deneme_at',
      sql: `ALTER TABLE nginx_loadtest_kuyruk_ogeler ADD sonraki_deneme_at DATETIME2 NULL`
    },
    // Yuk Testi kuyruk duraklatma (2026-11-04): gece kuyrugu tablosu kurulu ortamlarda eklenir (NULL'a izin veren
    // sutun = yalniz meta veri islemi).
    {
      table: 'nginx_loadtest_kuyruk',
      col: 'duraklat_at',
      sql: `ALTER TABLE nginx_loadtest_kuyruk ADD duraklat_at DATETIME2 NULL`
    },
    {
      table: 'nginx_loadtest_kuyruk',
      col: 'duraklatan',
      sql: `ALTER TABLE nginx_loadtest_kuyruk ADD duraklatan NVARCHAR(100) NULL`
    },
    {
      // Uygulama Envanteri (2026-11-05): kutuphane setinin BOYUTSUZ izi ("ayni surum, farkli dosya" karari).
      // Eski setlerde NULL kalir; eslenik analizi set satirlarindan hesaplayip yazar.
      table: 'ear_envanter_kutuphane_setleri',
      col: 'surum_izi',
      sql: `ALTER TABLE ear_envanter_kutuphane_setleri ADD surum_izi CHAR(32) NULL`
    },
    // Uygulama Envanteri tarayici surum 2 (2026-11-06): kokteki .ear disi girdiler, JBoss domain.xml /
    // host.xml ozeti ve EAR -> JVM eslemesi (JSON). Eski satirlarda NULL = olculmedi.
    {
      table: 'ear_envanter_hostlari',
      col: 'kok_girdileri',
      sql: `ALTER TABLE ear_envanter_hostlari ADD kok_girdileri NVARCHAR(MAX) NULL`
    },
    {
      table: 'ear_envanter_hostlari',
      col: 'xml_ozeti',
      sql: `ALTER TABLE ear_envanter_hostlari ADD xml_ozeti NVARCHAR(MAX) NULL`
    },
    // Faz 2 (2026-11-06): calisan JVM'lerin deployment durumu (JBoss CLI; istege bagli). NULL = olculmedi.
    {
      table: 'ear_envanter_hostlari',
      col: 'deployment_ozeti',
      sql: `ALTER TABLE ear_envanter_hostlari ADD deployment_ozeti NVARCHAR(MAX) NULL`
    },
    // Faz W (2026-11-07): web katmani (Apache / IHS config, soketler, IP'ler, log ozeti; istege bagli). NULL = olculmedi.
    {
      table: 'ear_envanter_hostlari',
      col: 'web_ozeti',
      sql: `ALTER TABLE ear_envanter_hostlari ADD web_ozeti NVARCHAR(MAX) NULL`
    },
    // Faz A (2026-11-07): baglanti goruntusu (istege bagli) ve WebSphere serverindex.xml ozeti. NULL = olculmedi.
    {
      table: 'ear_envanter_hostlari',
      col: 'baglanti_ozeti',
      sql: `ALTER TABLE ear_envanter_hostlari ADD baglanti_ozeti NVARCHAR(MAX) NULL`
    },
    {
      table: 'ear_envanter_hostlari',
      col: 'was_ozeti',
      sql: `ALTER TABLE ear_envanter_hostlari ADD was_ozeti NVARCHAR(MAX) NULL`
    },
    {
      table: 'ear_envanter_uygulamalari',
      col: 'xml_eslesme',
      sql: `ALTER TABLE ear_envanter_uygulamalari ADD xml_eslesme NVARCHAR(MAX) NULL`
    },
    {
      // SPA Tasima Plani (2026-09-26): ekibin BEYANI - uygulama kullanimda mi?
      // Olcum (access log) ayri durur; bu alan ekibin dedigi seydir.
      table: 'nginx_migration_tracking',
      col: 'in_use',
      sql: `ALTER TABLE nginx_migration_tracking ADD in_use NVARCHAR(16) NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'in_use_by',
      sql: `ALTER TABLE nginx_migration_tracking ADD in_use_by NVARCHAR(128) NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'in_use_at',
      sql: `ALTER TABLE nginx_migration_tracking ADD in_use_at DATETIME2 NULL`
    },
    {
      // Production Tasimalari > eski sunucudan tanim silme (2026-09-14; ekran 2026-11-30
      // kaldirildi, kolon ve veri kalir): job damgasi.
      table: 'nginx_migration_tracking',
      col: 'delete_job_id',
      sql: `ALTER TABLE nginx_migration_tracking ADD delete_job_id INT NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'delete_requested_at',
      sql: `ALTER TABLE nginx_migration_tracking ADD delete_requested_at DATETIME2 NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'delete_requested_by',
      sql: `ALTER TABLE nginx_migration_tracking ADD delete_requested_by NVARCHAR(128) NULL`
    },
    {
      // Tanim job'inin SONUCU ekrana yansisin (2026-09-18): AWX durumu + hangi (servis, location)
      // olusturuldu. Basarili job, taramanin (nginx_config_audit) dogrulamasina kadar
      // location cipinde "olusturuldu" olarak gorunur.
      table: 'nginx_migration_tracking',
      col: 'config_job_status',
      sql: `ALTER TABLE nginx_migration_tracking ADD config_job_status NVARCHAR(20) NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'config_job_finished_at',
      sql: `ALTER TABLE nginx_migration_tracking ADD config_job_finished_at DATETIME2 NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'config_service',
      sql: `ALTER TABLE nginx_migration_tracking ADD config_service NVARCHAR(64) NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'config_location',
      sql: `ALTER TABLE nginx_migration_tracking ADD config_location NVARCHAR(512) NULL`
    },
    {
      table: 'nginx_migration_tracking',
      col: 'delete_job_status',
      sql: `ALTER TABLE nginx_migration_tracking ADD delete_job_status NVARCHAR(20) NULL`
    },
    // ScaleX kesif sure kirilimi (PR-O). Portalin KENDI, 30 gunle budanan kucuk
    // tablosu; NULL kolon eklemek SQL Server'da yalnizca meta veri degisikligi
    // (satir yeniden yazilmaz, log buyumez — bkz. dis DB DDL olayi).
    {
      table: 'scalex_discovery_timing',
      col: 'queue_ms',
      sql: `ALTER TABLE scalex_discovery_timing ADD queue_ms INT NULL`
    },
    {
      table: 'scalex_discovery_timing',
      col: 'boot_ms',
      sql: `ALTER TABLE scalex_discovery_timing ADD boot_ms INT NULL`
    },
    {
      table: 'scalex_discovery_timing',
      col: 'prep_ms',
      sql: `ALTER TABLE scalex_discovery_timing ADD prep_ms INT NULL`
    },
    {
      table: 'scalex_discovery_timing',
      col: 'transport_ms',
      sql: `ALTER TABLE scalex_discovery_timing ADD transport_ms INT NULL`
    },
    {
      table: 'scalex_discovery_timing',
      col: 'publish_ms',
      sql: `ALTER TABLE scalex_discovery_timing ADD publish_ms INT NULL`
    },
    {
      table: 'scalex_discovery_timing',
      col: 'job_ms',
      sql: `ALTER TABLE scalex_discovery_timing ADD job_ms INT NULL`
    },
    {
      // MEVCUT KURULUMLAR ICIN — CREATE TABLE bloku tablo zaten varsa hic calismaz.
      table: 'scalex_operations',
      col: 'username_groups',
      sql: `ALTER TABLE scalex_operations ADD username_groups NVARCHAR(MAX) NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'stopped_by_groups',
      sql: `ALTER TABLE scalex_state_mirror ADD stopped_by_groups NVARCHAR(MAX) NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'restore_attempts',
      sql: `ALTER TABLE scalex_state_mirror ADD restore_attempts INT NOT NULL DEFAULT 0`
    },
    {
      table: 'scalex_state_mirror',
      col: 'last_restore_at',
      sql: `ALTER TABLE scalex_state_mirror ADD last_restore_at DATETIME2 NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'last_restore_error',
      sql: `ALTER TABLE scalex_state_mirror ADD last_restore_error NVARCHAR(1000) NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'live_spec',
      sql: `ALTER TABLE scalex_state_mirror ADD live_spec INT NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'live_ready',
      sql: `ALTER TABLE scalex_state_mirror ADD live_ready INT NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'live_absent',
      sql: `ALTER TABLE scalex_state_mirror ADD live_absent BIT NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'resolved_at',
      sql: `ALTER TABLE scalex_state_mirror ADD resolved_at DATETIME2 NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'durum_kodu',
      sql: `ALTER TABLE scalex_state_mirror ADD durum_kodu NVARCHAR(40) NULL`
    },
    {
      table: 'scalex_state_mirror',
      col: 'durum_detay',
      sql: `ALTER TABLE scalex_state_mirror ADD durum_detay NVARCHAR(2000) NULL`
    },
    {
      // Self Service ekip bazli erisim (2026-10-26, bkz. server/ansible/ss-erisim.cjs).
      // NULL = bu ozellikten onceki kayit: enabled=1 ise "herkes" sayilir (davranis degismez).
      table: 'ansible_ss_items',
      col: 'access_mode',
      sql: `ALTER TABLE ansible_ss_items ADD access_mode NVARCHAR(16) NULL`
    },
    {
      table: 'ansible_ss_items',
      col: 'access_groups',
      sql: `ALTER TABLE ansible_ss_items ADD access_groups NVARCHAR(MAX) NULL`
    },
    {
      // MEVCUT kurulumlar icin: ansible_awx_servers zaten varsa CREATE TABLE blogu
      // hic calismaz ve kolon sessizce eksik kalir; getServers() 'invalid column' alir.
      table: 'ansible_awx_servers',
      col: 'api_prefix',
      sql: `ALTER TABLE ansible_awx_servers ADD api_prefix NVARCHAR(100) NULL`
    },
    {
      // MEVCUT KURULUMLAR ICIN. Kolonu yalnizca `CREATE TABLE`a eklemek YETMEZ:
      // tablo zaten varsa o blok hic calismaz ve alan sessizce eksik kalir —
      // `purpose`/`how_to_use` yazan API her kayitta "invalid column" alirdi.
      table: 'portal_links',
      col: 'purpose',
      sql: `ALTER TABLE portal_links ADD purpose NVARCHAR(MAX) NULL`
    },
    {
      table: 'portal_links',
      col: 'how_to_use',
      sql: `ALTER TABLE portal_links ADD how_to_use NVARCHAR(MAX) NULL`
    },
    {
      table: 'inventory_hosts',
      col: 'server_type',
      sql: `ALTER TABLE inventory_hosts ADD server_type NVARCHAR(50) DEFAULT 'generic'`
    },
    {
      // Job-tipi basina hangi AWX sunucusunun (1..9 yapilandirilmis) kullanilacagini
      // belirler — NULL ise mevcut tek-legacy-AWX davranisi korunur (geriye uyumlu).
      table: 'ansible_playbook_registry',
      col: 'awx_server_id',
      sql: `ALTER TABLE ansible_playbook_registry ADD awx_server_id INT NULL`
    },
    {
      table: 'logx_audit_logs',
      col: 'prev_hash',
      sql: `ALTER TABLE logx_audit_logs ADD prev_hash NVARCHAR(64)`
    },
    {
      table: 'logx_audit_logs',
      col: 'entry_hash',
      sql: `ALTER TABLE logx_audit_logs ADD entry_hash NVARCHAR(64)`
    },
    {
      // actions.md #3 (Bolum C) — soft-delete/aktiflik icin, DELETE yerine toggle.
      table: 'logx_env_suffix_map',
      col: 'is_active',
      sql: `ALTER TABLE logx_env_suffix_map ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      // actions.md #11 (Bolum J) — kaynak tipi (playbook nereden geliyor: AWX template'i /
      // repo dosyasi / harici script). Serbest metin, admin ekraninda bir Select ile sunulur.
      table: 'ansible_playbook_registry',
      col: 'source_type',
      sql: `ALTER TABLE ansible_playbook_registry ADD source_type NVARCHAR(50) NOT NULL DEFAULT 'awx_template'`
    },
    {
      // Onceden yalniz dosya basindaki yorumda belgeleniyordu ("salt-okunur tanilama
      // playbook'lari") — artik gercek, admin tarafindan gorulebilir/duzenlenebilir bir alan.
      table: 'ansible_playbook_registry',
      col: 'is_readonly',
      sql: `ALTER TABLE ansible_playbook_registry ADD is_readonly BIT NOT NULL DEFAULT 1`
    },
    {
      // page_visibility.roles ile ayni CSV-rol deseni ('User,Admin' | 'Admin') — ayri bir
      // tabloya cikarmayi gerektirmeyecek kadar basit bir gorunurluk ihtiyaci.
      table: 'ansible_playbook_registry',
      col: 'visibility',
      sql: `ALTER TABLE ansible_playbook_registry ADD visibility NVARCHAR(200) NOT NULL DEFAULT 'User,Admin'`
    },
    {
      table: 'ansible_playbook_registry',
      col: 'sort_order',
      sql: `ALTER TABLE ansible_playbook_registry ADD sort_order INT NOT NULL DEFAULT 0`
    },
    {
      // actions.md #8 (Bolum G) — gercek /api/v2/ping/ sonucu kalici hale getirilir, boylece
      // "son kontrol zamani" restart sonrasi da (bir sonraki canli kontrole kadar) gosterilebilir.
      table: 'ansible_awx_servers',
      col: 'last_checked_at',
      sql: `ALTER TABLE ansible_awx_servers ADD last_checked_at DATETIME2 NULL`
    },
    {
      table: 'ansible_awx_servers',
      col: 'last_status',
      sql: `ALTER TABLE ansible_awx_servers ADD last_status NVARCHAR(20) NULL`
    },
    {
      table: 'ansible_awx_servers',
      col: 'last_response_ms',
      sql: `ALTER TABLE ansible_awx_servers ADD last_response_ms INT NULL`
    },
    {
      // actions.md #9 (Bolum H) — soft-delete + kim/ne zaman olusturdu + gercek baglanti testi sonucu.
      table: 'ansible_ocp_clusters',
      col: 'is_active',
      sql: `ALTER TABLE ansible_ocp_clusters ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'ansible_ocp_clusters',
      col: 'created_at',
      sql: `ALTER TABLE ansible_ocp_clusters ADD created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()`
    },
    {
      table: 'ansible_ocp_clusters',
      col: 'created_by',
      sql: `ALTER TABLE ansible_ocp_clusters ADD created_by NVARCHAR(255) NULL`
    },
    {
      table: 'ansible_ocp_clusters',
      col: 'last_checked_at',
      sql: `ALTER TABLE ansible_ocp_clusters ADD last_checked_at DATETIME2 NULL`
    },
    {
      table: 'ansible_ocp_clusters',
      col: 'connection_status',
      sql: `ALTER TABLE ansible_ocp_clusters ADD connection_status NVARCHAR(20) NULL`
    },
    {
      // OCP dinamik yapi: bastion artik CLUSTER seviyesinde tanimlanabilir. NULL ise
      // ocp_terminal_host_map(tenant,env) fallback'i gecerlidir (bkz. logx/v2/admin.cjs
      // resolveTerminalHosts) — mevcut kurulumlar hicbir davranis degisikligi gormez.
      table: 'ocp_cluster_index',
      col: 'terminal_host',
      sql: `ALTER TABLE ocp_cluster_index ADD terminal_host NVARCHAR(255) NULL`
    },
    // ── Katalog birlestirme: ansible_ocp_clusters alanlari ocp_cluster_index'e tasinir ──
    // Portalda IKI ayri OCP katalogu vardi: ocp_cluster_index (env/tenant/cluster_name —
    // LogX/OpsX/Telnet sihirbazlari) ve ansible_ocp_clusters (URL/token/jump_host — Ansible
    // Info ekrani + AI pod-status). Ortak anahtarlari yoktu. Asagidaki kolonlar ikinciyi
    // birincinin icinde temsil edebilmek icindir; hepsi NULL'lanabilir, mevcut satirlar
    // etkilenmez. `legacy_id` goc idempotentligini saglar (ayni satir iki kez tasinmaz).
    {
      table: 'ocp_cluster_index',
      col: 'display',
      sql: `ALTER TABLE ocp_cluster_index ADD display NVARCHAR(150) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'api_url',
      sql: `ALTER TABLE ocp_cluster_index ADD api_url NVARCHAR(500) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'console_url',
      sql: `ALTER TABLE ocp_cluster_index ADD console_url NVARCHAR(500) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'token',
      sql: `ALTER TABLE ocp_cluster_index ADD token NVARCHAR(MAX) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'description',
      sql: `ALTER TABLE ocp_cluster_index ADD description NVARCHAR(MAX) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'default_namespace',
      sql: `ALTER TABLE ocp_cluster_index ADD default_namespace NVARCHAR(150) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'created_by',
      sql: `ALTER TABLE ocp_cluster_index ADD created_by NVARCHAR(255) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'last_checked_at',
      sql: `ALTER TABLE ocp_cluster_index ADD last_checked_at DATETIME2 NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'connection_status',
      sql: `ALTER TABLE ocp_cluster_index ADD connection_status NVARCHAR(20) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'legacy_id',
      sql: `ALTER TABLE ocp_cluster_index ADD legacy_id NVARCHAR(64) NULL`
    },
    // Ansible katalogunda tenant (platform) kavrami yoktu; ortak agacta yerini bulabilmesi
    // icin eklendi. Bos birakilirsa kayit '_atanmadi' tenant'i ile PASIF aynalanir.
    {
      table: 'ansible_ocp_clusters',
      col: 'tenant',
      sql: `ALTER TABLE ansible_ocp_clusters ADD tenant NVARCHAR(100) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'source',
      sql: `ALTER TABLE ocp_cluster_index ADD source NVARCHAR(20) NULL`
    },
    // ── OCP katalogunun AWX inventory dosyasindan bagimsizlastirilmasi ──────────
    // Playbook'lar cluster URL/parolasini AWX'teki openshift_inventory_vars.yaml'dan
    // okuyordu; artik URL portaldan gelir. PAROLA ASLA DB'YE GIRMEZ — yalnizca hangi
    // vault anahtarinin (credentials.yaml icindeki svcac_gar / svcac_das / svcac_gtek ...)
    // kullanilacaginin ADI tutulur; playbook parolayi lookup('vars', <ad>) ile cozer.
    {
      table: 'ocp_cluster_index',
      col: 'vault_credential_key',
      sql: `ALTER TABLE ocp_cluster_index ADD vault_credential_key NVARCHAR(128) NULL`
    },
    // `oc login --username=...` degeri. Playbook'lar bunu AWX'teki
    // openshift_inventory_vars.yaml icindeki `username` degiskeninden okuyordu; o dosya
    // AWX'te YOK ve uretimde TUM cluster'lar "'username' is undefined" ile dustu
    // (2026-08-09). Artik cluster satirinin kendi degeri kullanilir; bos ise
    // Admin > OCP Calistirma Ayarlari'ndaki genel varsayilan devreye girer.
    {
      table: 'ocp_cluster_index',
      col: 'ocp_username',
      sql: `ALTER TABLE ocp_cluster_index ADD ocp_username NVARCHAR(128) NULL`
    },
    // Periyodik besleme job'inin cluster basina son durumu (tanilama icin).
    {
      table: 'ocp_cluster_index',
      col: 'last_synced_at',
      sql: `ALTER TABLE ocp_cluster_index ADD last_synced_at DATETIME2 NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'sync_status',
      sql: `ALTER TABLE ocp_cluster_index ADD sync_status NVARCHAR(32) NULL`
    },
    {
      table: 'ocp_cluster_index',
      col: 'sync_error',
      sql: `ALTER TABLE ocp_cluster_index ADD sync_error NVARCHAR(1000) NULL`
    },
    // actions.md #13 (Bolum L) — Tablo Takma Adlari eksik alanlar.
    {
      table: 'inventory_table_aliases',
      col: 'schema_name',
      sql: `ALTER TABLE inventory_table_aliases ADD schema_name NVARCHAR(128) NULL`
    },
    {
      table: 'inventory_table_aliases',
      col: 'description',
      sql: `ALTER TABLE inventory_table_aliases ADD description NVARCHAR(500) NULL`
    },
    {
      table: 'inventory_table_aliases',
      col: 'is_active',
      sql: `ALTER TABLE inventory_table_aliases ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'inventory_table_aliases',
      col: 'language',
      sql: `ALTER TABLE inventory_table_aliases ADD language NVARCHAR(10) NOT NULL DEFAULT 'tr'`
    },
    {
      table: 'inventory_table_aliases',
      col: 'sort_order',
      sql: `ALTER TABLE inventory_table_aliases ADD sort_order INT NOT NULL DEFAULT 0`
    },
    // actions.md #14 (Bolum M) — rol override kaynagi/aciklamasi + soft-delete + denetim izi.
    {
      table: 'user_role_overrides',
      col: 'source_type',
      sql: `ALTER TABLE user_role_overrides ADD source_type NVARCHAR(20) NOT NULL DEFAULT 'manual'`
    },
    {
      table: 'user_role_overrides',
      col: 'ldap_role',
      sql: `ALTER TABLE user_role_overrides ADD ldap_role NVARCHAR(50) NULL`
    },
    {
      table: 'user_role_overrides',
      col: 'is_active',
      sql: `ALTER TABLE user_role_overrides ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'user_role_overrides',
      col: 'created_by',
      sql: `ALTER TABLE user_role_overrides ADD created_by NVARCHAR(255) NULL`
    },
    {
      table: 'user_role_overrides',
      col: 'created_at',
      sql: `ALTER TABLE user_role_overrides ADD created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()`
    },
    {
      table: 'user_role_overrides',
      col: 'description',
      sql: `ALTER TABLE user_role_overrides ADD description NVARCHAR(500) NULL`
    },
    {
      table: 'user_role_overrides',
      col: 'last_applied_at',
      sql: `ALTER TABLE user_role_overrides ADD last_applied_at DATETIME2 NULL`
    },
    // actions.md #15 (Bolum N) — kullanilmayan metadata JSON blob'u yerine gercek alanlar.
    {
      table: 'portal_elements',
      col: 'description',
      sql: `ALTER TABLE portal_elements ADD description NVARCHAR(500) NULL`
    },
    {
      table: 'portal_elements',
      col: 'created_at',
      sql: `ALTER TABLE portal_elements ADD created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()`
    },
    // actions.md #6 (Bolum E) — Nobet: dinamik kaynak + restart-hayatta-kalan kalici cache.
    {
      table: 'duty_roster',
      col: 'duty_group',
      sql: `ALTER TABLE duty_roster ADD duty_group NVARCHAR(100) NULL`
    },
    {
      table: 'duty_roster',
      col: 'team',
      sql: `ALTER TABLE duty_roster ADD team NVARCHAR(100) NULL`
    },
    {
      table: 'duty_roster',
      col: 'service',
      sql: `ALTER TABLE duty_roster ADD service NVARCHAR(100) NULL`
    },
    {
      table: 'duty_roster',
      col: 'is_active',
      sql: `ALTER TABLE duty_roster ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'duty_roster',
      col: 'data_source',
      sql: `ALTER TABLE duty_roster ADD data_source NVARCHAR(20) NOT NULL DEFAULT 'manual'`
    },
    // actions.md #5 (Bolum D) — selfservice_tabs artik sabit 'section' string'i yerine
    // gercek bir selfservice_groups satirina baglanir (bkz. server/selfservice/store.cjs
    // migrateSectionsToGroupsIfNeeded). 'section' kolonu SILINMEZ (geriye-donuk okuma icin).
    {
      table: 'selfservice_tabs',
      col: 'group_id',
      sql: `ALTER TABLE selfservice_tabs ADD group_id NVARCHAR(64) NULL`
    },
    {
      table: 'selfservice_tabs',
      col: 'is_active',
      sql: `ALTER TABLE selfservice_tabs ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'selfservice_tabs',
      col: 'icon',
      sql: `ALTER TABLE selfservice_tabs ADD icon NVARCHAR(50) NULL`
    },
    {
      table: 'selfservice_subtabs',
      col: 'is_active',
      sql: `ALTER TABLE selfservice_subtabs ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'selfservice_items',
      col: 'service_type',
      sql: `ALTER TABLE selfservice_items ADD service_type NVARCHAR(50) NULL`
    },
    {
      table: 'selfservice_items',
      col: 'visibility',
      sql: `ALTER TABLE selfservice_items ADD visibility NVARCHAR(200) NOT NULL DEFAULT 'User,Admin'`
    },
    {
      table: 'selfservice_items',
      col: 'is_active',
      sql: `ALTER TABLE selfservice_items ADD is_active BIT NOT NULL DEFAULT 1`
    },
    {
      table: 'selfservice_items',
      col: 'awx_template_ref',
      sql: `ALTER TABLE selfservice_items ADD awx_template_ref INT NULL`
    },
    {
      table: 'selfservice_items',
      col: 'awx_server_ref',
      sql: `ALTER TABLE selfservice_items ADD awx_server_ref INT NULL`
    },
    {
      table: 'selfservice_items',
      col: 'form_schema_ref',
      sql: `ALTER TABLE selfservice_items ADD form_schema_ref NVARCHAR(255) NULL`
    },
    {
      table: 'selfservice_items',
      col: 'permission_info',
      sql: `ALTER TABLE selfservice_items ADD permission_info NVARCHAR(500) NULL`
    },
    // Admin, onay bekleyen bir Smart talebini iptal ederken GEREKCE yazabilir
    // (2026-08-20, kullanici talebi). error_message'a yazilmadi: o alan SISTEM
    // hatalarini tasiyor, burasi INSANIN yazdigi bir not - ikisini ayni kolonda
    // birlestirmek "otomasyon mu patladi yoksa biri mi iptal etti" ayrimini kaybettirirdi.
    // cancelled_by ayrica tutulur: talebi ACAN kullanici (username) ile IPTAL EDEN
    // admin farkli kisilerdir.
    // YALNIZ `CREATE TABLE`a yazmak YETMEZ: mevcut kurulumlarda kolon HIC
    // olusmaz ve sorgular sessizce patlar (bu depoda defalarca yasandi).
    // Reboot Kontrolu AWX alimi (2026-11-17, reboot-check-awx.cjs): AWX'te (workflow ya da elle) kosan
    // reboot_check islerinden acilan kayit kaynak='AWX' (NULL = Portal); ayni workflow'un once/sonra
    // islerini eslestirmek icin workflow isinin numarasi.
    {
      table: 'reboot_checks',
      col: 'kaynak',
      sql: `ALTER TABLE reboot_checks ADD kaynak NVARCHAR(8) NULL`
    },
    {
      table: 'reboot_checks',
      col: 'awx_workflow_id',
      sql: `ALTER TABLE reboot_checks ADD awx_workflow_id INT NULL`
    },
    {
      table: 'oco_scheduled_launches',
      col: 'owner_groups',
      sql: `ALTER TABLE oco_scheduled_launches ADD owner_groups NVARCHAR(MAX) NULL`
    },
    {
      table: 'oco_scheduled_launches',
      col: 'cancelled_by',
      sql: `ALTER TABLE oco_scheduled_launches ADD cancelled_by NVARCHAR(200) NULL`
    },
    {
      table: 'oco_scheduled_launches',
      col: 'cancel_note',
      sql: `ALTER TABLE oco_scheduled_launches ADD cancel_note NVARCHAR(1000) NULL`
    },
    {
      table: 'oco_scheduled_launches',
      col: 'awx_schedule_id',
      sql: `ALTER TABLE oco_scheduled_launches ADD awx_schedule_id INT NULL`
    },
    {
      // Zamanlanmis is Smart onayi gerektirdiginde acilan biletin ID'si
      // (status = 'PENDING_APPROVAL'). Onay gelince smart poller bu ID uzerinden
      // OCO kaydini LAUNCHED'a tasir — aksi halde kayit sonsuza dek asili kalirdi.
      table: 'oco_scheduled_launches',
      col: 'smart_ticket_id',
      sql: `ALTER TABLE oco_scheduled_launches ADD smart_ticket_id INT NULL`
    },
    {
      // OCO PENCERESINE ZAMANLAMA (kullanici karari 2026-10-06): "OCO'daki tarih ve saate
      // gore uygulama stop adimi baslar". PROD hedefte onay verildiginde is HEMEN kosmaz;
      // OCO'nun kesinti penceresi acilinca retirement poller'i tetikler. `window_end`
      // pencerenin SONU: o an gectiyse is BASLATILMAZ (OCO kaydi kacirilmistir).
      table: 'retirement_targets',
      col: 'scheduled_at',
      sql: `ALTER TABLE retirement_targets ADD scheduled_at DATETIME2 NULL`
    },
    {
      table: 'retirement_targets',
      col: 'window_end',
      sql: `ALTER TABLE retirement_targets ADD window_end DATETIME2 NULL`
    },
    {
      // DELETE ADIMI: ayri is numarasi ve zamani. STOP'un alanlariyla karistirilmaz -
      // "hangi is neyi yapti" sorusu kaydin kendisinden yanitlanabilsin.
      table: 'retirement_targets',
      col: 'delete_job_id',
      sql: `ALTER TABLE retirement_targets ADD delete_job_id INT NULL`
    },
    {
      table: 'retirement_targets',
      col: 'deleted_at',
      sql: `ALTER TABLE retirement_targets ADD deleted_at DATETIME2 NULL`
    },
    {
      // WEB KATMANI STOP'TA KALKAR (kullanici karari 2026-10-06). Her web hedefi icin
      // ayri bir apache_retire_vhost isi kosar; sonuclari burada JSON olarak durur
      // (host, serverName, conf dosyasi, is no, sonuc).
      table: 'retirement_targets',
      col: 'web_result_json',
      sql: `ALTER TABLE retirement_targets ADD web_result_json NVARCHAR(MAX) NULL`
    },
    {
      // PLAN AYRINTISI (uretim bulgusu 2026-10-06): app_retirement_stop.yml `set_stats` ile
      // `steps` ve `renamed` listelerini de yayinliyordu ama Portal yalniz tek satirlik
      // RESULT'i sakliyordu. Kullanici plani GOZDEN GECIRMEK icin kosturuyor; "2 paket
      // yeniden adlandirilacak" yeterli degil, HANGI iki paket oldugu gorunmeli - islem
      // geri alinamaz. steps/renamed burada JSON olarak durur.
      table: 'retirement_targets',
      col: 'detail_json',
      sql: `ALTER TABLE retirement_targets ADD detail_json NVARCHAR(MAX) NULL`
    },
    {
      // GERI ALMA (2026-10-07, kullanici): "eger belli bir t sure sonra, uygulama daha
      // silinmeden sorun olursa geri donebilmek icin bir ozellik yapmaliyiz. Uygulamami
      // geri aktif et vs ve yaptigimiz degisiklikler geri alinmali."
      //
      // AYRI IS ALANI, `last_job_id` YENIDEN KULLANILMAZ: poller STOP'u `last_job_id`,
      // DELETE'i `delete_job_id` uzerinden sonuclandiriyor. Geri almayi ayni alana
      // yazmak, yarim kalmis bir STOP'un sonucunu geri alma isinin ciktisiyla okumak
      // demekti (bkz. poller.cjs ADIMLAR).
      table: 'retirement_targets',
      col: 'rollback_job_id',
      sql: `ALTER TABLE retirement_targets ADD rollback_job_id INT NULL`
    },
    {
      table: 'retirement_targets',
      col: 'rolled_back_at',
      sql: `ALTER TABLE retirement_targets ADD rolled_back_at DATETIME2 NULL`
    },
    {
      // ADMIN "BEKLEMEYI ATLA" (2026-10-08): silme 23:00 (TR) penceresinde kosar; admin
      // bekleme yolunu SIMDI sinamak icin tarihi bugune ceker ve bu alani doldurur -
      // zamanlayici o kayitta saati beklemez. Kim/ne zaman: retirement_events 'delete_now'.
      table: 'retirement_records',
      col: 'delete_now_at',
      sql: `ALTER TABLE retirement_records ADD delete_now_at DATETIME2 NULL`
    },
    {
      // DNS SILME TURU (2026-10-09): ad basina 'intranet' (2523535_Delete_6) / 'internet'
      // (349792_Delete). Portal TAHMIN ETMEZ, kullanici secer: {"ad": "intranet", ...}.
      table: 'retirement_targets',
      col: 'delete_now_at',
      sql: `ALTER TABLE retirement_targets ADD delete_now_at DATETIME2 NULL`
    },
    {
      // HEDEF BASINA "BEKLEMEYI ATLA" (2026-10-12, kullanici: "toplu sekilde atlamak yerine tek tek
      // hangi sunucuda yapacaksam onu atlamak istiyorum"). Dolu ise zamanlayici bu hedefi tarih ve
      // 23:00 kurali beklemeden siler; kaydin diger hedefleri kendi tarihlerini bekler.
      table: 'retirement_records',
      col: 'dns_turleri_json',
      sql: `ALTER TABLE retirement_records ADD dns_turleri_json NVARCHAR(MAX) NULL`
    },
    {
      // ON KONTROLUN IZIN LISTESI (2026-10-22, kullanici: on kontrolde yazilanlarin "disinda hicbir
      // seye dokunulmadigindan emin olalim"). {jobId, at, izinler[]}: onayli STOP (elle ya da OCO
      // penceresinde zamanlayici) betige YALNIZ bu listeyi gonderir; betik liste disi islem yapmaz.
      // detail_json'dan AYRI: gercek STOP'un sonucu detail_json'u ezer, onaylanan liste kaybolmamali.
      table: 'retirement_targets',
      col: 'stop_izin_json',
      sql: `ALTER TABLE retirement_targets ADD stop_izin_json NVARCHAR(MAX) NULL`
    },
    {
      // SILME VE GERI ALMA ON KONTROLU (2026-10-22, kullanici: "DELETE ve GERI AL icin de on kontrol listesini
      // yap"). {jobId, at, durum, mesaj, onkontrol[], izinler[], kullanildi}: silme (zamanlayici) ve onayli
      // geri alma betige YALNIZ bu listeyi gonderir; bir on kontrol bir kez kullanilir (bkz. stop-sonuc.cjs).
      table: 'retirement_targets',
      col: 'delete_onkontrol_json',
      sql: `ALTER TABLE retirement_targets ADD delete_onkontrol_json NVARCHAR(MAX) NULL`
    },
    {
      table: 'retirement_targets',
      col: 'rollback_onkontrol_json',
      sql: `ALTER TABLE retirement_targets ADD rollback_onkontrol_json NVARCHAR(MAX) NULL`
    },
    {
      // IN-PLACE ISARETI (2026-10-26, kullanici: "ayni sunucuda JBoss 8 de kesfedilirse giris yapan kisiyi
      // uyaralim ... hicbir sey engellemesin"). Kayit acilirken kesfin `digerSurumler`i JSON dizi olarak
      // yazilir: [] tek kurulum, [8] ayni sunucuda JBoss 8 de var. NULL = alandan once acilmis kayit (bilinmiyor).
      table: 'retirement_targets',
      col: 'diger_surumler',
      sql: `ALTER TABLE retirement_targets ADD diger_surumler NVARCHAR(100) NULL`
    },
    {
      table: 'smart_tickets',
      col: 'cancel_note',
      sql: `ALTER TABLE smart_tickets ADD cancel_note NVARCHAR(1000) NULL`
    },
    {
      table: 'smart_tickets',
      col: 'cancelled_by',
      sql: `ALTER TABLE smart_tickets ADD cancelled_by NVARCHAR(200) NULL`
    },
    {
      // OpsX WAS (2026-10-02): anahtardaki SON islemin AWX bitis zamani (ISO metin). Bu
      // islemden ONCE baslamis kesif /run'da reddedilir (LB cifti: bayat kesifle ikinci
      // host SON_CALISAN uyarisi olmadan indirilmesin). Bkz. server/opsx/was-state.cjs.
      table: 'opsx_was_locks',
      col: 'last_op_finished_at',
      sql: `ALTER TABLE opsx_was_locks ADD last_op_finished_at NVARCHAR(40) NULL`
    },
    {
      // Nginx Yuk Testi tur 2 (2026-10-27): bu kolonlar CREATE TABLE'da da var; tablo onceki bicimiyle
      // bir yerde yaratildiysa da eklensin (poller / kilit sorgulari "Invalid column name" ile dusmesin).
      table: 'nginx_loadtest_kilitleri',
      col: 'bag_turu',
      sql: `ALTER TABLE nginx_loadtest_kilitleri ADD bag_turu NVARCHAR(12) NULL`
    },
    {
      table: 'nginx_loadtest_kosular',
      col: 'kilit_id',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD kilit_id NVARCHAR(64) NULL`
    },
    {
      table: 'nginx_loadtest_kosular',
      col: 'durdur_awx_server_id',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD durdur_awx_server_id INT NULL`
    },
    {
      table: 'nginx_loadtest_kosular',
      col: 'durdur_awx_job_id',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD durdur_awx_job_id INT NULL`
    },
    {
      table: 'nginx_loadtest_kosular',
      col: 'sonuclandirma_denemesi',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD sonuclandirma_denemesi INT NOT NULL CONSTRAINT DF_nlk_sonuclandirma_denemesi DEFAULT 0`
    },
    {
      // Nginx Yuk Testi tur 3 (2026-10-28): elle hedef IP (sunucu | serbest) + wrk motoru. Ozellik
      // itildi, tablo bir ortamda yaratilmis olabilir: mevcut satirlar sunucu / k6 / NULL olur.
      table: 'nginx_loadtest_kosular',
      col: 'hedef_turu',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD hedef_turu NVARCHAR(10) NOT NULL CONSTRAINT DF_nlk_hedef_turu DEFAULT 'sunucu'`
    },
    {
      table: 'nginx_loadtest_kosular',
      col: 'motor',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD motor NVARCHAR(8) NOT NULL CONSTRAINT DF_nlk_motor DEFAULT 'k6'`
    },
    {
      table: 'nginx_loadtest_kosular',
      col: 'plan_uyarilari',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD plan_uyarilari NVARCHAR(2000) NULL`
    },
    {
      // Nginx Yuk Testi tur 4 (2026-11-02): on kontrol / kosunun kullandigi arac seti
      // (nginx_loadtest_araclar.id). Eski satirlar NULL (arac engeli ve "Arac kopyasi" satiri yok).
      table: 'nginx_loadtest_kosular',
      col: 'arac_id',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD arac_id INT NULL`
    },
    {
      // Nginx Yuk Testi tek hedef modeli (2026-11-13): hedefte nginx var mi (playbook olcumu, set_stats hedef_nginx).
      // NULL = eski satir / olculmedi (sunucu satiri nginx sayilir) ya da serbest. On kontrol satiri: on kontrol tespiti;
      // kosu satiri: baslangicta on kontrol satirindan kopya, sonuclandirmada kosu tespiti (set_stats kosu.hedef_nginx).
      table: 'nginx_loadtest_kosular',
      col: 'hedef_nginx',
      sql: `ALTER TABLE nginx_loadtest_kosular ADD hedef_nginx BIT NULL`
    },
    {
      // Nginx Yuk Testi tur 4 D2 (2026-11-02): Admin bir DONE arac setini geri ceker. Tablo onceki
      // surumle yaratilmis olabilir: kolon yoksa eklenir (NULL = geri cekilmemis).
      table: 'nginx_loadtest_araclar',
      col: 'geri_ceken',
      sql: `ALTER TABLE nginx_loadtest_araclar ADD geri_ceken NVARCHAR(100) NULL`
    },
    {
      table: 'nginx_loadtest_araclar',
      col: 'geri_cekme_at',
      sql: `ALTER TABLE nginx_loadtest_araclar ADD geri_cekme_at DATETIME2 NULL`
    },
    // Crypto Hub node degeri (2026-11-03): sifreli yeni deger kolonu (bkz. tablo yorumu).
    {
      table: 'crypto_hub_node_changes',
      col: 'yeni_deger_secret',
      sql: 'ALTER TABLE crypto_hub_node_changes ADD yeni_deger_secret NVARCHAR(MAX) NULL'
    },
    // Crypto Hub OCO penceresi (2026-11-06, D8). Eklenemezse OCO'lu talep node.cjs kapisinda
    // reddedilir; OCO'suz akis eski kolon listesiyle calisir.
    {
      table: 'crypto_hub_node_changes',
      col: 'oco_no',
      sql: 'ALTER TABLE crypto_hub_node_changes ADD oco_no NVARCHAR(32) NULL'
    },
    {
      table: 'crypto_hub_node_changes',
      col: 'oco_pencere_bas',
      sql: 'ALTER TABLE crypto_hub_node_changes ADD oco_pencere_bas DATETIME2 NULL'
    },
    {
      table: 'crypto_hub_node_changes',
      col: 'oco_pencere_son',
      sql: 'ALTER TABLE crypto_hub_node_changes ADD oco_pencere_son DATETIME2 NULL'
    },
    {
      table: 'smart_tickets',
      col: 'approved_at',
      sql: 'ALTER TABLE smart_tickets ADD approved_at DATETIME2 NULL'
    },
    // Server Hub EAR Temizligi TOPLU silme kuyrugu (2026-11-16, server/server-hub/ear-temizlik.cjs). "Sirada" =
    // durum PLAN_HAZIR + sil_istendi_at dolu (durum kumesi ve UX_shet_aktif degismez); toplu_id ayni onayla
    // istenen silmeleri gruplar (tekli silmede NULL). NULL'a izin veren sutun = yalniz meta veri islemi.
    {
      table: 'server_hub_ear_temizlik',
      col: 'toplu_id',
      sql: 'ALTER TABLE server_hub_ear_temizlik ADD toplu_id NVARCHAR(36) NULL'
    },
    {
      table: 'server_hub_ear_temizlik',
      col: 'sil_istendi_at',
      sql: 'ALTER TABLE server_hub_ear_temizlik ADD sil_istendi_at DATETIME2 NULL'
    },
    // Uretimde silme yalniz acik OCO penceresinde (2026-11-22, PR-R): istekte denetlenen numara; kuyruktan
    // baslatmadan once ayni numarayla yeniden denetlenir. Non-Production'da NULL.
    {
      table: 'server_hub_ear_temizlik',
      col: 'oco_no',
      sql: 'ALTER TABLE server_hub_ear_temizlik ADD oco_no NVARCHAR(32) NULL'
    },
    {
      table: 'server_hub_ear_temizlik',
      col: 'sil_isteyen',
      sql: 'ALTER TABLE server_hub_ear_temizlik ADD sil_isteyen NVARCHAR(128) NULL'
    }
  ];

  for (const { table, col, sql } of alters) {
    try {
      const has = await pool
        .request()
        .query(
          `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='${table}' AND COLUMN_NAME='${col}' AND TABLE_SCHEMA IN ('dbo', SCHEMA_NAME())`
        );
      if (!has.recordset.length) {
        await pool.request().query(sql);
        console.log(`[DB] Sutun eklendi: ${table}.${col}`);
      }
    } catch (err) {
      console.warn(`[DB] Sutun eklenemedi (${table}.${col}):`, err.message);
    }
  }

  // Crypto Hub node listesi kalkti (2026-11-03): INSERT artik yeni_node_id yazmiyor. Eski
  // kurulumda kolon NOT NULL kalirsa her talep duserdi -> nullable. Kolon DUSURULMEZ (yikici goc
  // yok, eski satirlarin izi kalir).
  try {
    await pool
      .request()
      .query(
        `IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='crypto_hub_node_changes' AND COLUMN_NAME='yeni_node_id' AND IS_NULLABLE='NO' AND TABLE_SCHEMA IN ('dbo', SCHEMA_NAME())) ALTER TABLE crypto_hub_node_changes ALTER COLUMN yeni_node_id NVARCHAR(64) NULL`
      );
  } catch (err) {
    console.warn('[DB] crypto_hub_node_changes.yeni_node_id nullable yapilamadi:', err.message);
  }

  // group_id sutunu yukaridaki alters dongusunde eklendikten SONRA calismali.
  await migrateSelfServiceSectionsToGroups(pool);

  // Column widening: audit hash sutunlari 'v2:' oneki + 64 hex = 67 karakter gerektirir
  // (v2 hash semasi — bkz. server/logx/audit.cjs)
  const widenings = [
    { table: 'logx_audit_logs', col: 'prev_hash', minLen: 80 },
    { table: 'logx_audit_logs', col: 'entry_hash', minLen: 80 }
  ];
  for (const { table, col, minLen } of widenings) {
    try {
      const info = await pool.request().query(
        `SELECT CHARACTER_MAXIMUM_LENGTH AS len FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_NAME='${table}' AND COLUMN_NAME='${col}' AND TABLE_SCHEMA IN ('dbo', SCHEMA_NAME())`
      );
      const len = info.recordset[0]?.len;
      if (len != null && len > 0 && len < minLen) {
        await pool.request().query(`ALTER TABLE ${table} ALTER COLUMN ${col} NVARCHAR(${minLen})`);
        console.log(`[DB] Sutun genisletildi: ${table}.${col} → NVARCHAR(${minLen})`);
      }
    } catch (err) {
      console.warn(`[DB] Sutun genisletilemedi (${table}.${col}):`, err.message);
    }
  }

  // ── Performans index'leri (olcek — Sprint 4/D3) — idempotent (yoksa olustur) ────
  // Sik filtrelenen/siralanan sutunlar; tablo buyudukce (audit, download, job) sorgulari hizlandirir.
  const indexes = [
    // Kesif her calistirmada (env, tenant, cluster) ile okur.
    {
      name: 'IX_scalexcaps_scope',
      table: 'scalex_cluster_caps',
      cols: 'env, tenant, cluster_name'
    },
    // "Son N kesif" ekraninin tek sorgusu.
    {
      name: 'IX_scalextiming_created',
      table: 'scalex_discovery_timing',
      cols: 'created_at DESC'
    },
    { name: 'IX_audit_created', table: 'logx_audit_logs', cols: 'created_at DESC' },
    { name: 'IX_audit_user_created', table: 'logx_audit_logs', cols: 'username, created_at DESC' },
    { name: 'IX_dl_expires', table: 'logx_v2_downloads', cols: 'expires_at' },
    { name: 'IX_nhh_host_path', table: 'nginx_hub_file_history', cols: 'host, path, seen_at DESC' },
    { name: 'IX_nhh_seen', table: 'nginx_hub_file_history', cols: 'seen_at DESC' },
    { name: 'IX_nhh_pending', table: 'nginx_hub_file_history', cols: 'pending, host' },
    { name: 'IX_dl_token', table: 'logx_v2_downloads', cols: 'token' },
    { name: 'IX_dl_request', table: 'logx_v2_downloads', cols: 'request_id' },
    { name: 'IX_opsxdl_expires', table: 'opsx_dump_downloads', cols: 'expires_at' },
    // ScaleX: "kendi islemlerim" ve "su an durdurulmus" ekranlarinin ana sorgulari.
    { name: 'IX_scalexop_user', table: 'scalex_operations', cols: 'username, created_at' },
    { name: 'IX_scalexop_job', table: 'scalex_operations', cols: 'awx_server_id, awx_job_id' },
    {
      name: 'IX_scalexmirror_scope',
      table: 'scalex_state_mirror',
      cols: 'env, tenant, cluster_name'
    },
    { name: 'IX_opsxdl_token', table: 'opsx_dump_downloads', cols: 'token' },
    { name: 'IX_jobs_request', table: 'logx_v2_jobs', cols: 'request_id' },
    { name: 'IX_req_state', table: 'logx_v2_requests', cols: 'state' },
    { name: 'IX_req_expires', table: 'logx_v2_requests', cols: 'expires_at' },
    { name: 'IX_paudit_created', table: 'portal_audit_logs', cols: 'created_at DESC' },
    {
      name: 'IX_paudit_user_created',
      table: 'portal_audit_logs',
      cols: 'username, created_at DESC'
    },
    { name: 'IX_aimsg_conv', table: 'ai_messages', cols: 'conversation_id, id' },
    { name: 'IX_aiconv_user', table: 'ai_conversations', cols: 'username, updated_at DESC' },
    { name: 'IX_aiusage_created', table: 'ai_usage_log', cols: 'created_at DESC' },
    { name: 'IX_prefs_user', table: 'portal_user_preferences', cols: 'username' },
    { name: 'IX_duty_date', table: 'duty_roster', cols: 'duty_date' },
    { name: 'IX_metrics_captured', table: 'metrics_snapshots', cols: 'captured_at DESC' },
    // Envanter gecmisi: "su an acik satirlar" (snapshot her gece) ve "T anindaki hal"
    // (her ekran acilisinda) sorgularinin ikisi de bu iki indeksten yararlanir.
    { name: 'IX_invhist_open', table: 'inventory_history', cols: 'table_name, valid_to' },
    { name: 'IX_invhist_at', table: 'inventory_history', cols: 'table_name, valid_from, valid_to' },
    { name: 'IX_invhistruns_started', table: 'inventory_history_runs', cols: 'started_at DESC' },
    // Is gecmisi is numarasiyla okunur: Retirement kaydi (loadRecord, 4 sn'de bir /canli) hedeflerin isleri,
    // ss/job-status sahiplik kontrolu (job_id + awx_server_id). Tabloda baska indeks yoktu (tam tarama).
    { name: 'IX_ajh_job', table: 'ansible_job_history', cols: 'job_id, awx_server_id' },
    // Crypto Hub node talepleri: tarama bilet numarasiyla, ekran kiraciya gore okur.
    { name: 'IX_chnc_ticket', table: 'crypto_hub_node_changes', cols: 'smart_ticket_id' },
    {
      name: 'IX_chnc_tenant',
      table: 'crypto_hub_node_changes',
      cols: 'tenant_key, created_at DESC'
    },
    // Yuk Testi: poller/kilit isi numarasiyla, liste hedefe gore, adimlar kosuya gore okunur.
    { name: 'IX_nlk_job', table: 'nginx_loadtest_kosular', cols: 'awx_server_id, awx_job_id' },
    { name: 'IX_nlk_hedef', table: 'nginx_loadtest_kosular', cols: 'hedef_host, created_at' },
    { name: 'IX_nla_kosu', table: 'nginx_loadtest_adimlar', cols: 'kosu_id' },
    // Yuk Testi arac setleri (tur 4): poller is numarasiyla okur.
    { name: 'IX_nlarac_job', table: 'nginx_loadtest_araclar', cols: 'awx_server_id, awx_job_id' },
    // Gece kuyrugu: ogeler kuyruga ve siraya gore okunur.
    { name: 'IX_nlk_hedef', table: 'nginx_loadtest_kuyruk', cols: 'onay_hedefi, durum' },
    { name: 'IX_nlko_kuyruk', table: 'nginx_loadtest_kuyruk_ogeler', cols: 'kuyruk_id, sira' },
    // Uygulama Envanteri: "son durum" host basina MAX(kosu_id); listeler (kosu, host) ile birlesir.
    { name: 'IX_eek_durum', table: 'ear_envanter_kosulari', cols: 'durum, id' },
    { name: 'IX_eek_zaman', table: 'ear_envanter_kosulari', cols: 'zamanlayici_anahtari' },
    { name: 'IX_eep_durum', table: 'ear_envanter_partileri', cols: 'durum, kosu_id' },
    { name: 'IX_eeh_host', table: 'ear_envanter_hostlari', cols: 'host, veri_var, kosu_id' },
    { name: 'IX_eeu_kosu_host', table: 'ear_envanter_uygulamalari', cols: 'kosu_id, host, uyg_no' },
    { name: 'IX_eeu_host_kosu', table: 'ear_envanter_uygulamalari', cols: 'host, kosu_id' },
    { name: 'IX_eeu_ad', table: 'ear_envanter_uygulamalari', cols: 'ad' },
    { name: 'IX_eew_kosu_host', table: 'ear_envanter_warlari', cols: 'kosu_id, host, uyg_no' },
    { name: 'IX_eew_set', table: 'ear_envanter_warlari', cols: 'kutuphane_seti' },
    { name: 'IX_eesk_ad', table: 'ear_envanter_set_kutuphaneleri', cols: 'ad, surum' },
    // BMW Hub: liste durum + son tarihe gore, gecmis ise gore okunur.
    { name: 'IX_bmwis_durum', table: 'bmw_hub_isler', cols: 'durum, son_tarih' },
    { name: 'IX_bmwnot_is', table: 'bmw_hub_notlar', cols: 'is_id, olusturma' },
    // Application Hub: son okuma uygulamaya gore, kaydin tekrari is numarasina gore aranir.
    { name: 'IX_ahoc_app', table: 'app_hub_ocp_canli', cols: 'uygulama, alinma DESC' },
    { name: 'IX_ahoc_job', table: 'app_hub_ocp_canli', cols: 'awx_server_id, awx_job_id' },
    // Application Hub filo: uygulama ekrani ada gore, kosu yazimi cluster'a gore okur.
    { name: 'IX_ahof_app', table: 'app_hub_ocp_filo', cols: 'uygulama' },
    { name: 'IX_ahof_cluster', table: 'app_hub_ocp_filo', cols: 'cluster, namespace' },
    { name: 'IX_ahofk_durum', table: 'app_hub_ocp_filo_kosu', cols: 'durum, id' },
    // Intranet SPA paket kurulumu: ekran son denemeyi uygulamaya gore, yazim tekrari is numarasina gore arar.
    { name: 'IX_spk_app', table: 'spa_paket_kurulum', cols: 'namespace, application, zaman' },
    { name: 'IX_spk_job', table: 'spa_paket_kurulum', cols: 'server_id, job_id' },
    // Server Hub toplu is (2026-11-14): yurutucu durumla, ekran / kilit is + host ile, izleme is numarasiyla okur.
    // OCO ayrinti sayfasi gecmisi OCO numarasina gore, en yeni once okur.
    { name: 'IX_okg_no', table: 'oco_kayit_gecmis', cols: 'oco_no, id DESC' },
    // OCO ek bilgileri ayrinti sayfasinda ve listede OCO numarasina gore okunur.
    { name: 'IX_oeb_no', table: 'oco_ek_bilgi', cols: 'oco_no, tur' },
    { name: 'IX_shti_durum', table: 'server_hub_toplu_isler', cols: 'durum, id' },
    { name: 'IX_shto_is', table: 'server_hub_toplu_ogeler', cols: 'is_id, host, sira' },
    { name: 'IX_shto_jvm', table: 'server_hub_toplu_ogeler', cols: 'host, gen, jvm, durum' },
    { name: 'IX_shto_job', table: 'server_hub_toplu_ogeler', cols: 'awx_server_id, awx_job_id' }
  ];
  for (const { name, table, cols } of indexes) {
    try {
      const exists = await pool
        .request()
        .query(
          `SELECT 1 FROM sys.indexes WHERE name = '${name}' AND object_id = OBJECT_ID('${table}')`
        );
      if (!exists.recordset.length) {
        await pool.request().query(`CREATE INDEX ${name} ON ${table} (${cols})`);
        console.log(`[DB] Index olusturuldu: ${name} ON ${table} (${cols})`);
      }
    } catch (err) {
      console.warn(`[DB] Index olusturulamadi (${name}):`, err.message);
    }
  }

  // ── Crypto Hub node talep kilidi: FILTRELI TEKIL indeks (2026-11-02) ─────────────
  // Genel dongu yalniz duz CREATE INDEX uretir; bu indeks UNIQUE + WHERE ister, ayri blokta.
  // "Kiraci + kilit basina tek acik talep" sozu bu indekse dayanir: POST /node-change indeksi
  // sys.indexes'te (is_unique + has_filter) dogrulamadan talep ACMAZ (fail-closed).
  try {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM sys.indexes WHERE name = 'UX_chnc_acik' AND object_id = OBJECT_ID('crypto_hub_node_changes')`
      );
    if (!exists.recordset.length) {
      await pool
        .request()
        .query(
          `CREATE UNIQUE INDEX UX_chnc_acik ON crypto_hub_node_changes (tenant_key, kilit) WHERE kapandi_at IS NULL`
        );
      console.log('[DB] Index olusturuldu: UX_chnc_acik (filtreli tekil)');
    }
  } catch (err) {
    console.warn('[DB] Index olusturulamadi (UX_chnc_acik):', err.message);
  }

  // -- Yuk Testi gece kuyrugu: kuyruk basina TEK calisan oge (FILTRELI TEKIL, 2026-11-03) --
  // Yurutucunun kosullu sahiplenmesine (kira + NOT EXISTS) ek savunma: iki surec ayni anda sahiplenirse ikincisi
  // UNIQUE ihlali alir ve geri cekilir (server/nginx-loadtest/kuyruk.cjs).
  try {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM sys.indexes WHERE name = 'UX_nlko_calisan' AND object_id = OBJECT_ID('nginx_loadtest_kuyruk_ogeler')`
      );
    if (!exists.recordset.length) {
      await pool
        .request()
        .query(
          `CREATE UNIQUE INDEX UX_nlko_calisan ON nginx_loadtest_kuyruk_ogeler (kuyruk_id) WHERE durum = 'CALISIYOR'`
        );
      console.log('[DB] Index olusturuldu: UX_nlko_calisan (filtreli tekil)');
    }
  } catch (err) {
    console.warn('[DB] Index olusturulamadi (UX_nlko_calisan):', err.message);
  }

  // -- Server Hub toplu is: tur basina TEK aktif is (FILTRELI TEKIL, 2026-11-14) --
  // Ucun "aktif is var mi" okumasina ek savunma: iki admin ayni anda olusturursa ikincisi UNIQUE ihlali alir ve
  // 409 doner (server/server-hub/toplu-autostart.cjs).
  try {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM sys.indexes WHERE name = 'UX_shti_aktif' AND object_id = OBJECT_ID('server_hub_toplu_isler')`
      );
    if (!exists.recordset.length) {
      await pool
        .request()
        .query(
          `CREATE UNIQUE INDEX UX_shti_aktif ON server_hub_toplu_isler (tur) WHERE durum IN ('PLANLANIYOR', 'PLAN_HAZIR', 'CALISIYOR', 'IPTAL_ISTENDI')`
        );
      console.log('[DB] Index olusturuldu: UX_shti_aktif (filtreli tekil)');
    }
  } catch (err) {
    console.warn('[DB] Index olusturulamadi (UX_shti_aktif):', err.message);
  }

  // -- EAR Temizligi: belirsiz sonuc dahil EAR basina tek rezervasyon --
  // Eski index ve satirlar korunur. Gecmisten cakisan kayit varsa yeni index olusmaz;
  // uygulamanin kilitli rezervasyon sorgusu o hedefe yeni kayit acilmasini yine engeller.
  try {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM sys.indexes WHERE name = 'UX_shet_rezervasyon' AND object_id = OBJECT_ID('server_hub_ear_temizlik')`
      );
    if (!exists.recordset.length) {
      await pool
        .request()
        .query(
          `CREATE UNIQUE INDEX UX_shet_rezervasyon ON server_hub_ear_temizlik (host, kok, ad) WHERE durum IN ('PLANLANIYOR', 'PLAN_HAZIR', 'SILINIYOR', 'BELIRSIZ')`
        );
      console.log('[DB] Index olusturuldu: UX_shet_rezervasyon (filtreli tekil)');
    }
  } catch (err) {
    console.warn('[DB] Index olusturulamadi (UX_shet_rezervasyon):', err.message);
  }

  // -- Yuk Testi kayitli test: ad silinmemislerde tekil (FILTRELI TEKIL, 2026-11-04) --
  // Uc adi once sorar; eszamanli iki kayitta ikincisi UNIQUE ihlali alir ve 409 sablon_var doner (sablon.cjs).
  try {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM sys.indexes WHERE name = 'UX_nls_ad' AND object_id = OBJECT_ID('nginx_loadtest_sablonlar')`
      );
    if (!exists.recordset.length) {
      await pool
        .request()
        .query(`CREATE UNIQUE INDEX UX_nls_ad ON nginx_loadtest_sablonlar (ad) WHERE silindi = 0`);
      console.log('[DB] Index olusturuldu: UX_nls_ad (filtreli tekil)');
    }
  } catch (err) {
    console.warn('[DB] Index olusturulamadi (UX_nls_ad):', err.message);
  }

  // -- Self Servis Tasima: kart basina TEK acik kayit (FILTRELI TEKIL, 2026-11-10) --
  // Iki admin ayni servisi ayni anda hazirlar/tasirsa ikincisi UNIQUE ihlali alir ve 409 doner
  // (server/ansible/ss-tasima.cjs tasimaHatasi). IX_ss_migrations_item: kart gecmisi listesi.
  for (const [ad, ddl] of [
    [
      'UX_ss_migrations_acik',
      `CREATE UNIQUE INDEX UX_ss_migrations_acik ON ansible_ss_migrations (item_id) WHERE status IN ('HAZIRLIK','TASINDI')`
    ],
    [
      'IX_ss_migrations_item',
      `CREATE INDEX IX_ss_migrations_item ON ansible_ss_migrations (item_id, id DESC)`
    ]
  ]) {
    try {
      const exists = await pool
        .request()
        .query(
          `SELECT 1 FROM sys.indexes WHERE name = '${ad}' AND object_id = OBJECT_ID('ansible_ss_migrations')`
        );
      if (!exists.recordset.length) {
        await pool.request().query(ddl);
        console.log(`[DB] Index olusturuldu: ${ad}`);
      }
    } catch (err) {
      console.warn(`[DB] Index olusturulamadi (${ad}):`, err.message);
    }
  }

  // ── OCP katalogu ilk kurulumu — EN SONDA ────────────────────────────────────
  // Digerlerinden FARKLI olarak BIR KERELIK calisir (isaret: portal_settings). Sebep:
  // admin bir cluster'i bilerek silerse restart onu geri getirmemeli.
  // BURADA olmasi ZORUNLU: kullandigi kolonlar (api_url, vault_credential_key, source,
  // terminal_host) yukaridaki ALTER dongusunde ekleniyor; seed daha once calisirsa her
  // INSERT "Invalid column name" ile patlar ve katalog kalici olarak bos kalirdi.
  try {
    await require('./ocp-bootstrap-seed.cjs').seedOcpBootstrapOnce();
  } catch (e) {
    console.warn('[DB] OCP katalog seed atlandi:', e.message);
  }
}

module.exports = {
  setupTables,
  PLAYBOOK_REGISTRY_SEED,
  seedPlaybookRegistry,
  MASK_RULES_SEED,
  seedMaskRules,
  _placeBmwHubFlowPages: placeBmwHubFlowPages,
  _placeUrunSorgu: placeUrunSorgu,
  _removeRetiredPages: removeRetiredPages,
  _openAppHubToUsers: openAppHubToUsers,
  _ELEMENT_SEED: ELEMENT_SEED
};
