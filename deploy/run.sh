#!/usr/bin/env bash
# deploy/run.sh — BMW Portal cok-ortamli baslatici (RHEL 8/9, systemd GEREKTIRMEZ).
#
# Kullanim:
#   ./deploy/run.sh <dev|test|qa|prod> [start|stop|restart|status|logs]
#   ./deploy/run.sh <dev|test|qa|prod> [denetle|sifrele|coz]     # ayar dosyasindaki parolalar
#   (aksiyon verilmezse "start" varsayilir)
#
# Ornekler:
#   ./deploy/run.sh test           # test ortamini nohup ile baslat
#   ./deploy/run.sh test status    # durum + PID + PORT + son loglar
#   ./deploy/run.sh test logs      # canli log (tail -f)
#   ./deploy/run.sh test stop      # kolayca durdur (PID'den kill)
#   ./deploy/run.sh prod restart   # yeniden baslat
#
# Topoloji (tek :3000 semasi):
#   • Kurumsal nginx (BMW_Portal-D.conf) 443'u 127.0.0.1:3000'e proxy'ler.
#   • TUM ortamlar (dev/test/qa/prod) PORT=3000 kullanir → ayni hostta ayni anda
#     YALNIZ BIR ortam aktif olabilir. Yeni ortam baslatilirken 3000'i tutan
#     diger ortam otomatik durdurulur.
#
# On kosul: YOK — node_modules/dist eksikse start_env otomatik `npm ci` + `npm run
# build` calistirir (temiz checkout'ta tek komut yeterli).
#
# Kalici calisma (crash/reboot kurtarma): bu script TEK BASINA crash sonrasi otomatik
# yeniden baslamaz. Iki secenek (README "Dagitim"):
#   - Root YOKSA: ./deploy/install-cron.sh <env>  (cron watchdog + @reboot, bu script'i kullanir)
#   - Root VARSA: systemd sablon birimi deploy/bmw-portal@.service (bu script'i KULLANMAZ,
#     dogrudan node calistirir — ikisini AYNI ortam icin birlikte calistirmayin)
#
# NOT: `-e` KULLANILMAZ — launcher bircok komutun (grep/kill) non-zero donmesini normal
# karsilar; `-u` (unset) + pipefail ile guvenli tutulur (bash 3.2+ uyumlu).
set -uo pipefail

# ── Repo kokunu script konumundan coz (unzip dizininden bagimsiz calisir) ────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$ROOT_DIR/logs"
ALL_ENVS=(dev test qa prod)
LOG_ROTATE_MAX_BYTES=$((20 * 1024 * 1024)) # 20MB
LOG_ROTATE_KEEP=3

# ── Portal'a ozel Node (2026-10-23) ─────────────────────────────────────────────
# dnf deposu yamali surumu getiremediginde resmi nodejs.org ikilisi <BASE_DIR>/runtime/node
# altina kurulur (deploy/install-node.sh). Varsa PATH'te ONCE gelir — cron watchdog'u da bu
# betikten gectigi icin ayni node'u kullanir. Yoksa davranis degismez (PATH'teki node).
PORTAL_NODE_HOME="${PORTAL_NODE_HOME:-${PORTAL_BASE_DIR:-$(cd "$ROOT_DIR/../.." 2>/dev/null && pwd)}/runtime/node}"
if [[ -x "$PORTAL_NODE_HOME/bin/node" ]]; then export PATH="$PORTAL_NODE_HOME/bin:$PATH"; fi
# KURUMSAL CA (2026-10-23, uretim: nodejs.org ikilisine gecince girislerde "Kimlik dogrulama sunucusuna su an
# ulasilamiyor"). RHEL'in nodejs RPM'i sistemin sertifika deposunu (kurumsal CA dahil) kullanir; nodejs.org
# ikilisi yalniz kendi gomulu kok listesine guvenir ve LDAPS / AWX / Smart gibi kurumsal sertifikali uclari
# dogrulayamaz. NODE_EXTRA_CA_CERTS sistem deposunu EKLER (genel kokler kalir); surec acilisinda okunur,
# .env ile verilemez. Disaridan verilmisse ezilmez; RPM node'da zararsiz.
SISTEM_CA="/etc/pki/tls/certs/ca-bundle.crt"
if [[ -z "${NODE_EXTRA_CA_CERTS:-}" && -r "$SISTEM_CA" ]]; then export NODE_EXTRA_CA_CERTS="$SISTEM_CA"; fi

usage() {
  echo "Kullanim: $0 <dev|test|qa|prod> [start|stop|restart|status|logs|denetle|sifrele|coz]" >&2
  exit 2
}

ENV_NAME="${1:-}"
ACTION="${2:-start}"
[[ -z "$ENV_NAME" ]] && usage
case "$ENV_NAME" in dev|test|qa|prod) ;; *) echo "HATA: gecersiz ortam '$ENV_NAME' (dev|test|qa|prod)" >&2; usage ;; esac
case "$ACTION"   in start|stop|restart|status|logs|denetle|sifrele|coz) ;; *) echo "HATA: gecersiz aksiyon '$ACTION'" >&2; usage ;; esac

ENV_FILE="$ROOT_DIR/.env.$ENV_NAME"
PID_FILE="$LOG_DIR/$ENV_NAME.pid"
OUT_FILE="$LOG_DIR/$ENV_NAME.out"
ENABLED_FILE="$LOG_DIR/$ENV_NAME.enabled"
LOCK_FILE="$LOG_DIR/.start.lock"

# ── .env.<env> icinden bir anahtar oku (PORT/SESSION_SECRET vb.) ────────────────
read_env_key() {
  local f="$1" key="$2"
  [[ -f "$f" ]] || { echo ""; return; }
  grep -E "^${key}=" "$f" | tail -n1 | cut -d= -f2- | tr -d '[:space:]'
}

read_port() { read_env_key "$1" "PORT"; }

is_alive() { # $1=pid → 0 yasiyor
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

pid_of() { # pidfile'dan canli PID doner (yoksa bos)
  local pf="$1"
  [[ -f "$pf" ]] || return 0
  local pid; pid="$(cat "$pf" 2>/dev/null || true)"
  if is_alive "$pid"; then echo "$pid"; else rm -f "$pf"; fi
}

# ── Yetim surec / port korumasi (2026-09-15) ────────────────────────────────────
# GERCEK VAKA: release sonrasi PID dosyasi olmayan eski bir `node server/index.cjs`
# :3000'u tutmaya devam etti; yeni surec EADDRINUSE ile dustu (1 sn'lik is_alive
# kontrolu bunu yakalamiyordu) ve tarayici eski surecin sundugu eski index.html'i
# alip artik var olmayan asset'leri istedi -> BEYAZ EKRAN. Yalniz PID dosyasina
# guvenmek yetmez: porta ve surec listesine de bakilir.
port_pids() { # $1=port → o portu dinleyen PID'ler (bos olabilir)
  local port="$1" out=""
  if command -v ss >/dev/null 2>&1; then
    out="$(ss -Hltnp "sport = :$port" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u)"
  elif command -v lsof >/dev/null 2>&1; then
    out="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u)"
  fi
  echo "$out"
}
orphan_portal_pids() { # bu uygulama agacindan calisan, PID dosyasinda OLMAYAN node surecleri
  local tracked="" e pid
  for e in "${ALL_ENVS[@]}"; do pid="$(pid_of "$LOG_DIR/$e.pid")"; [[ -n "$pid" ]] && tracked="$tracked $pid"; done
  pgrep -f "node $ROOT_DIR/server/index.cjs" 2>/dev/null | while read -r pid; do
    case " $tracked " in *" $pid "*) ;; *) echo "$pid" ;; esac
  done
}
reclaim_port() { # $1=port — portu tutan sureci tanir: bizimse durdurur, degilse DURUR
  local port="$1" pids pid cmd
  pids="$(port_pids "$port")"
  [[ -z "$pids" ]] && return 0
  for pid in $pids; do
    cmd="$(ps -o args= -p "$pid" 2>/dev/null || true)"
    if [[ "$cmd" == *"server/index.cjs"* ]]; then
      echo "[$ENV_NAME] :$port PID $pid tarafindan tutuluyor (PID dosyasiz portal sureci) → durduruluyor: $cmd"
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do is_alive "$pid" || break; sleep 0.5; done
      is_alive "$pid" && { echo "[$ENV_NAME] PID $pid TERM'e yanit yok → KILL."; kill -9 "$pid" 2>/dev/null || true; }
    else
      echo "HATA: :$port baska bir surec tarafindan tutuluyor (PID $pid: ${cmd:-?}). Portal baslatilmadi." >&2
      exit 1
    fi
  done
  sleep 1
  [[ -n "$(port_pids "$port")" ]] && { echo "HATA: :$port hala dolu." >&2; exit 1; }
  return 0
}

stop_env() { # $1=env — o ortami durdur (best-effort, TERM → KILL)
  # NOT: bash 3.2'de `local a=$1 b=$a` ayni satirda guvenilmez → ayri satirlar.
  local env pf pid
  env="$1"
  pf="$LOG_DIR/$env.pid"
  pid="$(pid_of "$pf")"
  # Enabled-marker HER ZAMAN silinir (kasitli stop VEYA mutual-exclusion devri) — bu,
  # watchdog'un "coktu → yeniden baslat" ile "kasitli durduruldu → dokunma" ayrimini
  # yapmasini saglar. Bir sonraki start_env cagrisi yeniden olusturur.
  rm -f "$LOG_DIR/$env.enabled"
  if [[ -z "$pid" ]]; then
    [[ "$ACTION" == "stop" ]] && echo "[$env] zaten calismiyor."
    return 0
  fi
  echo "[$env] durduruluyor (PID $pid)…"
  kill "$pid" 2>/dev/null || true
  for _ in $(seq 1 20); do is_alive "$pid" || break; sleep 0.5; done
  if is_alive "$pid"; then
    echo "[$env] TERM'e yanit yok → KILL."
    kill -9 "$pid" 2>/dev/null || true
  fi
  rm -f "$pf"
  echo "[$env] durduruldu."
}

# ── Log rotasyonu ────────────────────────────────────────────────────────────
#
# ASIL ROTASYON ARTIK SUREC ICINDE: `server/log.cjs` kendi dosyasini
# (`logs/<env>.app.log`) acar ve boyut esigini asinca DONDURUR. Bu fonksiyon yalnizca
# baslangicta calisiyordu ve haftalarca ayakta kalan bir surecte log dosyasi bir
# sonraki yeniden baslatmaya kadar SINIRSIZ buyuyordu.
#
# NEDEN KABUKTAN COZULEMEZ: `$OUT_FILE`i kabuk yonlendirmesi aciyor ve fd'yi SUREC
# tutuyor; disaridan `mv` yapmak surecin yazdigi inode'u degistirmez — yeni dosya bos
# kalir, eski buyumeye devam eder ve rotasyon SESSIZCE hicbir sey yapmamis olur.
#
# BU FONKSIYON YINE DE DURUYOR: `$OUT_FILE` artik yalnizca logger KURULMADAN ONCEKI
# ciktiyi ve sert cokme izlerini tutar (kendiliginden kucuk kalir), ama bir cokme
# donguSU o dosyayi da buyutebilir — baslangicta bir kez budamak ucuz bir emniyet.
rotate_log_if_needed() {
  [[ -f "$OUT_FILE" ]] || return 0
  local size
  size="$(wc -c < "$OUT_FILE" 2>/dev/null | tr -d '[:space:]')"
  [[ -n "$size" && "$size" -gt "$LOG_ROTATE_MAX_BYTES" ]] || return 0
  local rotated
  rotated="$OUT_FILE.$(date +%Y%m%d%H%M%S)"
  mv "$OUT_FILE" "$rotated"
  echo "[$ENV_NAME] log donduruldu: $rotated"
  # Bu env icin son LOG_ROTATE_KEEP rotasyon disindakileri sil.
  ls -1t "$OUT_FILE".* 2>/dev/null | tail -n +$((LOG_ROTATE_KEEP + 1)) | xargs -r rm -f
}

# ── Onkosul otomatik onarim: node_modules/dist eksikse kur/insa et ──────────────
ensure_dependencies_and_build() {
  command -v node >/dev/null 2>&1 || { echo "HATA: node bulunamadi (Node 26.12.1: deploy/install-node.sh)." >&2; exit 1; }
  command -v npm  >/dev/null 2>&1 || { echo "HATA: npm bulunamadi." >&2; exit 1; }
  echo "[$ENV_NAME] node: $(command -v node) $(node -v 2>/dev/null) · ek CA: ${NODE_EXTRA_CA_CERTS:-yok}"
  # Baska bir ana surumde yalniz uyarir: calisan portal surum yuzunden durmaz.
  [[ "$(node -v 2>/dev/null)" == v26.* ]] \
    || echo "[$ENV_NAME] UYARI: portal Node 26.12.1 ile derlenir ve sinanir; kurulum: deploy/install-node.sh" >&2

  # ILK KURULUM (2026-11-12): calisma zamani paketi (devDependencies yok, dist hazir) icin yalniz
  # calisma zamani kurulur ve dist dogrulanir; kaynak agacta build sonrasi gelistirme paketleri
  # silinir. Sunucuda gelistirme paketi KALMAZ (bkz. stage-lib.sh stage_bagimlilik_ve_build).
  if [[ ! -d "$ROOT_DIR/node_modules" || ! -f "$ROOT_DIR/dist/index.html" ]]; then
    if [[ -f "$ROOT_DIR/deploy/stage-lib.sh" ]]; then
      # shellcheck source=/dev/null
      source "$ROOT_DIR/deploy/stage-lib.sh"
    fi
    if declare -F stage_bagimlilik_ve_build >/dev/null; then
      echo "[$ENV_NAME] node_modules ya da dist/index.html yok → kurulum (ilk kurulum)…"
      stage_bagimlilik_ve_build "$ROOT_DIR" || { echo "HATA: kurulum basarisiz." >&2; exit 1; }
    else
      [[ -d "$ROOT_DIR/node_modules" ]] || (cd "$ROOT_DIR" && npm ci --no-audit --no-fund) || { echo "HATA: npm ci basarisiz." >&2; exit 1; }
      [[ -f "$ROOT_DIR/dist/index.html" ]] || (cd "$ROOT_DIR" && npm run build) || { echo "HATA: npm run build basarisiz." >&2; exit 1; }
    fi
  fi
}

# ── On-ucus dogrulamasi ─────────────────────────────────────────────────────────
# SESSION_SECRET ARTIK ZORUNLU DEGIL (2026-10-03): oturum bu anahtara bagli degildir
# (server/auth/oturum-belirteci.cjs). Bossa uygulama surec basina rastgele uretir;
# degismesi ya da bos kalmasi kimseyi oturumdan atmaz. Eskiden bos ise baslatma
# reddediliyordu.
preflight_check_env_file() {
  [[ -f "$ENV_FILE" ]] || { echo "HATA: $ENV_FILE yok — once .env.example'dan turetin." >&2; exit 1; }
  if [[ ! -r "$ENV_FILE" ]]; then
    echo "HATA: $ENV_FILE okunamiyor; portal '$(id -un)' kullanicisiyla calisiyor:" >&2
    ls -l "$ENV_FILE" >&2
    echo "      Duzeltme (root ile): chown $(id -un) $ENV_FILE && chmod 600 $ENV_FILE" >&2
    exit 1
  fi

  local dbpass mssqlpass
  dbpass="$(read_env_key "$ENV_FILE" "PORTAL_DB_PASSWORD")"
  mssqlpass="$(read_env_key "$ENV_FILE" "MSSQL_PASSWORD")"
  if [[ -z "$dbpass" && -z "$mssqlpass" ]]; then
    echo "UYARI: [$ENV_NAME] PORTAL_DB_PASSWORD/MSSQL_PASSWORD bos — DB'ye baglanamazsa" >&2
    echo "       oturumlar MemoryStore'a duser (restart'ta logout olur)." >&2
  fi
}

# Portalin kendi yukleyicisi ayarlari okuyup sifreli degerleri acabiliyor mu? Calisan surec DURDURULMADAN
# once sorulur: ayar bozuksa restart ayaktaki portali kapatmaz.
ayarlar_yuklenir() {
  [[ -d "$ROOT_DIR/node_modules" ]] || return 0 # ilk kurulum: bagimliliklar kurulduktan sonra sorulur
  node "$ROOT_DIR/server/util/ortam-yukle.cjs" "$ENV_NAME" || {
    echo "HATA: [$ENV_NAME] ayarlar yuklenemedi; calisan surece dokunulmadi." >&2; exit 1; }
}

start_env() {
  mkdir -p "$LOG_DIR"
  preflight_check_env_file
  ensure_dependencies_and_build
  ayarlar_yuklenir

  # Ayni ortam zaten calisiyorsa uyar.
  local running; running="$(pid_of "$PID_FILE")"
  if [[ -n "$running" ]]; then
    echo "[$ENV_NAME] zaten calisiyor (PID $running). 'restart' kullanin." ; exit 0
  fi

  # Mutual-exclusion: tum ortamlar :3000'u paylasir → calisan diger ortami durdur.
  for other in "${ALL_ENVS[@]}"; do
    [[ "$other" == "$ENV_NAME" ]] && continue
    if [[ -n "$(pid_of "$LOG_DIR/$other.pid")" ]]; then
      echo "[$ENV_NAME] port (:3000) '$other' tarafindan tutuluyor → devraliniyor."
      stop_env "$other"
    fi
  done

  rotate_log_if_needed

  local port; port="$(read_port "$ENV_FILE")"
  # PID dosyasinda olmayan yetim portal surecleri (release/yeniden kurulum kalintisi)
  local orphan
  for orphan in $(orphan_portal_pids); do
    echo "[$ENV_NAME] PID dosyasiz portal sureci bulundu (PID $orphan) → durduruluyor."
    kill "$orphan" 2>/dev/null || true
    for _ in $(seq 1 20); do is_alive "$orphan" || break; sleep 0.5; done
    is_alive "$orphan" && kill -9 "$orphan" 2>/dev/null || true
  done
  # Port hala doluysa: bizimse durdur, degilse acik hatayla dur (EADDRINUSE ile sessiz cokme YOK)
  [[ -n "$port" ]] && reclaim_port "$port"
  echo "[$ENV_NAME] baslatiliyor (PORT=${port:-?}) …"
  # NODE_ENV=production ACIKCA export edilir — dotenv zaten-set edilen degeri EZMEZ,
  # bu yuzden kabuktaki her turlu NODE_ENV kirliligine (nvm, onceki dev oturumu, vb.)
  # karsi TEK kesin garanti budur. .env.<env> icindeki NODE_ENV=production satiri
  # yalniz belge/yedek amaclidir, yuklenme sirasindaki zaten-set deger kazanir.
  # setsid + < /dev/null: terminal/SSH oturumu kapansa da surec tam kopmus kalir.
  # setsid RHEL'de (util-linux) standarttir; yoksa (ör. macOS'ta yerel test) sessizce atlanir.
  # APP_ENV argumani server/index.cjs'e ilk arguman olarak gider → .env.<env> yuklenir.
  # bash 3.2 (RHEL/macOS eski surumler) + set -u altinda bos array expansion "unbound
  # variable" hatasi verir — bu yuzden array yerine duz string + kasitli word-splitting
  # kullanilir (SETSID_BIN yalniz "setsid" ya da "" olur, bosluk/glob riski yok).
  local SETSID_BIN=""
  command -v setsid >/dev/null 2>&1 && SETSID_BIN="setsid"
  # 200>&- : start/restart kilidinin fd'si (run_locked) node'a GECMEZ. flock kilidi fd acik kaldikca
  # yasar; devralan node sureci kilidi omru boyunca tutuyordu ve sonraki her 'restart' "baska bir
  # start/restart suruyor" ile duseyordu (2026-10-23, uretimde goruldu).
  NODE_ENV=production nohup $SETSID_BIN node "$ROOT_DIR/server/index.cjs" "$ENV_NAME" \
    < /dev/null >> "$OUT_FILE" 2>&1 200>&- &
  local pid=$!
  echo "$pid" > "$PID_FILE"
  # "listening" gorulene ya da surec olene kadar bekle (en fazla ~15 sn). Onceden 1 sn
  # sonra 'yasiyor' denip cikiliyordu; EADDRINUSE/DB acilisi daha gec gelince yanlis
  # 'calisiyor' raporlaniyordu.
  local bound=""
  for _ in $(seq 1 30); do
    is_alive "$pid" || break
    if [[ -n "$port" ]]; then
      case " $(port_pids "$port") " in *" $pid "*) bound=1; break ;; esac
    fi
    grep -q "listening on :" "$OUT_FILE" 2>/dev/null && [[ -z "$port" ]] && { bound=1; break; }
    sleep 0.5
  done
  if is_alive "$pid" && [[ -n "$port" && -z "$bound" ]]; then
    echo "UYARI: [$ENV_NAME] surec yasiyor ama :$port henuz baglanmadi (PID $pid) — logu izleyin: $OUT_FILE" >&2
  fi
  if is_alive "$pid"; then
    touch "$ENABLED_FILE"
    echo "[$ENV_NAME] calisiyor (PID $pid) · uygulama logu: $LOG_DIR/$ENV_NAME.app.log (surec ici rotasyon) · acilis/cokme: $OUT_FILE"
  else
    echo "HATA: [$ENV_NAME] baslatilamadi — son loglar:" >&2
    tail -n 20 "$OUT_FILE" >&2 || true
    rm -f "$PID_FILE"; exit 1
  fi
}

restart_env() {
  preflight_check_env_file
  ayarlar_yuklenir
  stop_env "$ENV_NAME"
  start_env
}

status_env() {
  local pid port; pid="$(pid_of "$PID_FILE")"; port="$(read_port "$ENV_FILE")"
  if [[ -n "$pid" ]]; then
    echo "[$ENV_NAME] CALISIYOR · PID $pid · PORT ${port:-?}"
  else
    echo "[$ENV_NAME] durmus · PORT ${port:-?}"
  fi
  if [[ -f "$OUT_FILE" ]]; then
    echo "── son 12 log satiri ($OUT_FILE) ──"
    tail -n 12 "$OUT_FILE"
  fi
}

# ── start/restart icin yaris kilidi (TOCTOU onlemi) ──────────────────────────────
# Iki eszamanli 'start' cagrisi ayni anda calisan-yok kontrolunu gecip cift baslatabilir.
# flock (RHEL'de util-linux ile hazir gelir) bunu tek instance'a serilestirir. flock
# yoksa (beklenmeyen ortam) sessizce kilitsiz devam eder — bu script'in tek amaci
# guvenilirlik oldugu icin eksik arac yuzunden tumden calismamasi tercih edilmez.
run_locked() {
  mkdir -p "$LOG_DIR"
  if command -v flock >/dev/null 2>&1; then
    exec 200>"$LOCK_FILE"
    if ! flock -n 200; then
      echo "[$ENV_NAME] baska bir start/restart suruyor (kilit: $LOCK_FILE) — bekleyin." >&2
      exit 1
    fi
  fi
  "$@"
}

case "$ACTION" in
  start)   run_locked start_env ;;
  stop)    stop_env "$ENV_NAME" ;;
  restart) run_locked restart_env ;;
  status)  status_env ;;
  logs)    [[ -f "$OUT_FILE" ]] || { echo "log yok: $OUT_FILE"; exit 0; }; tail -f "$OUT_FILE" ;;
  denetle|sifrele|coz) exec node "$ROOT_DIR/scripts/ortam-sirlari.cjs" "$ACTION" --ortam "$ENV_NAME" "${@:3}" ;;
esac
