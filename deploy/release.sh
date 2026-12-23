#!/usr/bin/env bash
# deploy/release.sh — BMW Portal sunucu tarafi surum yukleme (orlabt02, kullanici: was).
#
# Akis (2026-09-17, KESINTISIZE YAKIN — bkz. deploy/stage-lib.sh):
#   1. /vhosting8/bmw_portal/deploy/PORTAL-BMW-main.zip beklenir (once oraya kopyalayin)
#   2. Zip AYRI bir hazirlik dizinine acilir (app/.stage-<ts>/PORTAL-BMW-main)
#   3. Orada npm ci + npm run build — ESKI SURUM BU SIRADA CALISMAYA DEVAM EDER
#   4. Mevcut agacin kaynak arsivi alinir (deploy/backup-<ts>, son 3; dist ve node_modules girmez)
#   5. stop → .env.*/server/data/sertifikalar/logs tasinir → dizin degisimi (mv) → start
#      Kesinti yalnizca bu adim: birkac saniye. Eski agac app/PORTAL-BMW-main.prev-<ts>
#      olarak build'li hâliyle KALIR (hizli geri donus: rollback.sh).
#
# ESKI AKIS "stop → unzip → npm ci → build → start" idi: dakikalarca kapali kaldigi icin o
# pencerede sayfayi acan herkes login ekranina dusuyordu ("session kopuyor"). Oturumlar
# MSSQL'de (portal_sessions) oldugu icin restart oturum DUSURMEZ; sorun kesinti suresiydi.
#
# Kullanim:
#   ./deploy/release.sh <dev|test|qa|prod>
#
# NOT: Tum kalici veri MSSQL'dedir (TBMWANS) — app dizinini degistirmek veri kaybetmez.
# .env.<env> dosyalari zip icinde YOKTUR (gitignore) — eski agactan yeni agaca kopyalanir.
set -euo pipefail

# PORTAL_BASE_DIR ile ikinci bir ornek (DEV) ayri agacta kurulur: PORTAL_BASE_DIR=/vhosting8/bmw_portal_dev
BASE_DIR="${PORTAL_BASE_DIR:-/vhosting8/bmw_portal}"
DEPLOY_DIR="$BASE_DIR/deploy"
APP_DIR="$BASE_DIR/app"
ZIP_FILE="$DEPLOY_DIR/PORTAL-BMW-main.zip"
APP_ROOT="$APP_DIR/PORTAL-BMW-main"
KEEP_BACKUPS=3
KEEP_PREV=1
# Portal'a ozel Node (deploy/install-node.sh) varsa npm ci / build de ONU kullanir (run.sh ile ayni kural).
PORTAL_NODE_HOME="${PORTAL_NODE_HOME:-$BASE_DIR/runtime/node}"
if [[ -x "$PORTAL_NODE_HOME/bin/node" ]]; then export PATH="$PORTAL_NODE_HOME/bin:$PATH"; fi
# Kurumsal CA: resmi Node ikilisi sistem deposunu kullanmaz (bkz. run.sh) - npm ci / build de ayni ortamla.
SISTEM_CA="/etc/pki/tls/certs/ca-bundle.crt"
if [[ -z "${NODE_EXTRA_CA_CERTS:-}" && -r "$SISTEM_CA" ]]; then export NODE_EXTRA_CA_CERTS="$SISTEM_CA"; fi

ENV_NAME="${1:-}"
case "$ENV_NAME" in dev|test|qa|prod) ;; *) echo "Kullanim: $0 <dev|test|qa|prod>" >&2; exit 2 ;; esac

[[ -f "$ZIP_FILE" ]] || { echo "HATA: $ZIP_FILE yok — once zip'i deploy/ altina kopyalayin." >&2; exit 1; }
command -v node >/dev/null || { echo "HATA: node bulunamadi." >&2; exit 1; }
echo "[release] node: $(command -v node) $(node -v)"
command -v unzip >/dev/null || { echo "HATA: unzip bulunamadi." >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# stage-lib once ZIP'in icindeki (yeni) surumden, yoksa bu betigin yanindan okunur
TS="$(date +%Y%m%d-%H%M%S)"
STAGE_DIR="$APP_DIR/.stage-$TS"
STAGE_ROOT="$STAGE_DIR/PORTAL-BMW-main"
mkdir -p "$STAGE_DIR"
trap 'rm -rf "$STAGE_DIR"' EXIT

# 1) Zip'i HAZIRLIK dizinine ac (calisan agaca dokunulmaz)
echo "[release] unzip: $ZIP_FILE -> $STAGE_DIR"
unzip -oq "$ZIP_FILE" -d "$STAGE_DIR"
[[ -d "$STAGE_ROOT" ]] || { echo "HATA: zip icinde PORTAL-BMW-main/ dizini yok." >&2; exit 1; }
if [[ -f "$STAGE_ROOT/deploy/stage-lib.sh" ]]; then source "$STAGE_ROOT/deploy/stage-lib.sh"; else source "$SCRIPT_DIR/stage-lib.sh"; fi

# 2) Env dosyalari build'den ONCE de lazim olabilir (vite env okur) — simdiden kopyala
stage_carry_persistent "$APP_ROOT" "$STAGE_ROOT"
[[ -f "$STAGE_ROOT/.env.$ENV_NAME" ]] || echo "UYARI: .env.$ENV_NAME bulunamadi — baslatmadan once $APP_ROOT altina olusturun."

# 3) Bagimliliklar + build — ESKI SURUM CALISIRKEN. Calisma zamani paketi (npm run paket) ise
#    yalniz calisma zamani + dist dogrulamasi; kaynak agac ise build + gelistirme paketlerini sil
#    (stage-lib.sh stage_bagimlilik_ve_build). Islevi tasimayan eski zip'te eski akis.
cd "$STAGE_ROOT"
if declare -F stage_bagimlilik_ve_build >/dev/null; then
  stage_bagimlilik_ve_build "$STAGE_ROOT" || { echo "HATA: bagimlilik / build basarisiz." >&2; exit 1; }
else
  echo "[release] npm ci (hazirlik dizini; eski bicim zip)"
  npm ci --no-audit --no-fund
  echo "[release] npm run build (hazirlik dizini)"
  npm run build
fi
[[ -f "$STAGE_ROOT/dist/index.html" ]] || { echo "HATA: build cikti uretmedi." >&2; exit 1; }

# 4) Kaynak arsivi (calisan geri donus kopyasi .prev-<ts> agacidir: rollback.sh). Ayar dosyasini da tasir: 600.
if [[ -d "$APP_ROOT" ]]; then
  BACKUP="$DEPLOY_DIR/backup-$TS"
  echo "[release] yedek aliniyor: $BACKUP"
  mkdir -p "$BACKUP"
  (umask 077 && cd "$APP_DIR" && tar --exclude='*/node_modules' --exclude='*/dist' -cf "$BACKUP/app.tar" PORTAL-BMW-main) || true
  ls -1dt "$DEPLOY_DIR"/backup-* 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | xargs rm -rf 2>/dev/null || true
fi

# 5) stop → tasima → degisim → start (kesinti yalnizca burada)
mkdir -p "$APP_DIR"
stage_swap_and_start "$ENV_NAME" "$APP_ROOT" "$STAGE_ROOT" "$DEPLOY_DIR" "$KEEP_PREV"
echo "[release] tamam. Durum: $APP_ROOT/deploy/run.sh $ENV_NAME status"
