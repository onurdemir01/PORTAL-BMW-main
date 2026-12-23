#!/usr/bin/env bash
# deploy/rollback.sh — ONCEKI SURUME HIZLI GERI DONUS (kullanici: was).
#
# release.sh / release-git.sh degisimden sonra onceki surumu derlenmis haliyle yaninda birakir:
#   app/PORTAL-BMW-main.prev-<zaman>/   (dist + node_modules dahil; son 1 tutulur)
# Bu betik onu yerine koyar (stage-lib.sh stage_swap_and_start: durdur -> dizin degisimi -> baslat). Su anki
# surum .prev-<zaman> olur: ayni komut yeniden calistirilirsa ileri alir. Onceki surum acilmazsa su ankine donulur.
# Ayar dosyasi, sertifika ve loglar su anki agactan tasinir. Kalici veri MSSQL'dedir; yeni surumun ekledigi
# kolonlar kalir, eski kod onlari okumaz. Daha eski bir surum icin o surum yeniden yuklenir (release*.sh).
#
# Kullanim:
#   ./deploy/rollback.sh prod            # onceki surume don
#   ./deploy/rollback.sh prod --list     # hangi surum var, goster; dokunma
set -uo pipefail
BASE_DIR="${PORTAL_BASE_DIR:-/vhosting8/bmw_portal}"
APP_ROOT="$BASE_DIR/app/PORTAL-BMW-main"
# Portal'a ozel Node (run.sh ile ayni kural): ayar denetimi onu kullanir.
PORTAL_NODE_HOME="${PORTAL_NODE_HOME:-$BASE_DIR/runtime/node}"
if [[ -x "$PORTAL_NODE_HOME/bin/node" ]]; then export PATH="$PORTAL_NODE_HOME/bin:$PATH"; fi

kullanim() { echo "Kullanim: $0 <dev|test|qa|prod> [--list]" >&2; exit 2; }
ENV_NAME="${1:-}"
case "$ENV_NAME" in dev|test|qa|prod) ;; *) kullanim ;; esac
case "${2:-}" in ''|--list) ;; *) kullanim ;; esac

surum() { # agacin commit'i: paket bilgisi, yoksa git
  local c
  c="$(sed -n 's/.*"commit": *"\([0-9a-f]\{8\}\).*/\1/p' "$1/dist/.paket.json" 2>/dev/null)"
  [[ -n "$c" ]] || c="$(git -C "$1" rev-parse --short=8 HEAD 2>/dev/null)"
  echo "${c:-?}"
}

ONCEKI="$(ls -1d "$APP_ROOT".prev-* 2>/dev/null | tail -n 1)" # ad zaman damgali: son satir en yenisi
echo "Calisan surum : $(surum "$APP_ROOT")  $APP_ROOT"
[[ -n "$ONCEKI" ]] || { echo "HATA: geri donulecek surum yok ($APP_ROOT.prev-*)." >&2; exit 1; }
echo "Onceki surum  : $(surum "$ONCEKI")  $ONCEKI"
[[ "${2:-}" != --list ]] || exit 0

for f in server/index.cjs dist/index.html node_modules deploy/run.sh; do
  [[ -e "$ONCEKI/$f" ]] || { echo "HATA: onceki surum eksik ($f yok); geri donulmedi." >&2; exit 1; }
done
# shellcheck source=/dev/null
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/stage-lib.sh"
stage_swap_and_start "$ENV_NAME" "$APP_ROOT" "$ONCEKI" "$BASE_DIR/deploy" 1 || exit 1
echo "Bitti: $(surum "$APP_ROOT") calisiyor. Yeniden ileri almak icin ayni komut."
