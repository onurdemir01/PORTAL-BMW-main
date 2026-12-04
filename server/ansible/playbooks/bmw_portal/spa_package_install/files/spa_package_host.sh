#!/bin/bash
# spa_package_host.sh - Intranet SPA paket kurulumu: tek uygulamayi BIR Nginx sunucusuna ilk kez
# kurar (Artifactory'den paket + uygulamanin OCP route'undaki /config'ten application.json). www
# olarak kosar.
#
# Mevcut deployment betikleri YENIDEN YAZILMAZ, cagrilir (/vhosting/HYSUXSCRIPTS):
#   nginx_pre_deployment -> nginx_unzip -> nginx_configuration -> nginx_syntax_check -> nginx_reload
#   -> (dogrulama) -> nginx_cleanup_backup; her biri `prod <ns> <app> <surum> portal / <job_no>`.
# Ilk kurulumda nginx_rollback.sh yedek bulamaz (49): geri alma = nginx_delete.sh <ns> <app>.
#
# Girdi (ortam degiskeni):
#   SPI_MODE plan|apply   SPI_NS   SPI_APP   SPI_VERSION   SPI_JOB_NO (sayisal)
#   SPI_ZIP_URL  https://.../<ns>/<app>/<surum>.zip (sir degil; curl'e komut satirindan verilir)
#   SPI_CONFIG_URLS  bosluk ayrimli 1..3 adres, her biri https://<route host>/config (tekil). OCP'de
#     kosan pod'daki nginx ayni configuration_template ile /config -> config.json (= ConfigMap'teki
#     application.json) sunar. Sirayla denenir; ilk gecerli JSON NESNESI alinir.
#   SPI_MAX_ZIP_MB (512)  SPI_DOWNLOAD_TIMEOUT sn (600)  SPI_INSECURE 1 -> curl -k (paket ve /config)
#   SPI_STEP_TIMEOUT sn (900): her deployment betigi icin sure siniri
#   SPI_VERIFY_WAIT sn (60) / SPI_VERIFY_INTERVAL sn (2): reload sonrasi dogrulamada gecici kod (000/404/502/503)
#     bu sure boyunca yeniden denenir (reload yarisi; asagida verify_path). Playbook vermez, varsayilan gecerli.
#   SPI_HTTPS_PROXY (istege bagli) http://<vekil>:<port>[/] (port zorunlu): yalniz paket HEAD ve indirme bu vekilden
#     gider (curl -x ... --noproxy ''). Bossa dogrudan (--noproxy '*'). /config ve dogrulama HER ZAMAN
#     dogrudan. Ortamdaki http_proxy / https_proxy / all_proxy / no_proxy hicbir istegi etkilemez.
#   SPI_PYTHON: JSON denetimi icin yorumlayici (Ansible'in bu sunucuda buldugu); yoksa
#     /usr/libexec/platform-python, python3, python aranir.
# Test icin yollar: SPI_SCRIPTS_DIR SPI_HYS_ROOT SPI_APP_ROOT SPI_CONF_DIR SPI_CURL SPI_UNZIP SPI_HOSTNAME.
#   SPI_ENV_LOCK_WAIT sn (120): env kipinde ve esitlemede uygulama kilidi en fazla bu kadar beklenir (playbook vermez).
#
# PLAN sunucuya hicbir sey yazmaz (/config icerigi kosuya ozel gecici dizine iner, cikista silinir):
#   - deployment betikleri var mi;
#   - hedef (uygulama dizini, iki conf) YOK mu; biri varsa SKIP "zaten kurulu" (uzerine yazilmaz);
#   - paket dizini /hysdeploy/<ns>/<app> YOK mu; varsa SKIP (pipeline yuklemis olabilir, elle bakilir);
#   - /hysdeploy/<ns> varsa o, yoksa /hysdeploy yazilabilir mi;
#   - paket HEAD 200, Content-Type ZIP (application/zip | application/x-zip-compressed |
#     application/octet-stream; parametre ve harf farki yok sayilir), boyut siniri icinde mi;
#   - /config: HTTP 200, bos degil, en cok 1 MB, HTML degil, gecerli JSON ve JSON NESNESI.
#     Hicbir adres gecmezse FAIL step 'config'. Mesaja adres yazilmaz, yalniz sira numarasi.
# APPLY: plan denetimleri; /hysdeploy/<ns> (yoksa; 777, 1-nginx_pre_deployment.sh ile ayni kural:
# pipeline yukleyicisi orada yeni uygulama dizini acabilsin) ve /hysdeploy/<ns>/<app> acilir;
# indirme (.part -> unzip -t -> kokte index.html -> <surum>.zip), application.json (/config'ten
# cekilen icerik birebir); kurulumdan HEMEN once hedefler yeniden denetlenir; deployment betikleri,
# / (index.html) ve /config 200 (/ready DENETLENMEZ: sablonda dizine alias, nginx her zaman 301 doner;
# job 3590287), cleanup_backup.
#
# Geri alma:
#   - indirme / zip / application.json / yeniden denetim hatasi: yalniz bu betigin yazdigi dosyalar
#     silinir; bu betigin actigi dizinler bos kaldiysa silinir (nginx_delete.sh CAGRILMAZ).
#   - deployment adimi / dogrulama hatasi: nginx_delete.sh YALNIZ hedef bu kosunun ise cagrilir
#     (uygulama dizininde .version == surum; ya da dizin yok ve var olan conf'lar bu uygulamanin
#     dizinini / app conf'unu gosteriyor). Hedef hic olusmadiysa yalniz indirilen dosyalar silinir.
#     Aksi halde hicbir seye dokunulmaz, mesaj elle incelemeyi soyler.
#
# Cikti: log satirlari, en sonda TEK satir `RESULT<TAB>status<TAB>step<TAB>mesaj`.
#   status OK | PLAN_OK | SKIP | FAIL ; exit 0 (OK/PLAN_OK/SKIP) ya da 1 (FAIL).
#   step check|config|download|zip_check|write|pre_deployment|unzip|configuration|syntax_check|reload|
#        verify|cleanup
# Mesajda paket ve /config adresi YAZILMAZ (Portal DB'sine kurum host'u tasinmaz); /config icerigi de
# hicbir satira yazilmaz.
#
# KESINTI (2026-11-24, PR-R; playbook-denetci kaniti): dis `timeout` TERM'u bash'e yollar ama bash on
# plandaki adimi (kendi surec grubundaki ic timeout) bitmeden trap'i calistirmaz; KILL gelince geri alma
# hic kosmaz, sunucuda yarim kurulum kalirdi. Simdi deployment adimlari arka planda baslar ve `wait` ile
# beklenir: TERM / INT trap'i ANINDA calisir, adimi durdurur ve kurulum asamasindaysa undo_install ile
# geri alir (dosya asamasinda undo_files). SIGPIPE ve SIGHUP yok sayilir: ciktiyi okuyan taraf giderse
# (is iptali, SSH kopmasi) betik log satirinda olmez; kurulum ya tamamlanir ya geri alinir.
#
# UYGULAMA .env'i (2026-11-29; CORS'u kapali uretilen uygulamalar): nginx_configuration.sh
# /hysdeploy/<ns>/<app>/.env'i source eder ve CORS map'lerini (ACCESS_CONTROL_ALLOW_ORIGIN / _METHODS /
# _HEADERS / _ALLOW_NULL_ORIGIN) ve NO_CACHE_JS_FILES blogunu ondan uretir; .env yoksa CORS kapali uretilir.
#   SPI_OP install (varsayilan; yukaridaki ilk kurulum) | env (KURULU uygulamanin .env'i, asagida)
#   SPI_ENV_KEYS  verilen yonetilen anahtarlar (bosluk ayrimli; yalniz ENV_ALLOWED)
#   SPI_ENV_<ANAHTAR>  istenen deger; BOS deger = anahtar .env'den silinir; listede olmayan anahtara dokunulmaz
# install + env: .env, application.json'dan sonra ve deployment adimlarindan ONCE yazilir (yalniz yonetilen satirlar).
# env PLAN: kurulu mu (uygulama dizini + iki conf + paket dizini), kurulu surum (.version, nginx_unzip.sh yazar) ==
#   kalem surumu mu (degilse FAIL, hicbir sey degismez), <surum>.zip var mi; yonetilen anahtarlarin mevcut ->
#   istenen farki log satirlarina (diger .env satirlari HICBIR ciktiya yazilmaz). Sunucu conf'u .env'deki
#   origin'i yansitmiyorsa (.env elle duzeltilmis, conf yeniden uretilmemis) de degisiklik sayilir.
#   Yonetilen satir KANONIK degilse (tek tanim, tam olarak KEY='deger' ya da KEY="deger" degil: tirnaksiz, export,
#   tekrarli, CRLF, satir sonu yorumu) deger ayni gorunse de degisiklik sayilir ve KEY='deger' olarak yeniden
#   yazilir: nginx_configuration.sh .env'i SOURCE eder, tirnaksiz a\.b|c\.d bir boru olarak kosar (deger bos),
#   tirnaksiz a\.b ise a.b olur (kacissiz nokta). Kalemde verilmeyen ACCESS_CONTROL_* anahtari kanonik degilse
#   DUR (source sonucu tahmin edilmez; kalemde verin). Conf eskiligi origin / methods / headers / null map
#   satirlarindan okunur (NO_CACHE_JS_FILES conf'ta denetlenmez). Sunucu conf'unun server_name / listen IP'si
#   okunamazsa ya da listen IP `hostname -I` ilk IP'si degilse DUR: nginx_configuration.sh conf'u sablondan
#   yeniden uretir (listen = hostname -I ilk IP).
# env APPLY: uygulama kilidi (nginx_deploy_lock.sh ile ayni: <HYSUXSCRIPTS>/.app.lock/<ns>/<app>; unzip / rollback
#   / delete / toplu sikistirma ile sirali; configuration / syntax_check / reload uygulama kilidi istemez, sunucu
#   kilidini kendileri alir: kilit sirasi uygulama -> sunucu), .env yedegi (.env.bak-<job>; basarida son 3 kalir),
#   birlestirme (yonetilen satirlar degisir, digerleri BIREBIR kalir), atomik yazim (ayni dizinde gecici dosya +
#   mv), nginx_configuration -> nginx_syntax_check -> nginx_reload, dogrulama ('/' 200 ve ilk SOMUT origin
#   seceneginin Access-Control-Allow-Origin yankisi), cleanup_backup (paket dizininde en yeni 3 disindaki zip'leri
#   de siler).
#   Hata: .env yedegi geri, conf'lar nginx_configuration.sh'in aldigi <conf>_<job> yedeklerinden geri,
#   reload -> GERI_ALINDI; geri alma da duserse FAIL. nginx_rollback.sh KULLANILMAZ: uygulama dizini
#   yedegi (<app>_<job>) yalniz nginx_unzip.sh'ta alinir, yoksa 49 ile duser ve sunucu conf'unu (CORS
#   map'leri orada) hic geri almaz. Degisiklik yoksa hicbir sey yazilmaz, reload edilmez (SKIP).
#
# ESITLEME (2026-12-04, Portal SPA Uygulamalari 'Esitle'): SPI_ITEM_OP install (varsayilan) | upgrade. upgrade
# yalniz SPI_OP install iken ve env'siz kalemde gecerlidir; sunucuyu kalem surumune (OpenShift'teki surum) getirir:
#   - uygulama dizini ve iki conf hic yoksa: yukaridaki ILK KURULUM yolu (ayni denetimler, ayni geri alma);
#   - uygulama dizini, iki conf ve paket dizini varsa: GUNCELLEME (asagida);
#   - yalniz bir kismi varsa: FAIL check 'yarim kurulum', hicbir sey degistirilmez.
# GUNCELLEME PLAN (hicbir sey yazmaz): kurulu surum (.version; nginx_unzip.sh yazar, nginx_rollback.sh geri alinan
#   surumu oradan okur) okunur; kalem surumuyle ayniysa SKIP 'zaten hedef surumde'. Bu job'un yedek adlari
#   (<app>_<job>, <conf>_<job>, .application.json.bak-<job>) bos mu; paket dizini ve conf dizinleri yazilabilir mi;
#   conf'lar ve application.json duzenli / okunur mu; paket dizinde <surum>.zip varsa o (unzip -t + kokte
#   index.html; indirilmez), yoksa paket HEAD; /config (ilk kurulumla ayni).
# GUNCELLEME APPLY: indirme (.part -> unzip -t -> kokte index.html -> <surum>.zip; dizinde varsa denetlenip o
#   kullanilir), UYGULAMA KILIDI (env kipiyle ayni; alinamazsa indirilen paket silinir, FAIL check), yedekler
#   (application.json -> .application.json.bak-<job>, iki conf -> <conf>_<job>: nginx_rollback.sh uygulama conf'unu
#   bu addan geri alir; nginx_configuration.sh de ayni adla ayni icerigi yazar), application.json (/config icerigi
#   birebir), kurulu surum yeniden okunur (baska deployment araya girdiyse dur), KILIT BIRAKILIR (unzip ve rollback
#   uygulama kilidini kendileri alir), ardindan pre_deployment -> unzip (nginx_unzip.sh canli dizini <app>_<job>'a tasir: nginx_rollback.sh'in yedegi) ->
#   configuration -> syntax_check -> reload -> dogrulama (.version == surum; '/' ve /config 200, reload yarisi
#   verify_path) -> cleanup_backup.
# GUNCELLEME GERI ALMA (uygulama SILINMEZ, nginx_delete.sh cagrilmaz): <app>_<job> ya da bu job'un rollback izi
#   varsa nginx_rollback.sh (canli dizin + uygulama conf'u); sunucu conf'u (nginx_rollback.sh geri almaz) ve
#   uygulama conf'u <conf>_<job>'dan; application.json yedekten (yoksa yeni dosya silinir); indirilen paket silinir;
#   reload basladiysa syntax_check + reload; .version onceki surum mu denetlenir. Hepsi basarirsa GERI_ALINDI,
#   biri duserse FAIL 'geri alma BASARISIZ'. Indirme / yedek / yazim asamasinda (deployment adimindan once) duserse
#   yalniz bu betigin yazdiklari geri alinir: FAIL.

set -u
export LC_ALL=C
umask 022

SCRIPTS="${SPI_SCRIPTS_DIR:-/vhosting/HYSUXSCRIPTS}"
HYS_ROOT="${SPI_HYS_ROOT:-/hysdeploy}"
APP_ROOT="${SPI_APP_ROOT:-/usr/nginx/applications}"
CONF_DIR="${SPI_CONF_DIR:-/usr/nginx/conf.d}"
CURL="${SPI_CURL:-curl}"
UNZIP="${SPI_UNZIP:-unzip}"

MODE="${SPI_MODE:-}"
NS="${SPI_NS:-}"
APP="${SPI_APP:-}"
VER="${SPI_VERSION:-}"
JOB="${SPI_JOB_NO:-}"
URL="${SPI_ZIP_URL:-}"
MAX_MB="${SPI_MAX_ZIP_MB:-512}"
DL_TIMEOUT="${SPI_DOWNLOAD_TIMEOUT:-600}"
STEP_TIMEOUT="${SPI_STEP_TIMEOUT:-900}"
VERIFY_WAIT="${SPI_VERIFY_WAIT:-60}"
VERIFY_INTERVAL="${SPI_VERIFY_INTERVAL:-2}"
CFG_URLS_RAW="${SPI_CONFIG_URLS:-}"
CFG_MAX=1048576
CFG_TIMEOUT=30

STEP=check
STEP_PID=''
DONE=0
PHASE=none
NS_CREATED=0
HYS_CREATED=0
ZIP_WRITTEN=0
APPJSON_WRITTEN=0
UNDO_MSG=''
UNDO_NOTE=''
CLEANUP_NOTE=''
CFG_URLS=()
CFG_DIR=''
CFG_FILE=''
CFG_IDX=''
PY=''
TLS=()
[[ "${SPI_INSECURE:-0}" == 1 ]] && TLS=(-k)
PKG_PROXY="${SPI_HTTPS_PROXY:-}"
# Girdi kapisindaki spi_proxy_re ile ayni (SPI52): kimlik bilgisi, bosluk, https vekil, gecersiz port gecmez.
PROXY_RE='^http://[A-Za-z0-9.-]{1,253}(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))/?$'
# Paket istekleri: vekil varsa -x + bos --noproxy (ortamdaki no_proxy vekili atlatmasin), yoksa dogrudan.
# PKG_VIA hata mesajina eklenir: vekile mi dogrudan mi gidildigi okunsun (adres yazilmaz).
PKG_NET=(--noproxy '*')
PKG_VIA=''
DIRECT=(--noproxy '*')
REQUIRED_SCRIPTS=(nginx_pre_deployment.sh nginx_unzip.sh nginx_configuration.sh nginx_syntax_check.sh
  nginx_reload.sh nginx_cleanup_backup.sh nginx_delete.sh)
ENV_SCRIPTS=(nginx_configuration.sh nginx_syntax_check.sh nginx_reload.sh nginx_cleanup_backup.sh)
UPGRADE_SCRIPTS=("${REQUIRED_SCRIPTS[@]}" nginx_rollback.sh)

OP="${SPI_OP:-install}"
ITEM_OP="${SPI_ITEM_OP:-install}"
OLD_VER=''
ZIP_TARGET=''
UP_ZIP_EXISTED=0
APPJSON_BAK=''
APPJSON_BACKED=0
APPJSON_REPLACED=0
CONF_BACKUPS=()
ZIP_WHY=''
ENV_KEYS_RAW="${SPI_ENV_KEYS:-}"
# nginx_configuration.sh'in .env'den okudugu anahtarlar (ACCESS_CONTROL_ALLOW_CREDENTIALS okunmaz: origin'den
# turetilir). Girdi kapisindaki spi_env_keys ile ayni (SPI60).
ENV_ALLOWED=(ACCESS_CONTROL_ALLOW_ORIGIN ACCESS_CONTROL_ALLOW_METHODS ACCESS_CONTROL_ALLOW_HEADERS
  ACCESS_CONTROL_ALLOW_NULL_ORIGIN NO_CACHE_JS_FILES)
# Deger desenleri girdi kapisindaki spi_env_*_re ile BIREBIR ayni (SPI60). Origin: '*' ya da '|' ayrimli
# secenekler. Oge: harf / rakam / - _ / kacisli nokta (\.) / :port / sinif [ ] (icinde yalniz a-z A-Z 0-9 araliklari,
# harf / rakam / _ / \. ve sonda -). Niceleyici ? * + yalniz bir ogeden ya da gruptan SONRA. Grup ( | ) tek duzey,
# dengeli, bos secenek yok. Sema, '/', kacissiz nokta, tirnak, $, ters tirnak, bosluk, ^, ic ice grup, (? ve (*
# yok. Neden: betik degeri ~*^https?://( ... )$ icine koyar ve deger hic denetlenmez; [+-z] araligi ya da
# a)|(x dengesiz parantezi her origin'le eslesir (ACAO yankisi + credentials 'true'), *a / (?..) nginx -t'yi dusurur.
ENV_ORIGIN_RE='^([*]|(([A-Za-z0-9_-]|[\\][.]|:[0-9]{1,5}|\[(a-z|A-Z|0-9|[A-Za-z0-9_]|[\\][.])+-?[]])[?*+]?|[(](([A-Za-z0-9_-]|[\\][.]|:[0-9]{1,5}|\[(a-z|A-Z|0-9|[A-Za-z0-9_]|[\\][.])+-?[]])[?*+]?)+([|](([A-Za-z0-9_-]|[\\][.]|:[0-9]{1,5}|\[(a-z|A-Z|0-9|[A-Za-z0-9_]|[\\][.])+-?[]])[?*+]?)+)*[)][?*+]?)+([|](([A-Za-z0-9_-]|[\\][.]|:[0-9]{1,5}|\[(a-z|A-Z|0-9|[A-Za-z0-9_]|[\\][.])+-?[]])[?*+]?|[(](([A-Za-z0-9_-]|[\\][.]|:[0-9]{1,5}|\[(a-z|A-Z|0-9|[A-Za-z0-9_]|[\\][.])+-?[]])[?*+]?)+([|](([A-Za-z0-9_-]|[\\][.]|:[0-9]{1,5}|\[(a-z|A-Z|0-9|[A-Za-z0-9_]|[\\][.])+-?[]])[?*+]?)+)*[)][?*+]?)+)*)$'
# Varsayilan port (tarayici Origin'e yazmaz: eslesme hic olmaz) ve bos grup secenegi.
ENV_ORIGIN_DENY_RE=':(443|80)([^0-9]|$)|[(][|]|[|][)]|[(][)]'
ENV_METHODS_RE='^([*]|[A-Z]+(,[ ]?[A-Z]+)*)$'
ENV_HEADERS_RE='^([*]|[A-Za-z0-9_-]+(,[ ]?[A-Za-z0-9_-]+)*)$'
ENV_NULL_RE='^(true|false)$'
# nginx_configuration.sh'teki no_cache_js_re ile ayni.
ENV_NOCACHE_RE='^[A-Za-z0-9._*+?()|-]+$'
ENV_MAX=2048
ENV_KEYS=()
declare -A ENV_NEW=()
ENV_WHY=''
ENV_FILE=''
ENV_EXISTS=0
ENV_BAK=''
ENV_BACKED=0
ENV_WRITTEN=0
ENV_EFFECTIVE_ORIGIN=''
CHANGED_KEYS=()
CONF_STALE=0
RELOAD_STARTED=0
ROLLBACK_OK=0
LOCK_DIR=''
INSTALLED_VER=''
ENV_FOUND=0
ENV_CUR=''
ENV_CANON=0
CONF_NAME=''
CONF_IP=''
ENV_PRUNE_NOTE=''
ENV_BAK_KEEP=3
HOSTNAME_BIN="${SPI_HOSTNAME:-hostname}"
# nginx_deploy_lock.sh'in uygulama kilidi (NGINX_APP_LOCK_ROOT, varsayilan /vhosting/HYSUXSCRIPTS/.app.lock).
APP_LOCK_ROOT="${NGINX_APP_LOCK_ROOT:-${SCRIPTS}/.app.lock}"
APP_LOCK_ORPHAN="${NGINX_APP_LOCK_SAHIPSIZ:-30}"
ENV_LOCK_WAIT="${SPI_ENV_LOCK_WAIT:-120}"
MUTEX_FD=''

log() { printf '%s\n' "$*"; }

result() {
  local status="$1" step="$2" msg
  msg=$(printf '%s' "$3" | tr -d '\r' | tr '\n\t' '  ' | head -c 900)
  DONE=1
  printf 'RESULT\t%s\t%s\t%s\n' "$status" "$step" "$msg"
}

finish() {
  result "$1" "$2" "$3"
  case "$1" in
    OK | PLAN_OK | SKIP) exit 0 ;;
    *) exit 1 ;;
  esac
}

# -- Geri alma -------------------------------------------------------------------------------------

undo_ns() {
  [[ $NS_CREATED -eq 1 ]] && rmdir -- "$NS_DIR" 2>/dev/null
  return 0
}

# Indirme / zip / application.json / yeniden denetim: yalniz bu betigin yazdiklari silinir; bu
# betigin actigi dizinler yalniz bos kaldiysa silinir (rmdir). Not UNDO_NOTE'a.
undo_files() {
  if [[ $HYS_CREATED -eq 1 ]]; then
    rm -f -- "${HYS_DIR}/.${VER}.zip.part" "${HYS_DIR}/.application.json.spi-new" "${HYS_DIR}/.env.spi-new"
    [[ $ZIP_WRITTEN -eq 1 ]] && rm -f -- "${HYS_DIR}/${VER}.zip"
    [[ $APPJSON_WRITTEN -eq 1 ]] && rm -f -- "${HYS_DIR}/application.json"
    [[ $ENV_WRITTEN -eq 1 ]] && rm -f -- "${HYS_DIR}/.env"
    ZIP_WRITTEN=0
    APPJSON_WRITTEN=0
    ENV_WRITTEN=0
    if rmdir -- "$HYS_DIR" 2>/dev/null; then
      HYS_CREATED=0
    else
      UNDO_NOTE=" (uyari: ${HYS_DIR} bos degil, birakildi)"
    fi
  fi
  undo_ns
}

# Hedef bu kosunun mu? ours | none | <neden>.
install_owner() {
  local v c d found=0
  # Baska bir isin unzip yedegi (<app>_<job>, job bizim degil) varsa ayni surumu kuran baska bir
  # deployment araya girmistir: .version esit olsa da hedef bizim sayilmaz.
  for d in "${APP_DIR}"_*; do
    [[ -d "$d" ]] || continue
    v="${d##*_}"
    if [[ "$v" =~ ^[0-9]+$ && "$v" != "$JOB" ]]; then
      printf 'baska bir isin yedegi var: %s' "${d##*/}"
      return 0
    fi
  done
  if [[ -d "$APP_DIR" && ! -L "$APP_DIR" ]]; then
    v=$(head -c 200 -- "${APP_DIR}/.version" 2>/dev/null | tr -d '\r\n')
    if [[ "$v" == "$VER" ]]; then
      printf 'ours'
    else
      printf '.version %s' "${v:-yok}"
    fi
    return 0
  fi
  if [[ -e "$APP_DIR" || -L "$APP_DIR" ]]; then
    printf 'uygulama yolu dizin degil'
    return 0
  fi
  for c in "$SERVER_CONF" "$APP_CONF"; do
    [[ -e "$c" || -L "$c" ]] || continue
    found=1
    if grep -qF -- "${APP_ROOT}/${NS}/${APP}/" "$c" 2>/dev/null; then
      continue
    fi
    if [[ "$c" == "$SERVER_CONF" ]] && grep -qF -- "application-confs/${APP}-${NS}.conf" "$c" 2>/dev/null; then
      continue
    fi
    printf 'conf baska yeri gosteriyor: %s' "${c##*/}"
    return 0
  done
  if [[ $found -eq 1 ]]; then printf 'ours'; else printf 'none'; fi
}

# Deployment adimi / dogrulama: ilk kurulum oldugu icin geri alma uygulamayi bu sunucudan
# kaldirmaktir, ama YALNIZ hedef bu kosunun ise. Sonuc UNDO_MSG'de.
undo_install() {
  local rc owner
  owner=$(install_owner)
  case "$owner" in
    ours)
      log "== geri alma: nginx_delete.sh ${NS} ${APP}"
      bounded_script "${SCRIPTS}/nginx_delete.sh" "$NS" "$APP"
      rc=$?
      if [[ $rc -eq 0 ]]; then
        undo_ns
        UNDO_MSG='geri alma: nginx_delete.sh rc=0 (uygulama bu sunucudan kaldirildi)'
      else
        UNDO_MSG="geri alma BASARISIZ: nginx_delete.sh rc=${rc} - elle inceleyin (nginx_delete.sh ${NS} ${APP})"
      fi
      ;;
    none)
      undo_files
      UNDO_MSG="geri alma: hedef olusmamisti, indirilen dosyalar silindi${UNDO_NOTE}"
      ;;
    *)
      UNDO_MSG="geri alma yapilmadi: hedef baska bir surec tarafindan degistirilmis (${owner}) - elle inceleyin"
      ;;
  esac
}

on_exit() {
  local rc=$?
  [[ -n "$CFG_DIR" ]] && rm -rf -- "$CFG_DIR"
  # env apply'in gecici dosyalari (kesinti cp ile mv arasina dusebilir); yalniz kilit bizdeyse: plan kilit
  # almaz, baska bir apply'in dosyasini silmesin.
  if [[ -n "$LOCK_DIR" ]]; then
    rm -f -- "${HYS_DIR}/.env.spi-new" "${HYS_DIR}/.env.spi-restore" "${SERVER_CONF}.spi-restore" "${APP_CONF}.spi-restore"
    lock_release
  fi
  [[ $DONE -eq 1 ]] && return 0
  case "$PHASE" in
    files) undo_files ;;
    upfiles) undo_upgrade_files ;;
  esac
  local extra=''
  [[ "$PHASE" == install ]] && extra=" - kurulum yarim kalmis olabilir: nginx_delete.sh ${NS} ${APP} ile geri alin"
  [[ "$PHASE" == env ]] && extra=" - .env / conf yarim kalmis olabilir: .env.bak-${JOB} ve <conf>_${JOB} yedekleriyle elle geri alin"
  [[ "$PHASE" == upgrade || "$PHASE" == uprollback ]] && extra=" - esitleme yarim kalmis olabilir: nginx_rollback.sh prod ${NS} ${APP} ${VER} portal / ${JOB} ve <conf>_${JOB} yedekleriyle elle geri alin"
  result FAIL "$STEP" "beklenmeyen cikis (rc=${rc})${extra}"
}

# TERM / INT (dis sure siniri, is iptali): suren adimi durdur, asamaya gore geri al, TEK RESULT yaz.
# Ikinci sinyal handler'i bolmesin diye sinyaller burada yok sayilir; dis `timeout -k` payi geri almaya
# yetecek kadar genistir (playbook: indirme + adim suresi + 60 sn).
on_term() {
  trap '' TERM INT
  if [[ -n "$STEP_PID" ]]; then
    kill -TERM "$STEP_PID" 2>/dev/null
    wait "$STEP_PID" 2>/dev/null
    STEP_PID=''
  fi
  case "$PHASE" in
    install) fail_install "$STEP" "kesildi (TERM/INT: sure siniri ya da is iptali)" ;;
    env) fail_env "$STEP" "kesildi (TERM/INT: sure siniri ya da is iptali)" ;;
    upgrade) fail_upgrade "$STEP" "kesildi (TERM/INT: sure siniri ya da is iptali)" ;;
    files) fail_files "$STEP" "kesildi (TERM/INT: sure siniri ya da is iptali)" ;;
    upfiles) fail_upfiles "$STEP" "kesildi (TERM/INT: sure siniri ya da is iptali)" ;;
    uprollback) finish FAIL "$STEP" "geri alma sirasinda kesildi (TERM/INT) - elle inceleyin (nginx_rollback.sh prod ${NS} ${APP} ${VER} portal / ${JOB}; <conf>_${JOB} yedekleri)" ;;
    *) finish FAIL "$STEP" "kesildi (TERM/INT: sure siniri ya da is iptali)" ;;
  esac
}
trap on_exit EXIT
trap on_term TERM INT
trap '' PIPE HUP

# Sure sinirli deployment betigi ARKA PLANDA + wait: TERM trap'i adim bitmeden calisabilsin. Deployment
# betikleri SIGPIPE'i varsayilan haliyle alir (bu betigin yok saymasi miras kalmasin); SIGHUP yok sayili kalir:
# kopan baglanti adimi yarida kesmez.
bounded_script() {
  local rc
  (
    trap - PIPE
    exec timeout -k 10 "$STEP_TIMEOUT" bash "$@"
  ) </dev/null 2>&1 &
  STEP_PID=$!
  wait "$STEP_PID"
  rc=$?
  STEP_PID=''
  return $rc
}

# -- Girdi -----------------------------------------------------------------------------------------

validate_inputs() {
  [[ "$MODE" == plan || "$MODE" == apply ]] || finish FAIL check "gecersiz mod"
  [[ "$NS" =~ ^[a-z0-9]([-a-z0-9]*[a-z0-9])?$ && ${#NS} -le 63 ]] || finish FAIL check "gecersiz namespace"
  [[ "$APP" =~ ^[A-Za-z0-9]([-A-Za-z0-9._]*[A-Za-z0-9])?$ && ${#APP} -le 253 ]] || finish FAIL check "gecersiz uygulama adi"
  [[ "$VER" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || finish FAIL check "gecersiz surum"
  [[ "$JOB" =~ ^[0-9]{1,18}$ ]] || finish FAIL check "gecersiz job numarasi"
  [[ "$MAX_MB" =~ ^[1-9][0-9]{0,4}$ ]] || finish FAIL check "gecersiz paket boyut siniri"
  [[ "$DL_TIMEOUT" =~ ^[1-9][0-9]{0,4}$ ]] || finish FAIL check "gecersiz indirme suresi"
  [[ "$STEP_TIMEOUT" =~ ^[1-9][0-9]{0,4}$ ]] || finish FAIL check "gecersiz adim suresi"
  [[ "$VERIFY_WAIT" =~ ^[0-9]{1,3}$ ]] || finish FAIL check "gecersiz dogrulama bekleme suresi"
  [[ "$VERIFY_INTERVAL" =~ ^[1-9][0-9]?$ ]] || finish FAIL check "gecersiz dogrulama araligi"
  [[ "$URL" =~ ^https://[^[:space:]]+$ ]] || finish FAIL check "paket adresi https:// ile baslamiyor"
  if [[ -n "$PKG_PROXY" ]]; then
    [[ "$PKG_PROXY" =~ $PROXY_RE ]] || finish FAIL check "gecersiz paket vekili (http://<host>:<port> olmali, kimlik bilgisi olamaz)"
    PKG_NET=(-x "$PKG_PROXY" --noproxy '')
    PKG_VIA=', vekil ile'
  fi
  [[ "$URL" == *"/${NS}/${APP}/${VER}.zip" ]] || finish FAIL check "paket adresi namespace / uygulama / surumle bitmiyor"
  validate_config_urls
  validate_env
  validate_item_op
}

# Kalem islemi (SPI_ITEM_OP): install | upgrade. upgrade yalniz SPI_OP install iken ve env'siz kalemde (girdi
# kapisindaki 'Item operation format' ile ayni kural); gecerliyse OP=upgrade.
validate_item_op() {
  [[ "$ITEM_OP" == install || "$ITEM_OP" == upgrade ]] || finish FAIL check "gecersiz kalem islemi (install ya da upgrade olmali)"
  [[ "$ITEM_OP" == upgrade ]] || return 0
  [[ "$OP" == install ]] || finish FAIL check "upgrade yalniz spi_op install iken gecerli"
  [[ ${#ENV_KEYS[@]} -eq 0 ]] || finish FAIL check "upgrade kaleminde env olamaz"
  OP=upgrade
}

# -- .env girdisi (girdi kapisiyla ayni kurallar; savunma derinligi) -------------------------------

env_allowed() {
  local a
  for a in "${ENV_ALLOWED[@]}"; do [[ "$a" == "$1" ]] && return 0; done
  return 1
}

# Deger kurali; gecmezse 1 ve ENV_WHY (deger mesaja YAZILMAZ). Bos deger = anahtari sil.
env_value_ok() {
  local k="$1" v="$2" nonascii='[^ -~]' esc='\.' rest
  [[ -z "$v" ]] && return 0
  if [[ "$v" == *$'\n'* || "$v" == *$'\r'* || "$v" == *$'\t'* ]]; then
    ENV_WHY='satir sonu ya da sekme olamaz'
    return 1
  fi
  if [[ "$v" =~ $nonascii ]]; then
    ENV_WHY='ASCII disi karakter olamaz (tipografik tirnak?)'
    return 1
  fi
  case "$v" in
    *"'"* | *'"'* | *'$'* | *'`'*)
      ENV_WHY='tirnak, $ ya da ters tirnak olamaz (.env tek tirnakli yazilir ve source edilir)'
      return 1
      ;;
  esac
  if [[ ${#v} -gt $ENV_MAX ]]; then
    ENV_WHY="en cok ${ENV_MAX} karakter"
    return 1
  fi
  case "$k" in
    ACCESS_CONTROL_ALLOW_ORIGIN)
      [[ "$v" == '*' ]] && return 0
      if [[ "$v" == *://* ]]; then
        ENV_WHY='sema yazilmaz (https:// olmadan; betik degeri ~*^https?://( ... )$ icine koyar)'
        return 1
      fi
      if [[ "$v" == *'||'* || "$v" == '|'* || "$v" == *'|' ]]; then
        ENV_WHY="bos secenek olamaz ('||', basta ya da sonda '|')"
        return 1
      fi
      if [[ "$v" =~ $ENV_ORIGIN_DENY_RE ]]; then
        ENV_WHY="varsayilan port (:443 / :80; tarayici Origin'e yazmaz) ya da bos grup secenegi olamaz"
        return 1
      fi
      rest=${v//"$esc"/}
      if [[ "$rest" == *.* ]]; then
        ENV_WHY='kacissiz nokta her karakterle eslesir: her noktayi \. yazin (alan adi jokeri *. yerine [a-z0-9-]+\.)'
        return 1
      fi
      [[ "$v" =~ $ENV_ORIGIN_RE ]] && return 0
      ENV_WHY='izinli olmayan karakter ya da yapi (oge: harf, rakam, - _ \. :port, [a-z0-9-] sinifi; ? * + yalniz bir ogeden sonra; tek duzey dengeli ( | ) grup)'
      ;;
    ACCESS_CONTROL_ALLOW_METHODS)
      [[ "$v" =~ $ENV_METHODS_RE ]] && return 0
      ENV_WHY='buyuk harfli yontemler virgulle (GET, POST) ya da *'
      ;;
    ACCESS_CONTROL_ALLOW_HEADERS)
      [[ "$v" =~ $ENV_HEADERS_RE ]] && return 0
      ENV_WHY='baslik adlari virgulle (Content-Type, Authorization) ya da *'
      ;;
    ACCESS_CONTROL_ALLOW_NULL_ORIGIN)
      [[ "$v" =~ $ENV_NULL_RE ]] && return 0
      ENV_WHY='true ya da false'
      ;;
    NO_CACHE_JS_FILES)
      [[ "$v" =~ $ENV_NOCACHE_RE ]] && return 0
      ENV_WHY='harf, rakam, . _ - ve | * + ? ( ) (nginx_configuration.sh ile ayni kural)'
      ;;
  esac
  return 1
}

validate_env() {
  local k v name seen=' ' keys=()
  [[ "$OP" == install || "$OP" == env ]] || finish FAIL check "gecersiz islem (install ya da env olmali)"
  [[ -z "$ENV_KEYS_RAW" || "$ENV_KEYS_RAW" =~ ^[A-Z_]+( [A-Z_]+)*$ ]] || finish FAIL check "gecersiz env anahtar listesi"
  read -r -a keys <<<"$ENV_KEYS_RAW"
  for k in ${keys[@]+"${keys[@]}"}; do
    env_allowed "$k" || finish FAIL check "izin verilmeyen env anahtari: ${k} (izinli: ${ENV_ALLOWED[*]})"
    [[ "$seen" != *" ${k} "* ]] || finish FAIL check "env anahtari tekrarli: ${k}"
    seen+="${k} "
    name="SPI_ENV_${k}"
    v="${!name-}"
    env_value_ok "$k" "$v" || finish FAIL check "gecersiz env degeri: ${k} - ${ENV_WHY}"
    ENV_NEW[$k]=$v
  done
  # Yazim sirasi sabit (ENV_ALLOWED sirasi): ayni girdi her zaman ayni .env'i uretir.
  for k in "${ENV_ALLOWED[@]}"; do
    [[ "$seen" == *" ${k} "* ]] && ENV_KEYS+=("$k")
  done
  [[ "$OP" == install || ${#ENV_KEYS[@]} -ge 1 ]] || finish FAIL check "env kipinde en az bir env anahtari gerekir"
}

# SPI_CONFIG_URLS: 1..3 tekil https://<host>/config, TEK bosluk ayrimli, satir sonu yok. Host deseni
# Portal (spa-paket-kurulum.cjs ROUTE_HOST_RE) ve playbook (spi_config_url_re) ile ayni: en az bir nokta,
# harfle baslayan son etiket (IP literal'i, localhost, tek etiketli ad gecmez), en cok 253 karakter.
CFG_URL_RE='https://([A-Za-z0-9-]{1,63}[.])+[A-Za-z][A-Za-z0-9-]{0,62}/config'
validate_config_urls() {
  local u seen=' ' all_re="^${CFG_URL_RE}( ${CFG_URL_RE}){0,2}\$" one_re="^${CFG_URL_RE}\$"
  # Tum deger tek seferde: read -a yalniz ilk satiri okur, satir sonundan sonraki adres sessizce dusmesin.
  [[ "$CFG_URLS_RAW" =~ $all_re ]] || finish FAIL check "config adresleri 1..3 adet, tek bosluk ayrimli https://<host>/config olmali"
  read -r -a CFG_URLS <<<"$CFG_URLS_RAW"
  [[ ${#CFG_URLS[@]} -ge 1 && ${#CFG_URLS[@]} -le 3 ]] || finish FAIL check "config adresi sayisi 1..3 olmali (${#CFG_URLS[@]})"
  for u in "${CFG_URLS[@]}"; do
    [[ "$u" =~ $one_re && ${#u} -le 268 ]] || finish FAIL check "config adresi https://<host>/config bicimine uymuyor"
    [[ "$seen" != *" ${u} "* ]] || finish FAIL check "config adresi tekrarli"
    seen+="${u} "
  done
}

# -- PLAN ------------------------------------------------------------------------------------------

check_scripts() {
  local s missing=()
  for s in "${REQUIRED_SCRIPTS[@]}"; do
    [[ -f "${SCRIPTS}/${s}" ]] || missing+=("$s")
  done
  [[ ${#missing[@]} -eq 0 ]] || finish FAIL check "eksik deployment betigi (${SCRIPTS}): ${missing[*]}"
}

# Var olan hedefler (bosluk ayrimli); yoksa bos.
present_targets() {
  local t out=''
  for t in "$APP_DIR" "$SERVER_CONF" "$APP_CONF"; do
    [[ -e "$t" || -L "$t" ]] && out+="${t} "
  done
  printf '%s' "${out% }"
}

check_targets() {
  local p
  p=$(present_targets)
  [[ -z "$p" ]] || finish SKIP check "zaten kurulu (${p})"
}

check_hys() {
  if [[ -e "$HYS_DIR" || -L "$HYS_DIR" ]]; then
    finish SKIP check "paket dizini zaten var (pipeline yuklemis olabilir); elle bakin (${HYS_DIR})"
  fi
  [[ -L "$NS_DIR" ]] && finish FAIL check "${NS_DIR} sembolik bag"
  if [[ -e "$NS_DIR" ]]; then
    [[ -d "$NS_DIR" ]] || finish FAIL check "${NS_DIR} dizin degil"
    [[ -w "$NS_DIR" && -x "$NS_DIR" ]] || finish FAIL check "${NS_DIR} yazilabilir degil"
  else
    [[ -d "$HYS_ROOT" && -w "$HYS_ROOT" && -x "$HYS_ROOT" ]] || finish FAIL check "${HYS_ROOT} yazilabilir degil"
  fi
}

# HEAD: 200, Content-Type ZIP, Content-Length (varsa) siniri icinde. Yonlendirmede (-L) her
# basliklar blogu kendi degerlerini sifirlar; son blok sayilir. PKG_BYTES'a boyut (bilinmiyorsa bos).
PKG_BYTES=''
check_package() {
  local hdr rc code len ct ct_base
  hdr=$("$CURL" -sSI -g -L --max-redirs 3 --proto '=https' --proto-redir '=https' --max-time 60 \
    "${PKG_NET[@]}" ${TLS[@]+"${TLS[@]}"} "$URL" 2>&1 </dev/null)
  rc=$?
  [[ $rc -eq 0 ]] || finish FAIL check "paket adresine erisilemedi (curl rc=${rc}${PKG_VIA})"
  hdr=$(printf '%s\n' "$hdr" | tr -d '\r')
  code=$(printf '%s\n' "$hdr" | awk '/^HTTP\//{c=$2} END{print c}')
  [[ "$code" == 200 ]] || finish FAIL check "paket bulunamadi ya da erisilemiyor (HTTP ${code:-?})"
  ct=$(printf '%s\n' "$hdr" | awk '/^HTTP\//{t=""} tolower($1)=="content-type:"{sub(/^[^:]*:[ \t]*/, ""); t=$0} END{print t}')
  ct=$(printf '%s' "$ct" | head -c 100)
  ct_base=${ct%%;*}
  ct_base=$(printf '%s' "$ct_base" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')
  case "$ct_base" in
    application/zip | application/x-zip-compressed | application/octet-stream) ;;
    *) finish FAIL check "paket ZIP degil (Content-Type: ${ct:-yok})" ;;
  esac
  len=$(printf '%s\n' "$hdr" | awk '/^HTTP\//{l=""} tolower($1)=="content-length:"{l=$2} END{print l}')
  if [[ "$len" =~ ^[0-9]{1,15}$ ]]; then
    PKG_BYTES=$len
    [[ $len -le $((MAX_MB * 1048576)) ]] || finish FAIL check "paket cok buyuk (${len} bayt > ${MAX_MB} MB)"
  fi
}

# JSON denetimi icin python: SPI_PYTHON (mutlak yol), sonra bilinen adlar. Ansible bu sunucuda
# modul kosturdugu icin bir yorumlayici vardir; bulunamazsa FAIL (yapisal tahmine dusulmez).
find_python() {
  local c
  for c in "${SPI_PYTHON:-}" /usr/libexec/platform-python python3 python; do
    [[ -n "$c" ]] || continue
    if [[ "$c" == /* ]]; then
      [[ -x "$c" ]] || continue
    else
      command -v -- "$c" >/dev/null 2>&1 || continue
    fi
    if "$c" -E -s -c 'import json' </dev/null >/dev/null 2>&1; then
      PY="$c"
      return 0
    fi
  done
  return 1
}

# stdin'deki icerik: 0 JSON nesnesi, 3 JSON ama nesne degil, 2 gecersiz JSON / UTF-8 degil.
JSON_CHECK='import json, sys
data = getattr(sys.stdin, "buffer", sys.stdin).read()
try:
    doc = json.loads(data.decode("utf-8-sig"))
except Exception:
    sys.exit(2)
sys.exit(0 if isinstance(doc, dict) else 3)'

# Tek /config adresi: gecerliyse 0; degilse CFG_WHY'a neden (adres YAZILMAZ).
# Govde stdout'tan head -c ile en cok CFG_MAX+1 bayt alinir: --max-filesize yalniz bilinen boyutta
# (Content-Length) isler, eski curl (8.4 oncesi) chunked yanitta govdeyi kesmez; siniri asan yanit
# boru kapaninca durur (curl rc=23) ve '1 MB ustu' sayilir. Durum kodu -D basliklarindan (son blok).
CFG_WHY=''
fetch_one_config() {
  local url="$1" out="$2" hdr="${2}.hdr" code rc size first
  rm -f -- "$out" "$hdr"
  "$CURL" -sS -g -L --max-redirs 3 --proto '=https' --proto-redir '=https' --max-time "$CFG_TIMEOUT" \
    --max-filesize "$CFG_MAX" "${DIRECT[@]}" ${TLS[@]+"${TLS[@]}"} -D "$hdr" -o - "$url" </dev/null 2>/dev/null \
    | head -c "$((CFG_MAX + 1))" >"$out"
  rc=${PIPESTATUS[0]}
  size=$(wc -c <"$out" 2>/dev/null | tr -d '[:space:]')
  code=$(tr -d '\r' <"$hdr" 2>/dev/null | awk '/^HTTP\//{c=$2} END{print c}')
  rm -f -- "$hdr"
  if [[ $rc -eq 63 || ("$size" =~ ^[0-9]+$ && "$size" -gt "$CFG_MAX") ]]; then
    CFG_WHY='1 MB ustu'
    return 1
  fi
  if [[ $rc -ne 0 ]]; then
    CFG_WHY="erisilemedi (curl rc=${rc})"
    return 1
  fi
  if [[ "$code" != 200 ]]; then
    CFG_WHY="HTTP ${code:-?}"
    return 1
  fi
  if [[ ! "$size" =~ ^[0-9]+$ || "$size" -eq 0 ]]; then
    CFG_WHY='bos yanit'
    return 1
  fi
  first=$(head -c 512 -- "$out" | tr -d '[:space:]' | head -c 1)
  if [[ "$first" == '<' ]]; then
    CFG_WHY='HTML dondu (JSON degil)'
    return 1
  fi
  "$PY" -E -s -c "$JSON_CHECK" <"$out" >/dev/null 2>&1
  rc=$?
  case $rc in
    0) return 0 ;;
    3) CFG_WHY='JSON nesnesi degil (dizi ya da tek deger)' ;;
    *) CFG_WHY='gecerli JSON degil' ;;
  esac
  return 1
}

# /config adresleri sirayla; ilk gecerli JSON nesnesi CFG_FILE'a. Hicbiri gecmezse FAIL config.
check_config() {
  STEP=config
  local i=0 u notes=''
  find_python || finish FAIL config "JSON denetimi icin python bulunamadi"
  CFG_DIR=$(mktemp -d "${TMPDIR:-/tmp}/.spa_package_cfg.XXXXXX" 2>/dev/null) || {
    CFG_DIR=''
    finish FAIL config "gecici dizin acilamadi"
  }
  for u in "${CFG_URLS[@]}"; do
    i=$((i + 1))
    if fetch_one_config "$u" "${CFG_DIR}/config.json"; then
      CFG_FILE="${CFG_DIR}/config.json"
      CFG_IDX=$i
      return 0
    fi
    notes+="${notes:+; }${i}. adres: ${CFG_WHY}"
  done
  rm -f -- "${CFG_DIR}/config.json"
  finish FAIL config "application.json /config'ten alinamadi (${notes})"
}

plan_checks() {
  check_scripts
  check_targets
  check_hys
  check_package
  check_config
}

size_text() {
  if [[ -n "$PKG_BYTES" ]]; then
    printf '%s MB' "$(((PKG_BYTES + 1048575) / 1048576))"
  else
    printf 'boyut bilinmiyor'
  fi
}

# -- APPLY -----------------------------------------------------------------------------------------

fail_files() {
  undo_files
  finish FAIL "$1" "$2${UNDO_NOTE}"
}

prepare_dirs() {
  STEP=download
  PHASE=files
  if [[ ! -d "$NS_DIR" ]]; then
    if mkdir -- "$NS_DIR" 2>/dev/null; then
      NS_CREATED=1
      chmod 0777 -- "$NS_DIR" || fail_files download "${NS_DIR} yukleyiciye yazilabilir yapilamadi"
    elif [[ ! -d "$NS_DIR" ]]; then
      fail_files download "dizin olusturulamadi: ${NS_DIR}"
    fi
  fi
  [[ -L "$NS_DIR" ]] && fail_files download "${NS_DIR} sembolik bag"
  mkdir -- "$HYS_DIR" 2>/dev/null \
    || fail_files download "paket dizini acilamadi ya da kurulum sirasinda baska bir surec acti: ${HYS_DIR}"
  HYS_CREATED=1
}

# Govde stdout'tan head -c ile en cok siniri + 1 bayt alinir (config ile ayni koruma): --max-filesize yalniz
# Content-Length bilinirken isler; eski curl (RHEL 8: 7.61) chunked yanitta govdeyi kesmez, /hysdeploy
# indirme boyunca dolabilirdi. Siniri asan yanit boru kapaninca durur (curl rc=23) ve 'boyut siniri' sayilir.
download() {
  prepare_dirs
  pkg_fetch fail_files "${HYS_DIR}/.${VER}.zip.part"
}

# Paketi $2'ye (.part) indirir; hata $1 ile (fail_files: ilk kurulum, fail_upfiles: esitleme) raporlanir.
pkg_fetch() {
  local fail="$1" part="$2" rc lim=$((MAX_MB * 1048576)) size
  "$CURL" -fsS -g -L --max-redirs 3 --proto '=https' --proto-redir '=https' --max-time "$DL_TIMEOUT" \
    --max-filesize "$lim" "${PKG_NET[@]}" ${TLS[@]+"${TLS[@]}"} -o - "$URL" </dev/null | head -c "$((lim + 1))" >"$part"
  rc=${PIPESTATUS[0]}
  size=$(wc -c <"$part" 2>/dev/null | tr -d '[:space:]')
  if [[ $rc -eq 63 || ("$size" =~ ^[0-9]+$ && "$size" -gt "$lim") ]]; then
    "$fail" download "paket boyut siniri asildi (${MAX_MB} MB)"
  elif [[ $rc -ne 0 ]]; then
    "$fail" download "paket indirilemedi (curl rc=${rc}${PKG_VIA})"
  fi
  [[ -s "$part" ]] || "$fail" download "indirilen paket bos"
}

zip_check() {
  STEP=zip_check
  local part="${HYS_DIR}/.${VER}.zip.part" target="${HYS_DIR}/${VER}.zip"
  "$UNZIP" -tq "$part" </dev/null >/dev/null 2>&1 || fail_files zip_check "paket bozuk (unzip -t basarisiz)"
  "$UNZIP" -Z1 "$part" </dev/null 2>/dev/null | tr -d '\r' | grep -qxE '(\./)?index\.html' \
    || fail_files zip_check "arsiv kokunde index.html yok"
  if [[ -e "$target" || -L "$target" ]]; then
    fail_files zip_check "hedef paket zaten var, uzerine yazilmadi: ${VER}.zip"
  fi
  mv -n -- "$part" "$target" 2>/dev/null
  [[ ! -e "$part" && -f "$target" ]] || fail_files zip_check "paket yerine konamadi"
  ZIP_WRITTEN=1
}

write_appjson() {
  STEP='write'
  local target="${HYS_DIR}/application.json" tmp="${HYS_DIR}/.application.json.spi-new"
  [[ -s "$CFG_FILE" ]] || fail_files write "application.json (/config icerigi) bos"
  cp -- "$CFG_FILE" "$tmp" 2>/dev/null || fail_files write "application.json gecici dosyaya yazilamadi"
  [[ "$(wc -c <"$tmp")" == "$(wc -c <"$CFG_FILE")" ]] || fail_files write "application.json kopyasi eksik yazildi"
  if [[ -e "$target" || -L "$target" ]]; then
    fail_files write "application.json zaten var, uzerine yazilmadi"
  fi
  chmod 0644 -- "$tmp" || fail_files write "application.json izni verilemedi"
  mv -n -- "$tmp" "$target" 2>/dev/null
  [[ ! -e "$tmp" && -f "$target" ]] || fail_files write "application.json yazilamadi"
  APPJSON_WRITTEN=1
}

# Verilen ve bos olmayan yonetilen anahtarlar, KEY='deger' satirlari (ENV_ALLOWED sirasi).
env_new_lines() {
  local k v
  for k in ${ENV_KEYS[@]+"${ENV_KEYS[@]}"}; do
    v=${ENV_NEW[$k]-}
    [[ -n "$v" ]] && printf "%s='%s'\n" "$k" "$v"
  done
  return 0
}

# Ilk kurulumda .env (kalemde env varsa): paket dizini bu kosuda acildi; yalniz yonetilen satirlar yazilir,
# deployment adimlarindan ONCE (nginx_configuration.sh onu source eder).
write_install_env() {
  STEP='write'
  local target="${HYS_DIR}/.env" tmp="${HYS_DIR}/.env.spi-new" body
  body=$(env_new_lines)
  [[ -n "$body" ]] || return 0
  [[ ! -e "$target" && ! -L "$target" ]] || fail_files write ".env zaten var, uzerine yazilmadi"
  printf '%s\n' "$body" >"$tmp" 2>/dev/null || fail_files write ".env gecici dosyaya yazilamadi"
  chmod 0644 -- "$tmp" || fail_files write ".env izni verilemedi"
  ENV_WRITTEN=1
  mv -n -- "$tmp" "$target" 2>/dev/null
  [[ ! -e "$tmp" && -f "$target" ]] || fail_files write ".env yazilamadi"
}

env_install_note() {
  [[ -n "$(env_new_lines)" ]] && printf ', .env %s (%s)' "$1" "$(env_new_lines | sed 's/=.*//' | tr '\n' ' ' | sed 's/ $//')"
  return 0
}

# Indirme sirasinda baska bir deployment hedefi olusturduysa kurulum baslamaz.
recheck_targets() {
  STEP=check
  local p
  p=$(present_targets)
  [[ -z "$p" ]] || fail_files check "kurulum sirasinda baska bir deployment hedefi olusturdu (${p}); indirilen dosyalar silindi"
}

# Deployment adimi `prod <ns> <app> <surum> portal / <job>`; dusunce $2 (asamanin geri alma fonksiyonu) cagrilir.
# reload baslarken RELOAD_STARTED=1 (env / esitleme geri almasi reload'u yeniden yapar).
deploy_step() {
  local name="$1" fail="$2" rc
  STEP="$name"
  [[ "$name" == reload ]] && RELOAD_STARTED=1
  log "== ${name}: nginx_${name}.sh prod ${NS} ${APP} ${VER} portal / ${JOB}"
  bounded_script "${SCRIPTS}/nginx_${name}.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
  rc=$?
  [[ $rc -eq 0 ]] && return 0
  "$fail" "$name" "nginx_${name}.sh rc=${rc}"
}

run_step() { deploy_step "$1" fail_install; }

fail_install() {
  undo_install
  finish FAIL "$1" "$2; ${UNDO_MSG}"
}

http_code() {
  "$CURL" -sk -o /dev/null -w '%{http_code}' --max-time 20 "${DIRECT[@]}" --resolve "${1}:443:${2}" "https://${1}${3}" </dev/null 2>/dev/null
}

verify() {
  STEP=verify
  local name ip code path
  name=$(sed -n -E 's/^[[:space:]]*server_name[[:space:]]+([^;[:space:]]+).*/\1/p' "$SERVER_CONF" 2>/dev/null | head -n 1)
  ip=$(sed -n -E 's/^[[:space:]]*listen[[:space:]]+([0-9]{1,3}(\.[0-9]{1,3}){3}):443([^0-9].*)?$/\1/p' "$SERVER_CONF" 2>/dev/null | head -n 1)
  [[ "$name" =~ ^[A-Za-z0-9]([-A-Za-z0-9.]*[A-Za-z0-9])?$ ]] || fail_install verify "server_name okunamadi (${SERVER_CONF})"
  [[ -n "$ip" ]] || fail_install verify "listen IP okunamadi (${SERVER_CONF})"
  for path in / /config; do
    code=$(verify_path "$name" "$ip" "$path")
    [[ "$code" == 200 ]] || fail_install verify "${path} HTTP ${code:-?} (beklenen 200, ${VERIFY_WAIT} sn denendi)"
  done
}

# RELOAD YARISI (2026-11-28, AWX job 3614133: 52/52 kurulum reload'dan hemen sonra '/ HTTP 404'): nginx_reload.sh
# '-s reload' sinyalini gonderip hemen doner; yuzlerce vhost'lu config'in okunup yeni worker'larin devreye girmesi
# saniyeler surer. O arada istek ESKI worker'lara gider, yeni server_name orada yoktur (varsayilan sunucu -> 404).
# Bu yuzden yalniz gecici kodlar (000 baglanti yok, 404, 502, 503) VERIFY_WAIT sn boyunca VERIFY_INTERVAL arayla
# yeniden denenir; 200 gelince biter. Baska kod (403, 500 ...) hemen hatadir. Sure dolarsa son kod hatadir ve
# kalem geri alinir (guvenli taraf).
verify_path() {
  local code bas=$SECONDS
  while :; do
    code=$(http_code "$1" "$2" "$3")
    [[ "$code" == 200 ]] && break
    case "$code" in 000 | 404 | 502 | 503 | '') ;; *) break ;; esac
    (( SECONDS - bas + VERIFY_INTERVAL <= VERIFY_WAIT )) || break
    sleep "$VERIFY_INTERVAL"
  done
  printf '%s' "$code"
}

cleanup_backup() {
  STEP=cleanup
  local rc
  log "== cleanup_backup: nginx_cleanup_backup.sh prod ${NS} ${APP} ${VER} portal / ${JOB}"
  bounded_script "${SCRIPTS}/nginx_cleanup_backup.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
  rc=$?
  [[ $rc -eq 0 ]] || CLEANUP_NOTE=" (uyari: nginx_cleanup_backup.sh rc=${rc})"
}

apply() {
  download
  zip_check
  write_appjson
  write_install_env
  recheck_targets
  PHASE=install
  local s
  for s in pre_deployment unzip configuration syntax_check reload; do
    run_step "$s"
  done
  verify
  PHASE='done'
  cleanup_backup
  finish OK cleanup "kuruldu: surum ${VER}, application.json ${CFG_IDX}. config adresinden, / ve /config 200$(env_install_note yazildi)${CLEANUP_NOTE}"
}

# -- env kipi: KURULU uygulamanin .env'i -------------------------------------------------------------

check_env_scripts() {
  local s missing=()
  for s in "${ENV_SCRIPTS[@]}"; do
    [[ -f "${SCRIPTS}/${s}" ]] || missing+=("$s")
  done
  [[ ${#missing[@]} -eq 0 ]] || finish FAIL check "eksik deployment betigi (${SCRIPTS}): ${missing[*]}"
}

# Ciktiya giden mevcut deger: yazdirilamayan karakter '?', en cok 300 karakter.
show() { printf '%s' "$1" | tr -c '[:print:]' '?' | head -c 300; }

# Bugunku SKIP kosullarinin tersi: uygulama dizini, iki conf ve paket dizini VAR olmali.
env_installed() {
  STEP=check
  local miss=''
  [[ -d "$APP_DIR" && ! -L "$APP_DIR" ]] || miss+=' uygulama-dizini'
  [[ -f "$SERVER_CONF" ]] || miss+=' sunucu-conf'
  [[ -f "$APP_CONF" ]] || miss+=' uygulama-conf'
  [[ -d "$HYS_DIR" && ! -L "$HYS_DIR" ]] || miss+=' paket-dizini'
  [[ -z "$miss" ]] || finish SKIP check "kurulu degil (eksik:${miss}); env kipi yalniz kurulu uygulamada calisir, hicbir sey degistirilmedi"
}

# .env'deki KEY= tanimlari (source ile ayni: son tanim gecer). Dosya source EDILMEZ.
#   ENV_FOUND  tanim var mi; ENV_CUR son tanimin metin degeri (export, sondaki bosluk / yorum, sarmalayan tirnak
#   atilir; yalniz gosterim ve kanonik karsilastirma icin); ENV_CANON=1 yalniz TEK tanim ve satir tam olarak
#   KEY='deger' ya da KEY="deger" ise (cift tirnakta $ / ters tirnak / \\ / sonda \ yok): source sonucu metinle
#   AYNI. Tirnaksiz deger source edilince degisir (| boru olur, \. nokta olur): kanonik sayilmaz.
#   Tirnak ayni satirda kapanmiyorsa (cok satirli deger) 1: birlestirme yarim satir birakabilir, DUR.
env_get() {
  local line last='' val='' n=0 re="^[[:space:]]*(export[[:space:]]+)?${1}=(.*)\$"
  local c1="^${1}='([^']*)'\$" c2="^${1}=\"([^\"\$\`]*)\"\$"
  ENV_FOUND=0
  ENV_CUR=''
  ENV_CANON=0
  [[ $ENV_EXISTS -eq 1 ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "${line%$'\r'}" =~ $re ]]; then
      n=$((n + 1))
      last=$line
      val=${BASH_REMATCH[2]}
    fi
  done <"$ENV_FILE"
  [[ $n -gt 0 ]] || return 0
  ENV_FOUND=1
  if [[ $n -eq 1 ]]; then
    if [[ "$last" =~ $c1 ]]; then
      ENV_CANON=1
      ENV_CUR=${BASH_REMATCH[1]}
      return 0
    fi
    if [[ "$last" =~ $c2 ]]; then
      ENV_CUR=${BASH_REMATCH[1]}
      [[ "$ENV_CUR" == *'\\'* || "$ENV_CUR" == *'\' ]] || ENV_CANON=1
      [[ $ENV_CANON -eq 1 ]] && return 0
    fi
  fi
  val="${val%$'\r'}"
  val="${val%"${val##*[![:space:]]}"}"
  case "$val" in
    \'*)
      [[ "${val:1}" == *\'* ]] || return 1
      val=${val:1}
      val=${val%%\'*}
      ;;
    \"*)
      [[ "${val:1}" == *\"* ]] || return 1
      val=${val:1}
      val=${val%%\"*}
      ;;
    *) val=${val%%[[:space:]]#*} ;;
  esac
  ENV_CUR=$val
}

# Sunucu conf'unun server_name ve listen IP'si (dogrulama bunlarla yapilir). Okunamazsa 1.
conf_target() {
  CONF_NAME=$(sed -n -E 's/^[[:space:]]*server_name[[:space:]]+([^;[:space:]]+).*/\1/p' "$SERVER_CONF" 2>/dev/null | head -n 1)
  CONF_IP=$(sed -n -E 's/^[[:space:]]*listen[[:space:]]+([0-9]{1,3}(\.[0-9]{1,3}){3}):443([^0-9].*)?$/\1/p' "$SERVER_CONF" 2>/dev/null | head -n 1)
  [[ "$CONF_NAME" =~ ^[A-Za-z0-9]([-A-Za-z0-9.]*[A-Za-z0-9])?$ && -n "$CONF_IP" ]]
}

# Yonetilen anahtarin bu kosudan sonraki degeri: kalemde verildiyse o, verilmediyse .env'deki (kanonik) deger.
declare -A ENV_EFF=()

# Kurulu surum, paket, .env ve fark. Kurulu surum = uygulama dizinindeki .version (nginx_unzip.sh en son yazar;
# nginx_rollback.sh geri alinan surumu oradan okur). Kalem surumuyle ayni degilse DUR: tahmin yok.
env_state() {
  STEP=check
  local k new curtxt newtxt needle hip sahip nl
  INSTALLED_VER=$(head -n 1 -- "${APP_DIR}/.version" 2>/dev/null | tr -d '\r' | head -c 200)
  [[ -n "$INSTALLED_VER" ]] || finish FAIL check "kurulu surum okunamadi (.version yok ya da bos); hicbir sey degistirilmedi"
  if [[ "$INSTALLED_VER" != "$VER" ]]; then
    [[ "$INSTALLED_VER" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || INSTALLED_VER='(gecersiz)'
    finish FAIL check "surum uyusmazligi: kurulu ${INSTALLED_VER}, kalem ${VER}; hicbir sey degistirilmedi (kalemde kurulu surumu verin)"
  fi
  [[ -f "${HYS_DIR}/${VER}.zip" ]] || finish FAIL check "kurulu surumun paketi yok (${VER}.zip; nginx_configuration.sh 58 ile duserdi); hicbir sey degistirilmedi"
  ENV_FILE="${HYS_DIR}/.env"
  ENV_EXISTS=0
  if [[ -e "$ENV_FILE" || -L "$ENV_FILE" ]]; then
    [[ -f "$ENV_FILE" && ! -L "$ENV_FILE" ]] || finish FAIL check ".env duzenli dosya degil (sembolik bag ya da dizin); elle bakin"
    [[ -r "$ENV_FILE" ]] || finish FAIL check ".env okunamiyor; elle bakin"
    ENV_EXISTS=1
  fi
  # Plan da denetler (apply'da .env yazilamazsa plan PLAN_OK dememeli). nginx_configuration.sh dizini kendisi
  # www'ye verir (dzdo chown) ama .env ondan ONCE yazilir.
  if [[ ! -w "$HYS_DIR" || ! -x "$HYS_DIR" ]]; then
    sahip=$(stat -c '%U:%G %a' -- "$HYS_DIR" 2>/dev/null | tr -cd 'A-Za-z0-9_.: -' | head -c 80)
    finish FAIL check "paket dizini bu kullaniciyla yazilabilir degil (sahip / izin: ${sahip:-?}); .env yazilamaz, hicbir sey degistirilmedi"
  fi
  conf_target || finish FAIL check "sunucu conf'unda server_name ya da listen <IP>:443 okunamadi (${SERVER_CONF##*/}); dogrulama yapilamaz, hicbir sey degistirilmedi"
  hip=$("$HOSTNAME_BIN" -I 2>/dev/null | awk '{print $1}')
  if [[ "$hip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ && "$hip" != "$CONF_IP" ]]; then
    finish FAIL check "sunucu conf'unun listen IP'si hostname -I ilk IP'si degil; nginx_configuration.sh conf'u sablondan yeniden uretir ve listen'i degistirirdi; elle bakin, hicbir sey degistirilmedi"
  fi
  log "== kurulu surum ${VER}, .env $([[ $ENV_EXISTS -eq 1 ]] && echo var || echo yok)"
  CHANGED_KEYS=()
  for k in "${ENV_ALLOWED[@]}"; do
    env_get "$k" || finish FAIL check ".env'de ${k} degerinin tirnagi ayni satirda kapanmiyor (cok satirli deger?); elle bakin, hicbir sey degistirilmedi"
    curtxt='(yok)'
    [[ $ENV_FOUND -eq 1 ]] && curtxt="'$(show "$ENV_CUR")'"
    [[ $ENV_FOUND -eq 1 && $ENV_CANON -eq 0 ]] && curtxt+=' [kanonik degil: tirnaksiz / export / tekrarli / CRLF / yorum]'
    if [[ " ${ENV_KEYS[*]} " != *" ${k} "* ]]; then
      # Kalemde yok: dokunulmaz. ACCESS_CONTROL_* source edilir; kanonik degilse conf'a ne gidecegi bilinmez: DUR.
      if [[ $ENV_FOUND -eq 1 && $ENV_CANON -eq 0 && "$k" == ACCESS_CONTROL_* ]]; then
        log "ENV ${k}: ${curtxt} (kalemde yok)"
        finish FAIL check ".env'de ${k} kanonik degil (source edilince deger degisebilir); kalemin env'inde ${k} degerini de verin, hicbir sey degistirilmedi"
      fi
      ENV_EFF[$k]=''
      [[ $ENV_FOUND -eq 1 ]] && ENV_EFF[$k]=$ENV_CUR
      continue
    fi
    new=${ENV_NEW[$k]-}
    ENV_EFF[$k]=$new
    if [[ -n "$new" ]]; then
      newtxt="'${new}'"
    elif [[ $ENV_FOUND -eq 1 ]]; then
      newtxt='(silinecek)'
    else
      newtxt='(yok)'
    fi
    if [[ (-n "$new" && $ENV_FOUND -eq 1 && $ENV_CANON -eq 1 && "$ENV_CUR" == "$new") || (-z "$new" && $ENV_FOUND -eq 0) ]]; then
      log "ENV ${k}: ${curtxt} (ayni)"
    else
      log "ENV ${k}: ${curtxt} -> ${newtxt}"
      CHANGED_KEYS+=("$k")
    fi
  done
  ENV_EFFECTIVE_ORIGIN=${ENV_EFF[ACCESS_CONTROL_ALLOW_ORIGIN]}
  # Sunucu conf'u birlestirmeden sonraki degerleri yansitmiyorsa (.env elle duzeltilmis, conf yeniden
  # uretilmemis) conf da degisiklik sayilir. Satirlar nginx_configuration.sh'in urettigi map satirlari;
  # NO_CACHE_JS_FILES conf'ta denetlenmez.
  CONF_STALE=0
  if [[ "$ENV_EFFECTIVE_ORIGIN" == '*' ]]; then
    grep -qxF -- "  default '*';" "$SERVER_CONF" 2>/dev/null || CONF_STALE=1
  else
    needle="~*^https?:\\/\\/(${ENV_EFFECTIVE_ORIGIN})\$ '\$http_origin';"
    grep -qF -- "$needle" "$SERVER_CONF" 2>/dev/null || CONF_STALE=1
  fi
  grep -qF -- "map '${ENV_EFF[ACCESS_CONTROL_ALLOW_METHODS]}' \$allowed_methods_" "$SERVER_CONF" 2>/dev/null || CONF_STALE=1
  grep -qF -- "map '${ENV_EFF[ACCESS_CONTROL_ALLOW_HEADERS]}' \$allowed_headers_" "$SERVER_CONF" 2>/dev/null || CONF_STALE=1
  nl=$(printf '%s' "${ENV_EFF[ACCESS_CONTROL_ALLOW_NULL_ORIGIN]}" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')
  if grep -qxF -- "  null 'null';" "$SERVER_CONF" 2>/dev/null; then
    [[ "$nl" == true ]] || CONF_STALE=1
  else
    [[ "$nl" != true ]] || CONF_STALE=1
  fi
  [[ $CONF_STALE -eq 1 ]] && log "CONF: sunucu conf'u .env'deki CORS degerlerini yansitmiyor; nginx_configuration.sh ile yeniden uretilecek"
  return 0
}

# Degisen anahtarlar; anahtar degismiyor ama conf eskiyse 'conf yeniden uretilecek'.
env_change_text() {
  if [[ ${#CHANGED_KEYS[@]} -gt 0 ]]; then
    printf '%s' "${CHANGED_KEYS[*]}"
  elif [[ $CONF_STALE -eq 1 ]]; then
    printf 'conf yeniden uretilecek'
  fi
}

no_change() {
  finish SKIP check "DEGISIKLIK YOK: istenen degerler .env'de (kanonik) ve CORS map'leri sunucu conf'unda (.env $([[ $ENV_EXISTS -eq 1 ]] && echo var || echo yok), kurulu surum ${VER}); hicbir sey yazilmadi"
}

# -- Uygulama kilidi (nginx_deploy_lock.sh ile ayni dizin ve owner bicimi) --------------------------------
# <APP_LOCK_ROOT>/<ns>/<app>/owner (job= step= host= pid= since= app=): ayni uygulamanin dizinini degistiren
# deployment isleri (unzip, rollback, delete, toplu sikistirma) ile env isi birbirini bekler. Karar (al / sahipsizi
# kaldir) <APP_LOCK_ROOT>/.mutex flock'u altinda verilir (flock yoksa atlanir, kutuphaneyle ayni). Sahipsiz =
# ayni host'ta pid yasamiyor, ya da owner APP_LOCK_ORPHAN sn'den uzun suredir yazilmamis. Sahipsiz kilit once
# benzersiz gizli ada tasinir (mv -T), sonra silinir: iki surec ayni olu kilidi gorse de biri digerinin YENI
# kilidini silemez. Kutuphane source EDILMEZ: kendi EXIT / TERM trap'lerini kurar, bu betiginkileri ezerdi.
lock_field() { sed -n "s/^${1}=//p" "${2}/owner" 2>/dev/null | head -n 1 | tr -cd 'A-Za-z0-9_.:/ -' | head -c 80; }

mutex_take() {
  MUTEX_FD=''
  command -v flock >/dev/null 2>&1 || return 0
  { exec {MUTEX_FD}>>"${APP_LOCK_ROOT}/.mutex"; } 2>/dev/null || {
    MUTEX_FD=''
    return 0
  }
  flock -w 10 "$MUTEX_FD" 2>/dev/null && return 0
  mutex_drop
  return 1
}

mutex_drop() {
  [[ -n "$MUTEX_FD" ]] && exec {MUTEX_FD}>&-
  MUTEX_FD=''
  return 0
}

stale_remove() {
  local s="${1%/*}/.${1##*/}.stale.$$.${RANDOM}"
  mv -T -- "$1" "$s" 2>/dev/null && rm -rf -- "$s"
  return 0
}

# Yalniz bu betigin aldigi kilit birakilir (owner pid == $$).
lock_release() {
  [[ -n "$LOCK_DIR" ]] || return 0
  local b="${LOCK_DIR%/*}/.${LOCK_DIR##*/}.birak.$$"
  if [[ -d "$LOCK_DIR" && "$(lock_field pid "$LOCK_DIR")" == "$$" ]]; then
    mv -T -- "$LOCK_DIR" "$b" 2>/dev/null && rm -rf -- "$b"
    [[ -d "$LOCK_DIR" && "$(lock_field pid "$LOCK_DIR")" == "$$" ]] && rm -rf -- "$LOCK_DIR"
  fi
  LOCK_DIR=''
  return 0
}

# Kilit alinamazsa: esitlemenin dosya asamasinda (indirilen paket) yalniz betigin yazdiklari geri alinir.
lock_fail() {
  [[ "$PHASE" == upfiles ]] && fail_upfiles check "$1"
  finish FAIL check "$1"
}

# Uygulama kilidi; $1 owner'daki adim adi (env kipi spa_package_env, esitleme spa_package_upgrade).
env_lock() {
  STEP=check
  local d="${APP_LOCK_ROOT}/${NS}/${APP}" bas=$SECONDS pid host me said=0 karar bos=0 tmp yas lstep="${1:-spa_package_env}"
  me=$("$HOSTNAME_BIN" 2>/dev/null)
  [[ "$ENV_LOCK_WAIT" =~ ^[0-9]+$ ]] || ENV_LOCK_WAIT=120
  [[ "$APP_LOCK_ORPHAN" =~ ^[0-9]+$ ]] || APP_LOCK_ORPHAN=30
  mkdir -p -- "${APP_LOCK_ROOT}/${NS}" 2>/dev/null \
    || lock_fail "uygulama kilidi dizini olusturulamadi (${APP_LOCK_ROOT}/${NS}); hicbir sey degistirilmedi"
  while :; do
    karar=''
    if mutex_take; then
      if mkdir -- "$d" 2>/dev/null; then
        tmp=$(mktemp "${d}/.owner.XXXXXX" 2>/dev/null) \
          && printf 'job=%s\nstep=%s\nhost=%s\npid=%s\nsince=%s\napp=%s/%s\n' \
            "$JOB" "$lstep" "$me" "$$" "$(date '+%Y-%m-%d %H:%M:%S')" "$NS" "$APP" >"$tmp" \
          && mv -f -- "$tmp" "${d}/owner" || {
          rm -rf -- "$d"
          mutex_drop
          lock_fail "uygulama kilidi sahibi yazilamadi; hicbir sey degistirilmedi"
        }
        mutex_drop
        LOCK_DIR=$d
        log "== kilit: uygulama kilidi alindi (${NS}/${APP})"
        return 0
      fi
      pid=$(lock_field pid "$d")
      pid=${pid//[^0-9]/}
      host=$(lock_field host "$d")
      if [[ -n "$pid" ]]; then
        if [[ -z "$host" || "$host" == "$me" ]] && ! kill -0 "$pid" 2>/dev/null; then
          stale_remove "$d"
          log "== kilit: sahipsiz uygulama kilidi kaldirildi (sahibinin pid'i yasamiyor)"
          karar=yeniden
        fi
      elif [[ -d "$d" ]]; then
        yas=$(($(date +%s) - $(stat -c %Y -- "$d" 2>/dev/null || date +%s)))
        if ((yas >= APP_LOCK_ORPHAN)); then
          stale_remove "$d"
          log "== kilit: sahipsiz uygulama kilidi kaldirildi (owner ${APP_LOCK_ORPHAN} sn yazilmadi)"
          karar=yeniden
        fi
      else
        # mkdir dustu ama dizin yok: arada biri birakti (yeniden dene) ya da yazilamiyor.
        bos=$((bos + 1))
        if ((bos > 20)); then
          mutex_drop
          lock_fail "uygulama kilidi alinamadi (${d} olusturulamiyor); hicbir sey degistirilmedi"
        fi
        karar=yeniden
      fi
      mutex_drop
      [[ "$karar" == yeniden ]] && continue
    fi
    if ((SECONDS - bas >= ENV_LOCK_WAIT)); then
      lock_fail "ayni uygulamada baska bir is suruyor (uygulama kilidi: job $(lock_field job "$d"), adim $(lock_field step "$d")); ${ENV_LOCK_WAIT} sn beklendi, hicbir sey degistirilmedi"
    fi
    if [[ $said -eq 0 ]]; then
      log "== kilit: ayni uygulamada baska bir is suruyor (job $(lock_field job "$d"), adim $(lock_field step "$d")); en fazla ${ENV_LOCK_WAIT} sn beklenir"
      said=1
    fi
    sleep 2
  done
}

# Birlestirilmis .env (stdout): DEGISEN yonetilen anahtarin ilk satiri yeni degerle degisir (bos deger: satir
# silinir), ayni anahtarin sonraki satirlari dusurulur, .env'de olmayan anahtar sona eklenir. Diger butun
# satirlar BIREBIR kalir (CRLF dahil; dosya sonunda satir sonu yoksa eklenir).
env_merged() {
  local line k matched re v done_keys=' '
  if [[ $ENV_EXISTS -eq 1 ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      matched=''
      for k in ${CHANGED_KEYS[@]+"${CHANGED_KEYS[@]}"}; do
        re="^[[:space:]]*(export[[:space:]]+)?${k}="
        if [[ "${line%$'\r'}" =~ $re ]]; then
          matched=$k
          break
        fi
      done
      if [[ -z "$matched" ]]; then
        printf '%s\n' "$line"
        continue
      fi
      [[ "$done_keys" == *" ${matched} "* ]] && continue
      done_keys+="${matched} "
      v=${ENV_NEW[$matched]-}
      [[ -n "$v" ]] && printf "%s='%s'\n" "$matched" "$v"
    done <"$ENV_FILE"
  fi
  for k in ${CHANGED_KEYS[@]+"${CHANGED_KEYS[@]}"}; do
    [[ "$done_keys" == *" ${k} "* ]] && continue
    v=${ENV_NEW[$k]-}
    [[ -n "$v" ]] && printf "%s='%s'\n" "$k" "$v"
  done
  return 0
}

# Atomik yazim: ayni dizinde gecici dosya (cp -p: izin korunur; yeni .env 0644), icerik dogrulanir, mv.
write_merged_env() {
  local tmp="${HYS_DIR}/.env.spi-new"
  rm -f -- "$tmp"
  if [[ $ENV_EXISTS -eq 1 ]]; then
    cp -p -- "$ENV_FILE" "$tmp" 2>/dev/null || return 1
  fi
  env_merged >"$tmp" 2>/dev/null || {
    rm -f -- "$tmp"
    return 1
  }
  if [[ $ENV_EXISTS -eq 0 ]]; then
    chmod 0644 -- "$tmp" || {
      rm -f -- "$tmp"
      return 1
    }
  fi
  env_merged | cmp -s - "$tmp" || {
    rm -f -- "$tmp"
    return 1
  }
  ENV_WRITTEN=1
  mv -f -- "$tmp" "$ENV_FILE" 2>/dev/null || {
    rm -f -- "$tmp"
    return 1
  }
}

# Geri alma: .env yedegi geri (yoksa yeni .env silinir), conf'lar nginx_configuration.sh'in aldigi <conf>_<job>
# yedeklerinden geri; reload basladiysa syntax_check + reload. ROLLBACK_OK=1 yalniz geri alinacak bir sey
# vardi ve hepsi basardiysa.
env_rollback() {
  local c rc ok=1 did=0 notes='' tmp
  if [[ $ENV_WRITTEN -eq 1 ]]; then
    did=1
    if [[ $ENV_BACKED -eq 1 ]]; then
      tmp="${HYS_DIR}/.env.spi-restore"
      if cp -p -- "$ENV_BAK" "$tmp" 2>/dev/null && mv -f -- "$tmp" "$ENV_FILE" 2>/dev/null; then
        notes='.env yedegi geri kondu'
      else
        ok=0
        notes='.env GERI KONAMADI'
      fi
    elif rm -f -- "$ENV_FILE" 2>/dev/null; then
      notes='yeni .env silindi'
    else
      ok=0
      notes='yeni .env SILINEMEDI'
    fi
  fi
  for c in "$SERVER_CONF" "$APP_CONF"; do
    [[ -f "${c}_${JOB}" ]] || continue
    did=1
    if cp -p -- "${c}_${JOB}" "${c}.spi-restore" 2>/dev/null && mv -f -- "${c}.spi-restore" "$c" 2>/dev/null; then
      notes+="${notes:+, }${c##*/} yedekten geri kondu"
    else
      ok=0
      notes+="${notes:+, }${c##*/} GERI KONAMADI"
    fi
  done
  if [[ $RELOAD_STARTED -eq 1 ]]; then
    did=1
    log "== geri alma: nginx_syntax_check.sh + nginx_reload.sh"
    bounded_script "${SCRIPTS}/nginx_syntax_check.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
    rc=$?
    if [[ $rc -eq 0 ]]; then
      bounded_script "${SCRIPTS}/nginx_reload.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
      rc=$?
      [[ $rc -eq 0 ]] || notes+=", reload rc=${rc}"
    else
      notes+=", syntax_check rc=${rc}"
    fi
    [[ $rc -eq 0 ]] && notes+=', reload rc=0' || ok=0
  fi
  if [[ $did -eq 0 ]]; then
    ROLLBACK_OK=0
    UNDO_MSG='geri alinacak degisiklik yoktu (hicbir sey yazilmamisti)'
  elif [[ $ok -eq 1 ]]; then
    ROLLBACK_OK=1
    UNDO_MSG="geri alindi: ${notes}"
  else
    ROLLBACK_OK=0
    UNDO_MSG="geri alma BASARISIZ: ${notes} - elle inceleyin (.env.bak-${JOB}, <conf>_${JOB})"
  fi
}

fail_env() {
  env_rollback
  [[ $ROLLBACK_OK -eq 1 ]] && finish GERI_ALINDI "$1" "$2; ${UNDO_MSG}"
  finish FAIL "$1" "$2; ${UNDO_MSG}"
}

run_env_step() { deploy_step "$1" fail_env; }

# Access-Control-Allow-Origin basligi (son deger; yoksa bos). Origin verilmezse istek Origin'siz gider.
acao_header() {
  local h=()
  [[ -n "$3" ]] && h=(-H "Origin: ${3}")
  "$CURL" -sk -o /dev/null -D - --max-time 20 "${DIRECT[@]}" ${h[@]+"${h[@]}"} --resolve "${1}:443:${2}" "https://${1}/" </dev/null 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1)=="access-control-allow-origin:"{sub(/^[^:]*:[ \t]*/, ""); v=$0} END{print v}'
}

# Dogrulanabilir ilk SOMUT origin secenegi (stdout, kacis cozulmus): ust duzey '|' ile bolunur (grup icindeki '|'
# bolmez); regex metakarakteri olmayan (yalniz harf / rakam / - / \. / :port) ilk secenek. Yoksa 1.
env_concrete_origin() {
  local v="$1" alt='' depth=0 i ch esc='\.' conc_re='^[A-Za-z0-9-]+([\\][.][A-Za-z0-9-]+)*(:[0-9]{1,5})?$'
  for ((i = 0; i <= ${#v}; i++)); do
    ch=${v:i:1}
    if [[ $i -eq ${#v} || ("$ch" == '|' && $depth -eq 0) ]]; then
      if [[ "$alt" =~ $conc_re ]]; then
        printf '%s' "${alt//"$esc"/.}"
        return 0
      fi
      alt=''
      continue
    fi
    [[ "$ch" == '(' ]] && depth=$((depth + 1))
    [[ "$ch" == ')' ]] && depth=$((depth - 1))
    alt+=$ch
  done
  return 1
}

# '/' 200 (reload yarisi: verify_path) ve CORS yankisi: origin '*' ise '*' (Origin'siz istek); somut secenek varsa
# https://<ilk somut secenek> gonderilir, ayni deger donmeli. Kurulu uygulamada eski worker da '/' icin 200 doner:
# yanki gecici olarak eksik olabilir, VERIFY_WAIT boyunca yeniden denenir. Somut secenek yoksa yanki denetlenmez
# (mesaj soyler). server_name / listen IP yeniden uretilen conf'tan okunur (env_state degisiklikten ONCE eskisini
# okudu: okunamayan conf'ta hicbir sey yazilmaz).
CORS_NOTE=''
verify_env() {
  STEP=verify
  local code origin='' expect='' got bas conc
  conf_target || fail_env verify "yeniden uretilen sunucu conf'unda server_name ya da listen <IP>:443 okunamadi (${SERVER_CONF##*/})"
  code=$(verify_path "$CONF_NAME" "$CONF_IP" /)
  [[ "$code" == 200 ]] || fail_env verify "/ HTTP ${code:-?} (beklenen 200, ${VERIFY_WAIT} sn denendi)"
  if [[ "$ENV_EFFECTIVE_ORIGIN" == '*' ]]; then
    expect='*'
  elif [[ -n "$ENV_EFFECTIVE_ORIGIN" ]] && conc=$(env_concrete_origin "$ENV_EFFECTIVE_ORIGIN"); then
    origin="https://${conc}"
    expect=$origin
  fi
  if [[ -z "$expect" ]]; then
    CORS_NOTE='/ 200; Access-Control-Allow-Origin denetlenmedi (somut origin yok)'
    return 0
  fi
  bas=$SECONDS
  while :; do
    got=$(acao_header "$CONF_NAME" "$CONF_IP" "$origin")
    [[ "$got" == "$expect" ]] && break
    if ((SECONDS - bas + VERIFY_INTERVAL > VERIFY_WAIT)); then
      case "$got" in '') got=yok ;; '*') ;; *) got='farkli deger' ;; esac
      fail_env verify "Access-Control-Allow-Origin yankisi gelmedi (gelen: ${got}, ${VERIFY_WAIT} sn denendi)"
    fi
    sleep "$VERIFY_INTERVAL"
  done
  CORS_NOTE='/ 200, Access-Control-Allow-Origin yankisi dogrulandi'
}

# Basarili kosudan sonra en yeni ENV_BAK_KEEP .env yedegi kalir (yedekler .env'in diger, sir olabilecek
# satirlarini da tasir; sinirsiz birikmesin). Yalniz .env.bak-<rakam> adlari.
env_bak_prune() {
  local f n=0 removed=0
  while IFS= read -r f; do
    [[ "${f##*/}" =~ ^\.env\.bak-[0-9]+$ ]] || continue
    n=$((n + 1))
    [[ $n -le $ENV_BAK_KEEP ]] && continue
    rm -f -- "$f" && removed=$((removed + 1))
  done < <(ls -1t -- "${HYS_DIR}"/.env.bak-[0-9]* 2>/dev/null)
  [[ $removed -gt 0 ]] && ENV_PRUNE_NOTE=", eski .env yedeklerinden ${removed} silindi (son ${ENV_BAK_KEEP} kalir)"
  return 0
}

env_apply() {
  local s
  STEP=check
  for s in "$SERVER_CONF" "$APP_CONF"; do
    [[ ! -e "${s}_${JOB}" && ! -L "${s}_${JOB}" ]] \
      || finish FAIL check "bu job icin conf yedegi zaten var (${s##*/}_${JOB}); elle bakin, hicbir sey degistirilmedi"
  done
  ENV_BAK="${ENV_FILE}.bak-${JOB}"
  PHASE='env'
  if [[ ${#CHANGED_KEYS[@]} -gt 0 ]]; then
    STEP='write'
    if [[ $ENV_EXISTS -eq 1 ]]; then
      [[ ! -e "$ENV_BAK" && ! -L "$ENV_BAK" ]] || fail_env write ".env yedegi zaten var (.env.bak-${JOB})"
      cp -p -- "$ENV_FILE" "$ENV_BAK" 2>/dev/null && cmp -s -- "$ENV_FILE" "$ENV_BAK" \
        || fail_env write ".env yedeklenemedi (.env.bak-${JOB})"
      ENV_BACKED=1
    fi
    write_merged_env || fail_env write ".env yazilamadi"
  fi
  for s in configuration syntax_check reload; do
    run_env_step "$s"
  done
  verify_env
  PHASE='done'
  cleanup_backup
  env_bak_prune
  local yedek=''
  [[ $ENV_BACKED -eq 1 ]] && yedek=", eski .env: .env.bak-${JOB}"
  finish OK cleanup "CORS guncellendi ($(env_change_text | sed 's/ uretilecek/ uretildi/')): ${CORS_NOTE}${yedek}${ENV_PRUNE_NOTE}${CLEANUP_NOTE}"
}

env_main() {
  check_env_scripts
  env_installed
  if [[ "$MODE" == plan ]]; then
    env_state
    [[ ${#CHANGED_KEYS[@]} -gt 0 || $CONF_STALE -eq 1 ]] || no_change
    finish PLAN_OK check "CORS DEGISECEK: $(env_change_text); .env $([[ $ENV_EXISTS -eq 1 ]] && echo var || echo yok), kurulu surum ${VER}"
  fi
  env_lock
  env_state
  [[ ${#CHANGED_KEYS[@]} -gt 0 || $CONF_STALE -eq 1 ]] || no_change
  env_apply
}

# -- upgrade (esitleme): KURULU uygulamayi kalem surumune getirir ------------------------------------

check_upgrade_scripts() {
  local s missing=()
  for s in "${UPGRADE_SCRIPTS[@]}"; do
    [[ -f "${SCRIPTS}/${s}" ]] || missing+=("$s")
  done
  [[ ${#missing[@]} -eq 0 ]] || finish FAIL check "eksik deployment betigi (${SCRIPTS}): ${missing[*]}"
}

# Uygulama dizini ve iki conf hic yoksa 'none' (ilk kurulum yolu); dort hedef de (paket dizini dahil) varsa
# 'full'; aksi halde eksiklerin listesi (yarim kurulum).
upgrade_presence() {
  local miss=''
  if [[ -z "$(present_targets)" ]]; then
    printf 'none'
    return 0
  fi
  [[ -d "$APP_DIR" && ! -L "$APP_DIR" ]] || miss+=' uygulama-dizini'
  [[ -f "$SERVER_CONF" && ! -L "$SERVER_CONF" ]] || miss+=' sunucu-conf'
  [[ -f "$APP_CONF" && ! -L "$APP_CONF" ]] || miss+=' uygulama-conf'
  [[ -d "$HYS_DIR" && ! -L "$HYS_DIR" ]] || miss+=' paket-dizini'
  if [[ -z "$miss" ]]; then
    printf 'full'
  else
    printf '%s' "${miss# }"
  fi
}

# Kurulu surum (.version, ilk satir); bicim disiysa '(gecersiz)' (mesaja ham deger yazilmaz).
installed_version() {
  local v
  v=$(head -n 1 -- "${APP_DIR}/.version" 2>/dev/null | tr -d '\r' | head -c 200)
  if [[ -n "$v" && ! "$v" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]]; then
    v='(gecersiz)'
  fi
  printf '%s' "$v"
}

upgrade_state() {
  STEP=check
  OLD_VER=$(installed_version)
  [[ -n "$OLD_VER" ]] || finish FAIL check "kurulu surum okunamadi (.version yok ya da bos); hicbir sey degistirilmedi"
  [[ "$OLD_VER" != '(gecersiz)' ]] || finish FAIL check "kurulu surum (.version) bicim disi; elle bakin, hicbir sey degistirilmedi"
  [[ "$OLD_VER" != "$VER" ]] || finish SKIP check "zaten hedef surumde (${VER}); hicbir sey degistirilmedi"
  log "== kurulu surum ${OLD_VER}, hedef ${VER}"
}

# Zip saglam mi ve kokunde index.html var mi; degilse ZIP_WHY (dosyaya yazmaz, yalniz okur).
zip_valid() {
  if ! "$UNZIP" -tq "$1" </dev/null >/dev/null 2>&1; then
    ZIP_WHY='bozuk (unzip -t basarisiz)'
    return 1
  fi
  if ! "$UNZIP" -Z1 "$1" </dev/null 2>/dev/null | tr -d '\r' | grep -qxE '(\./)?index\.html'; then
    ZIP_WHY='arsiv kokunde index.html yok'
    return 1
  fi
  return 0
}

# Plan ve apply: hicbir sey yazmaz. Yedek adlari bos, yazilabilirlik, okunurluk, paket (dizinde ya da HEAD), /config.
upgrade_checks() {
  local f d sahip
  STEP=check
  for f in "${APP_DIR}_${JOB}" "${SERVER_CONF}_${JOB}" "${APP_CONF}_${JOB}" "${HYS_DIR}/.application.json.bak-${JOB}"; do
    [[ ! -e "$f" && ! -L "$f" ]] || finish FAIL check "bu job icin yedek zaten var (${f##*/}); elle bakin, hicbir sey degistirilmedi"
  done
  if [[ ! -w "$HYS_DIR" || ! -x "$HYS_DIR" ]]; then
    sahip=$(stat -c '%U:%G %a' -- "$HYS_DIR" 2>/dev/null | tr -cd 'A-Za-z0-9_.: -' | head -c 80)
    finish FAIL check "paket dizini bu kullaniciyla yazilabilir degil (sahip / izin: ${sahip:-?}); paket ve application.json yazilamaz, hicbir sey degistirilmedi"
  fi
  for d in "$CONF_DIR" "${CONF_DIR}/application-confs"; do
    [[ -w "$d" && -x "$d" ]] || finish FAIL check "conf dizini yazilabilir degil (${d##*/}); conf yedegi alinamaz, hicbir sey degistirilmedi"
  done
  for f in "$SERVER_CONF" "$APP_CONF"; do
    [[ -r "$f" ]] || finish FAIL check "conf okunamiyor (${f##*/}); yedeklenemez, hicbir sey degistirilmedi"
  done
  f="${HYS_DIR}/application.json"
  if [[ -e "$f" || -L "$f" ]]; then
    [[ -f "$f" && ! -L "$f" && -r "$f" ]] || finish FAIL check "mevcut application.json duzenli ve okunur dosya degil; yedeklenemez, hicbir sey degistirilmedi"
  fi
  ZIP_TARGET="${HYS_DIR}/${VER}.zip"
  if [[ -e "$ZIP_TARGET" || -L "$ZIP_TARGET" ]]; then
    [[ -f "$ZIP_TARGET" && ! -L "$ZIP_TARGET" ]] || finish FAIL check "${VER}.zip duzenli dosya degil; elle bakin, hicbir sey degistirilmedi"
    zip_valid "$ZIP_TARGET" || finish FAIL check "paket dizindeki ${VER}.zip ${ZIP_WHY}; elle bakin, hicbir sey degistirilmedi"
    UP_ZIP_EXISTED=1
    log "== paket dizinde zaten var (${VER}.zip); indirilmez"
  else
    check_package
  fi
  check_config
}

upgrade_pkg_text() {
  if [[ $UP_ZIP_EXISTED -eq 1 ]]; then
    printf 'paket dizinde var'
  else
    printf 'paket erisilebilir (%s)' "$(size_text)"
  fi
}

# Indirme / yedek / yazim asamasinin geri almasi: yalniz bu betigin yazdiklari. Not UNDO_NOTE'a.
undo_upgrade_files() {
  local c
  rm -f -- "${HYS_DIR}/.${VER}.zip.part" "${HYS_DIR}/.application.json.spi-new"
  [[ $ZIP_WRITTEN -eq 1 ]] && rm -f -- "$ZIP_TARGET"
  ZIP_WRITTEN=0
  restore_appjson || UNDO_NOTE=" (uyari: application.json geri konamadi; elle .application.json.bak-${JOB})"
  for c in ${CONF_BACKUPS[@]+"${CONF_BACKUPS[@]}"}; do
    rm -f -- "$c"
  done
  CONF_BACKUPS=()
}

# application.json: yedek varsa geri (yedek silinir), yoksa bu kosunun yazdigi dosya silinir. Basarisizsa 1.
restore_appjson() {
  local tmp="${HYS_DIR}/.application.json.spi-restore"
  if [[ $APPJSON_BACKED -eq 1 ]]; then
    cp -p -- "$APPJSON_BAK" "$tmp" 2>/dev/null && mv -f -- "$tmp" "${HYS_DIR}/application.json" 2>/dev/null || {
      rm -f -- "$tmp"
      return 1
    }
    rm -f -- "$APPJSON_BAK"
    APPJSON_BACKED=0
  elif [[ $APPJSON_REPLACED -eq 1 ]]; then
    rm -f -- "${HYS_DIR}/application.json" || return 1
  fi
  APPJSON_REPLACED=0
  return 0
}

fail_upfiles() {
  undo_upgrade_files
  finish FAIL "$1" "$2${UNDO_NOTE}"
}

up_download() {
  local part="${HYS_DIR}/.${VER}.zip.part"
  STEP=download
  rm -f -- "$part"
  pkg_fetch fail_upfiles "$part"
  STEP=zip_check
  zip_valid "$part" || fail_upfiles zip_check "paket ${ZIP_WHY}"
  [[ ! -e "$ZIP_TARGET" && ! -L "$ZIP_TARGET" ]] || fail_upfiles zip_check "hedef paket indirme sirasinda olustu, uzerine yazilmadi: ${VER}.zip"
  mv -n -- "$part" "$ZIP_TARGET" 2>/dev/null
  [[ ! -e "$part" && -f "$ZIP_TARGET" ]] || fail_upfiles zip_check "paket yerine konamadi"
  ZIP_WRITTEN=1
}

# Yedekler (application.json, iki conf) ve yeni application.json (/config icerigi birebir, atomik).
up_write() {
  local c target="${HYS_DIR}/application.json" tmp="${HYS_DIR}/.application.json.spi-new"
  STEP='write'
  APPJSON_BAK="${HYS_DIR}/.application.json.bak-${JOB}"
  if [[ -f "$target" ]]; then
    cp -p -- "$target" "$APPJSON_BAK" 2>/dev/null && cmp -s -- "$target" "$APPJSON_BAK" \
      || fail_upfiles write "mevcut application.json yedeklenemedi"
    APPJSON_BACKED=1
  fi
  for c in "$SERVER_CONF" "$APP_CONF"; do
    CONF_BACKUPS+=("${c}_${JOB}")
    cp -p -- "$c" "${c}_${JOB}" 2>/dev/null && cmp -s -- "$c" "${c}_${JOB}" \
      || fail_upfiles write "conf yedeklenemedi (${c##*/})"
  done
  [[ -s "$CFG_FILE" ]] || fail_upfiles write "application.json (/config icerigi) bos"
  cp -- "$CFG_FILE" "$tmp" 2>/dev/null && cmp -s -- "$CFG_FILE" "$tmp" \
    || fail_upfiles write "application.json gecici dosyaya yazilamadi"
  chmod 0644 -- "$tmp" || fail_upfiles write "application.json izni verilemedi"
  APPJSON_REPLACED=1
  mv -f -- "$tmp" "$target" 2>/dev/null || fail_upfiles write "application.json yazilamadi"
}

# Deployment adimlarindan hemen once: kurulu surum degismedi ve araya baska bir deployment yedegi girmedi.
up_recheck() {
  local v
  STEP=check
  v=$(installed_version)
  [[ "$v" == "$OLD_VER" ]] || fail_upfiles check "esitleme sirasinda kurulu surum degisti (${OLD_VER} -> ${v:-yok}); baska bir deployment araya girdi, kurulum yapilmadi"
  [[ ! -e "${APP_DIR}_${JOB}" && ! -L "${APP_DIR}_${JOB}" ]] \
    || fail_upfiles check "bu job icin uygulama yedegi esitleme sirasinda olustu (${APP}_${JOB}); kurulum yapilmadi"
}

# Geri alma: nginx_rollback.sh (paket + uygulama conf'u), conf'lar yedekten, application.json, indirilen paket,
# reload basladiysa syntax_check + reload, .version onceki surum mu. ROLLBACK_OK ve UNDO_MSG.
upgrade_rollback() {
  local rc ok=1 notes='' c v app_root="${APP_ROOT}/${NS}"
  # Geri alma sirasinda gelen TERM geri almayi ikinci kez baslatmaz (on_term: uprollback).
  PHASE=uprollback
  if [[ -d "${APP_DIR}_${JOB}" || -e "${app_root}/.${APP}_${JOB}.rollback_tamam" || -d "${app_root}/.${APP}_${JOB}.rollback" ]]; then
    log "== geri alma: nginx_rollback.sh prod ${NS} ${APP} ${VER} portal / ${JOB}"
    bounded_script "${SCRIPTS}/nginx_rollback.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
    rc=$?
    notes="nginx_rollback.sh rc=${rc}"
    [[ $rc -eq 0 ]] || ok=0
  else
    notes='uygulama dizini degismemisti'
  fi
  for c in "$SERVER_CONF" "$APP_CONF"; do
    if [[ ! -f "${c}_${JOB}" ]]; then
      ok=0
      notes+=", ${c##*/} yedegi yok"
      continue
    fi
    cmp -s -- "${c}_${JOB}" "$c" && continue
    if cp -p -- "${c}_${JOB}" "${c}.spi-restore" 2>/dev/null && mv -f -- "${c}.spi-restore" "$c" 2>/dev/null; then
      notes+=", ${c##*/} yedekten geri kondu"
    else
      rm -f -- "${c}.spi-restore"
      ok=0
      notes+=", ${c##*/} GERI KONAMADI"
    fi
  done
  if ! restore_appjson; then
    ok=0
    notes+=', application.json GERI KONAMADI'
  fi
  if [[ $RELOAD_STARTED -eq 1 ]]; then
    log "== geri alma: nginx_syntax_check.sh + nginx_reload.sh"
    bounded_script "${SCRIPTS}/nginx_syntax_check.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
    rc=$?
    if [[ $rc -eq 0 ]]; then
      bounded_script "${SCRIPTS}/nginx_reload.sh" prod "$NS" "$APP" "$VER" portal / "$JOB"
      rc=$?
      notes+=", reload rc=${rc}"
    else
      notes+=", syntax_check rc=${rc}"
    fi
    [[ $rc -eq 0 ]] || ok=0
  fi
  v=$(installed_version)
  if [[ "$v" != "$OLD_VER" ]]; then
    ok=0
    notes+=", kurulu surum ${v:-yok} (beklenen ${OLD_VER})"
  fi
  [[ $ZIP_WRITTEN -eq 1 ]] && rm -f -- "$ZIP_TARGET"
  ZIP_WRITTEN=0
  if [[ $ok -eq 1 ]]; then
    for c in "$SERVER_CONF" "$APP_CONF"; do
      rm -f -- "${c}_${JOB}"
    done
    ROLLBACK_OK=1
    UNDO_MSG="geri alindi: onceki surum ${OLD_VER} (${notes})"
  else
    ROLLBACK_OK=0
    UNDO_MSG="geri alma BASARISIZ: ${notes} - elle inceleyin (nginx_rollback.sh prod ${NS} ${APP} ${VER} portal / ${JOB}; <conf>_${JOB} yedekleri)"
  fi
}

fail_upgrade() {
  upgrade_rollback
  [[ $ROLLBACK_OK -eq 1 ]] && finish GERI_ALINDI "$1" "$2; ${UNDO_MSG}"
  finish FAIL "$1" "$2; ${UNDO_MSG}"
}

# Dogrulama: .version hedef surum, '/' ve /config 200 (reload yarisi: verify_path); server_name / listen IP
# yeniden uretilen conf'tan.
verify_upgrade() {
  local v code path
  STEP=verify
  v=$(installed_version)
  [[ "$v" == "$VER" ]] || fail_upgrade verify "kurulu surum hedef degil (.version: ${v:-yok}, beklenen ${VER})"
  conf_target || fail_upgrade verify "server_name ya da listen <IP>:443 okunamadi (${SERVER_CONF##*/})"
  for path in / /config; do
    code=$(verify_path "$CONF_NAME" "$CONF_IP" "$path")
    [[ "$code" == 200 ]] || fail_upgrade verify "${path} HTTP ${code:-?} (beklenen 200, ${VERIFY_WAIT} sn denendi)"
  done
}

upgrade_apply() {
  local s
  PHASE=upfiles
  if [[ $UP_ZIP_EXISTED -eq 0 ]]; then
    up_download
  fi
  # application.json / conf yedegi ve yeniden denetim uygulama kilidi altinda: ayni uygulamanin unzip / rollback /
  # delete adimi araya girmesin. Kilit deployment adimlarindan ONCE birakilir: nginx_unzip.sh ve nginx_rollback.sh
  # uygulama kilidini kendileri alir (tutulursa beklerler ve 59 ile duserler).
  env_lock spa_package_upgrade
  up_write
  up_recheck
  lock_release
  PHASE=upgrade
  for s in pre_deployment unzip configuration syntax_check reload; do
    deploy_step "$s" fail_upgrade
  done
  verify_upgrade
  PHASE='done'
  cleanup_backup
  rm -f -- "$APPJSON_BAK"
  finish OK cleanup "esitlendi: ${OLD_VER} -> ${VER}, application.json ${CFG_IDX}. config adresinden, / ve /config 200${CLEANUP_NOTE}"
}

# Uygulama hic kurulu degilse doner (main ilk kurulum yoluna devam eder); kuruluysa guncelleme yapar ve bitirir.
upgrade_main() {
  local state
  check_upgrade_scripts
  state=$(upgrade_presence)
  case "$state" in
    none)
      log '== kurulu degil: ilk kurulum yolu'
      return 0
      ;;
    full) ;;
    *) finish FAIL check "yarim kurulum (eksik: ${state}); esitleme yalniz tam kurulu ya da hic kurulu olmayan sunucuda calisir, hicbir sey degistirilmedi" ;;
  esac
  upgrade_state
  upgrade_checks
  if [[ "$MODE" == plan ]]; then
    finish PLAN_OK check "esitlenebilir: kurulu ${OLD_VER} -> ${VER}, $(upgrade_pkg_text), application.json ${CFG_IDX}. config adresinden alindi (JSON nesnesi)"
  fi
  upgrade_apply
}

main() {
  validate_inputs
  NS_DIR="${HYS_ROOT}/${NS}"
  HYS_DIR="${NS_DIR}/${APP}"
  APP_DIR="${APP_ROOT}/${NS}/${APP}"
  SERVER_CONF="${CONF_DIR}/${APP}-${NS}.conf"
  APP_CONF="${CONF_DIR}/application-confs/${APP}-${NS}.conf"
  [[ "$OP" == env ]] && env_main
  [[ "$OP" == upgrade ]] && upgrade_main
  plan_checks
  if [[ "$MODE" == plan ]]; then
    finish PLAN_OK check "kurulabilir: paket erisilebilir ($(size_text)), application.json ${CFG_IDX}. config adresinden alindi (JSON nesnesi), hedef ve paket dizini bos$(env_install_note yazilacak)"
  fi
  apply
}

main
