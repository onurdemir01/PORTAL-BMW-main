# shellcheck shell=bash
# ScaleX sarmalayicisi: bir jump sunucusunun butun cluster'larini TEK SSH turunda, arka planda AYNI ANDA kosar.
# Ansible `shell` gorevinin `cmd`idir (tasks/09_run_on_jumps.yml); tek basina calistirilmaz.
#
# STDIN: once parolalar (cluster basina bir satir, SCALEX_BATCH_IDX sirasiyla), sonra runner metni. SCALEX_BATCH_DIR
# doluysa ayni girdi o dizindeki `input` dosyasindan okunur ve dosya hemen silinir (arka plan isi).
# ORTAM:
#   SCALEX_BATCH_IDX      bu jump'taki cluster'larin sira numaralari ("0 2")
#   SCALEX_BATCH_KEYS     cluster'a ozgu degiskenlerin adlari; `SCALEX_T<sira>_<AD>` runner'a <AD> olarak verilir
#   SCALEX_BATCH_TIMEOUT  cluster basina saniye siniri
#   SCALEX_BATCH_LABEL    hata satirinin oznesi (Runner / Discovery)
#   digerleri             (NS, ACTION, ...) runner'a oldugu gibi gecer
#
# CIKTI: her cluster icin sirayla runner'in satirlari; sifir disi cikista (zaman asimi rc=124) ya da hic satir yoksa bir
# RUNNER;FAIL satiri; sonda `__SCALEX_DONE__;<cluster>`. Isaret gelmezse Ansible cluster'i tasima hatasi sayar.
PACKAGE_VERSION="26"
set -u
umask 077

# Paket AWX'e elle kopyalanir: `tasks/` eski kaldiysa girdi bicimi baskadir, karisik paketle devam edilmez.
if [ -z "${SCALEX_BATCH_KEYS:-}" ] || [ -n "$(compgen -e | grep '^SCALEX_T[0-9]*_OCP_PASSWORD$')" ]; then
  cat >/dev/null
  echo "ScaleX paketi eksik kopyalanmis: tasks/ klasoru $PACKAGE_VERSION surumunden degil" >&2
  exit 4
fi

d="${SCALEX_BATCH_DIR:-}"
if [ -n "$d" ]; then
  if [ ! -f "$d/input" ]; then
    echo "scalex_batch: girdi dizini kurulamadi" >&2
    exit 3
  fi
  exec <"$d/input"
  rm -f "$d/input"
elif ! d="$(mktemp -d "${TMPDIR:-/tmp}/scalex_batch_XXXXXX" 2>/dev/null)"; then
  cat >/dev/null
  echo "scalex_batch: gecici dizin kurulamadi" >&2
  exit 3
fi
trap 'rm -rf "$d"' EXIT
# Sonlandirilirsa (AWX iptali, SSH kopmasi) cocuklar da durur. Isleyicisiz sinyal EXIT tuzagini CALISTIRMAZ.
trap 'kill $(jobs -p) 2>/dev/null; exit 143' TERM INT HUP

for i in $SCALEX_BATCH_IDX; do
  IFS= read -r "PW_$i"
done
# `/tmp` NOEXEC olabilir (AWX 3365082): betik calistirilmaz, `/bin/bash <dosya>` ile OKUNUR.
cat >"$d/runner.sh"

for i in $SCALEX_BATCH_IDX; do
  (
    # Parola kabuk degiskeninden yalniz KENDI runner'inin ortamina gecer; oteki cluster'larin degerleri silinir.
    pw="PW_$i"
    export OCP_PASSWORD="${!pw}"
    for k in $SCALEX_BATCH_KEYS; do
      v="SCALEX_T${i}_${k}"
      export "$k=${!v-}"
    done
    t="$SCALEX_BATCH_TIMEOUT"
    for v in $(compgen -e); do
      case "$v" in SCALEX_T[0-9]*) unset "$v" ;; esac
    done
    unset SCALEX_BATCH_IDX SCALEX_BATCH_KEYS SCALEX_BATCH_TIMEOUT SCALEX_BATCH_LABEL SCALEX_BATCH_DIR
    # Arka planda + `wait`: alt kabuk sinyal alinca `timeout`u (o da runner'i) oldurebilsin; on planda kosan cocuk OKSUZ
    # kalip `oc` cagirmaya devam ederdi.
    timeout "$t" /bin/bash "$d/runner.sh" >"$d/out.$i" 2>"$d/err.$i" </dev/null &
    tp=$!
    trap 'kill "$tp" 2>/dev/null; exit 143' TERM INT HUP
    rc=0
    wait "$tp" || rc=$?
    printf '%s' "$rc" >"$d/rc.$i"
  ) &
done
wait

ROW_RE='^[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;'
for i in $SCALEX_BATCH_IDX; do
  c_var="SCALEX_T${i}_CLUSTER"; j_var="SCALEX_T${i}_JUMP_LABEL"
  c="${!c_var-}"; j="${!j_var-}"
  rc="$(cat "$d/rc.$i" 2>/dev/null || echo 255)"
  cat "$d/out.$i" 2>/dev/null
  if [ "$rc" != "0" ]; then
    sebep="$(tr '\n' '\t' <"$d/err.$i" 2>/dev/null | awk '{ gsub(/[;\r\t]+/, " "); sub(/^[ ]+/, ""); sub(/[ ]+$/, ""); printf "%s", substr($0, 1, 200) }')"
    printf '%s;%s;-;-;RUNNER;FAIL;%s could not complete because of SSH/transport/shell/runtime failure (rc=%s: %s)\n' "$c" "$j" "$SCALEX_BATCH_LABEL" "$rc" "$sebep"
  elif ! grep -Eq "$ROW_RE" "$d/out.$i" 2>/dev/null; then
    printf '%s;%s;-;-;RUNNER;FAIL;%s returned no structured result rows\n' "$c" "$j" "$SCALEX_BATCH_LABEL"
  fi
  printf '__SCALEX_DONE__;%s\n' "$c"
done
exit 0
