// server/ansible/__tests__/spa-package-install.test.js - SPI1..SPI22, SPI28..SPI34, SPI41..SPI89.
// SPI60..SPI78 (2026-11-29): uygulama .env'i (CORS) - kalemde 'env', spi_op=env (kurulu uygulama), kapi esitligi.
// SPI79..SPI89 (2026-12-04): esitleme - kalem op 'upgrade' (kurulu uygulamayi kalem surumune getirir; adim duserse
// nginx_rollback.sh ile ONCEKI surume doner, uygulama silinmez; hic kurulu degilse ilk kurulum yolu).
//
// Intranet SPA paket kurulumu (bmw_portal/spa_package_install): Artifactory'deki paketi PROD intranet
// Nginx sunucusuna ILK KEZ kurar; application.json uygulamanin OCP route'undaki /config'ten (pod'daki
// nginx config.json = ConfigMap application.json sunar) Nginx sunucusunun kendisince cekilir.
// 2026-11-23 kullanici karari "A": bastion / OCP okumasi YOK (ortak AWX envanteri yok); SPI23-27 ve
// SPI35-40 (spa_package_ocp.sh / spa_package_merge.py) betiklerle birlikte kalkti.
//
// Kilitler:
//   * Playbook: '#' yorum yok, '{{ }}' icinde kacisli tirnak yok, gorev adlari Ingilizce ASCII,
//     set_stats son fail'den once, YALNIZ localhost + spi_nginx play'leri (bastion / oc / kimlik
//     dosyasi yok), host play'i www + dzdo + ignore_unreachable, kosu gorevi no_log, girdi kapisi
//     (mod, 1..50 kalem, 1..8 sunucu, izinli sunucu alt kumesi, regex'ler, config_urls 1..3 tekil
//     https://<host>/config), kurum degeri varsayilani YOK, sonucta 'ocp' alani yok.
//   * spa_package_host.sh (GERCEK bash + GERCEK python JSON denetimi, sahte HYSUXSCRIPTS / curl /
//     unzip): plan hicbir sey yazmaz, kurulu hedefin ya da var olan paket dizininin uzerine
//     yazilmaz (SKIP), Content-Type ve yazilabilirlik denetimi, /config gecerli JSON nesnesi
//     (HTML / dizi / bos / 404 / 1 MB ustu -> FAIL config; ilk adres duserse sonraki), apply'da
//     yazilan application.json /config icerigiyle birebir, indirme / zip hatasinda yalniz betigin
//     yazdiklari silinir, nginx_delete.sh yalniz hedef bu kosununsa cagrilir, mutlu yolda betik
//     sirasi ve 7 arguman + job_no; her yolda tek ve son satir RESULT; adres mesaja yazilmaz.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { BASH, BASH_SURUM, posixYol } = require('./fixtures/kabuk.cjs');
const { adaylar, pythonBul } = require('./fixtures/python-bul.cjs');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
// .env'deki sahte sir her kosuda uretilir (repoda sabit sir yok); sizinti kontrolu degerin kendisiyle.
const ENV_SIR = sahteSir('gizli-deger-');
/** .env'deki, portalin dokunmadigi sir satiri (ad ve deger kaynakta yan yana durmaz). */
const SIR_SATIRI = ['SECRET_TOKEN', ENV_SIR].join('=');

const DIR = path.join(__dirname, '..', 'playbooks', 'bmw_portal', 'spa_package_install');
const PLAYBOOK = path.join(DIR, 'spa_package_install.yml');
const HOST_SH = path.join(DIR, 'files', 'spa_package_host.sh');
const PB = fs.readFileSync(PLAYBOOK, 'utf8');

const TIMEOUT_VAR =
  spawnSync(BASH, ['-c', 'timeout 1 true && mktemp --version >/dev/null && echo ok'], {
    encoding: 'utf8'
  }).stdout === 'ok\n';

/** Betigin JSON denetimi icin gercek python (Git Bash'ten gorunen); yoksa davranis testleri KOSMAZ. */
function pythonuBul() {
  for (const [komut, on] of adaylar()) {
    if (on.length) {
      continue;
    }
    const r = spawnSync(
      BASH,
      ['-c', '"$1" -E -s -c "import json" && command -v -- "$1"', '_', komut],
      {
        encoding: 'utf8'
      }
    );
    if (r.status === 0 && r.stdout.trim()) {
      return r.stdout.trim();
    }
  }
  return null;
}
const PY = TIMEOUT_VAR && BASH_SURUM >= 4 ? pythonuBul() : null;
const SKIP = (() => {
  if (!(TIMEOUT_VAR && BASH_SURUM >= 4)) {
    return 'bash 4+ / timeout / mktemp bulunamadi (Git Bash gerekir) - SPA paket betik davranis bekcileri KOSMADI';
  }
  if (!PY) {
    return 'python bulunamadi - SPA paket betik davranis bekcileri KOSMADI';
  }
  return false;
})();

const NS = 'musteri-gelir-prod';
const APP = 'gelir-app-v0';
const VER = '0.8.0-68-prod';
const JOB = '424242';
const URL = `https://repo.invalid/artifactory/ark-binaries/${NS}/${APP}/${VER}.zip`;
const APPJSON = '{\n  "apiUrl": "https://api.invalid",\n  "flag": true\n}\n';
const CFG = (n) => `https://cfg${n}.invalid/config`;

// -- Playbook metni -------------------------------------------------------------------------------

/** Play'leri `- name:` ile baslayan kok ogelere boler. */
function plays() {
  return PB.split(/\n(?=- name: )/).filter((p) => p.startsWith('- name: '));
}

/** Bir gorevin metni (adiyla). Gorev bloklari `- name: "<ad>"` ile baslar. */
function gorev(ad) {
  const i = PB.indexOf(`- name: "${ad}"`);
  assert.ok(i >= 0, `gorev yok: ${ad}`);
  const geri = PB.slice(i + 1);
  const j = geri.search(/\n\s*- name: /);
  return j < 0 ? geri : geri.slice(0, j);
}

test("SPI1 playbook: '#' yorum satiri yok, kacisli tirnak yok", () => {
  const yorumlu = PB.split('\n').filter((l) => /^\s*#/.test(l));
  assert.deepEqual(yorumlu, [], "playbook'ta # yorum satiri var");
  assert.ok(!PB.includes('\\"'), "'{{ }}' icinde ya da YAML'da kacisli tirnak var");
});

test('SPI2 playbook: play ve gorev adlari Ingilizce ASCII', () => {
  const adlar = [...PB.matchAll(/^\s*- name: "([^"]*)"/gm)].map((m) => m[1]);
  assert.ok(adlar.length > 30, `beklenenden az ad: ${adlar.length}`);
  const turkce =
    /\b(ve|icin|basina|sonuc|sonuclari|girdi|kapisi|hata|kalem|sunucu|betik|dogrula|yayinla|temizlik|kopyasi)\b/i;
  for (const ad of adlar) {
    assert.match(ad, /^[\x20-\x7e]+$/, `ASCII olmayan ad: ${ad}`);
    assert.ok(!turkce.test(ad), `Turkce ad: ${ad}`);
  }
});

test('SPI3 playbook: set_stats son fail gorevinden ONCE ve kosulsuz', () => {
  const iStats = PB.indexOf('ansible.builtin.set_stats');
  const iFail = PB.lastIndexOf('ansible.builtin.fail');
  assert.ok(iStats > 0, 'set_stats son fail oncesinde degil');
  assert.ok(iFail > iStats, 'set_stats son fail oncesinde degil');
  assert.match(PB, /spa_package_install_result:/);
  const stats = gorev('spa_package_install_result is published');
  assert.ok(!/\n\s+when:/.test(stats), 'set_stats kosullu');
  assert.ok(!/zip_url/.test(stats), 'zip_url yayinlaniyor');
});

test('SPI4 playbook: Nginx play www + dzdo, ignore_unreachable; erisilemeyen host FAIL', () => {
  const nginx = plays().find((p) => /hosts: spi_nginx/.test(p));
  assert.ok(nginx, 'spi_nginx play yok');
  assert.match(nginx, /\n {2}ignore_unreachable: true\n/);
  assert.match(nginx, /\n {2}become: true\n/);
  assert.match(nginx, /\n {2}become_user: www\n/);
  assert.match(nginx, /\n {2}become_method: dzdo\n/);
  assert.match(nginx, /unreachable/);
  const son = plays().at(-1);
  assert.match(son, /clear_host_errors/);
  assert.match(son, /step: unreachable/);
});

test('SPI5 playbook: bastionsuz - yalniz localhost ve spi_nginx; OCP / kimlik dosyasi yok; ocp alani yok', () => {
  const hedefler = plays().map((p) => /\n {2}hosts: (\S+)/.exec(p)?.[1]);
  assert.deepEqual(hedefler, ['localhost', 'spi_nginx', 'localhost']);
  for (const yasak of [
    /terminal_hosts/,
    /ocp_clusters/,
    /spi_terminal/,
    /credentials\.yaml/,
    /bmw_openshift_jobs/,
    /\boc_bin/,
    /spa_package_ocp/,
    /spa_package_merge/,
    /'ocp':/,
    /step: ocp/,
    /appjson/i
  ]) {
    assert.ok(!yasak.test(PB), `playbookta OCP / bastion izi: ${yasak}`);
  }
  assert.match(gorev('Run the host script per item'), /\n\s+no_log: true/);
  const sonuc = gorev('Result per item');
  assert.match(sonuc, /'version': item\.version,\n\s+'hosts':/, 'sonuc kalemi bicimi');
  assert.ok(!/'cluster'/.test(sonuc), 'sonuc kalemi cluster tasiyor');
});

test('SPI6 playbook: girdi kapisi assert kurallari', () => {
  const kapi = plays()[0];
  const beklenen = [
    "spi_mode in ['plan', 'apply']",
    'spi_items | length >= 1',
    'spi_items | length <= 50',
    'item.hosts | length >= 1',
    'item.hosts | length <= 8',
    "difference(spi_allowed_hosts | map('string') | map('upper') | list) | length) == 0",
    "is match('^https://[!-~]+$')",
    "spi_ns_re: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$'",
    "spi_app_re: '^[A-Za-z0-9]([-A-Za-z0-9._]*[A-Za-z0-9])?$'",
    "spi_ver_re: '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'",
    "spi_host_re: '^[A-Z0-9-]{3,32}$'",
    "is match('^[0-9]{1,18}$')",
    "item.id == (item.namespace ~ '/' ~ item.application)",
    "spi_config_url_re: '^https://([A-Za-z0-9-]{1,63}[.])+[A-Za-z][A-Za-z0-9-]{0,62}/config$'",
    'item.namespace == (item.namespace | trim)',
    'item.application == (item.application | trim)',
    'item.version == (item.version | trim)',
    "(item.config_urls | map('trim') | list) == item.config_urls",
    "(item.config_urls | map('length') | max) <= 268",
    'item.config_urls | length >= 1',
    'item.config_urls | length <= 3',
    "(item.config_urls | select('string') | select('match', spi_config_url_re) | list | length) == (item.config_urls | length)",
    '(item.config_urls | unique | length) == (item.config_urls | length)'
  ];
  for (const b of beklenen) {
    assert.ok(kapi.includes(b), `girdi kapisinda yok: ${b}`);
  }
  assert.match(kapi, /ansible\.builtin\.assert[\s\S]*add_host/, 'add_host kapidan once');
});

test('SPI41 config_urls deseni: Portal adresi gecer, port / yol / http / kullanici / IP / localhost gecmez; uc yerde ayni', () => {
  // Desen JS ile sinanir (anchor'lar disinda JS ve Python re burada ayni davranir); Python '$'in
  // sondaki satir sonunu kabul etmesi SPI48'de gercek Python re + Jinja ile sinanir.
  const desen = /spi_config_url_re: '([^']+)'/.exec(PB)?.[1];
  assert.ok(desen, 'spi_config_url_re yok');
  const re = new RegExp(desen);
  for (const iyi of [
    CFG(1),
    'https://a-b.c.invalid/config',
    'https://x1.apps.c-2.invalid/config'
  ]) {
    assert.ok(re.test(iyi), `reddedildi: ${iyi}`);
  }
  for (const kotu of [
    'http://cfg1.invalid/config',
    'https://cfg1.invalid/config/',
    'https://cfg1.invalid:8443/config',
    'https://cfg1.invalid/config?x=1',
    'https://user@cfg1.invalid/config',
    'https://cfg 1.invalid/config',
    'https://cfg1.invalid/ready',
    'https://169.254.169.254/config',
    'https://127.0.0.1/config',
    'https://localhost/config',
    'https://intranetapp/config',
    'https://a.b.123/config',
    'https://cfg1.invalid./config'
  ]) {
    assert.ok(!re.test(kotu), `kabul edildi: ${kotu}`);
  }
  // Ayni desen Portal'da (host) ve betikte (url): biri gevserse digerleri onu yakalamaz.
  const portal = fs.readFileSync(
    path.join(__dirname, '..', '..', 'nginx-console', 'spa-paket-kurulum.cjs'),
    'utf8'
  );
  const portalHost = /const ROUTE_HOST_RE = \/\^(.+)\$\/;/.exec(portal)?.[1];
  assert.equal(
    `^https://${portalHost}/config$`,
    desen,
    'Portal ROUTE_HOST_RE playbook deseninden farkli'
  );
  const betikDesen = /^CFG_URL_RE='([^']+)'$/m.exec(fs.readFileSync(HOST_SH, 'utf8'))?.[1];
  assert.equal(`^${betikDesen}$`, desen, 'betik CFG_URL_RE playbook deseninden farkli');
  const kos = gorev('Run the host script per item');
  assert.match(kos, /SPI_CONFIG_URLS: "\{\{ item\.config_urls \| join\(' '\) \}\}"/);
  assert.match(
    kos,
    /SPI_PYTHON: "\{\{ ansible_facts\['discovered_interpreter_python'\] \| default\('', true\) \}\}"/
  );
  assert.match(gorev('Jobs per nginx host'), /'config_urls': item\.0\.config_urls/);
});

test('SPI7 playbook: kurum degerinin varsayilani yok, sabit adres / sunucu yok', () => {
  for (const m of PB.matchAll(/spi_package_base_url \| default\(([^)]*)\)/g)) {
    assert.equal(m[1], "'', true", `spi_package_base_url varsayilani: ${m[1]}`);
  }
  for (const m of PB.matchAll(/spi_allowed_hosts[^|\n]*\| default\(([^)]*)\)/g)) {
    assert.equal(m[1], '[], true', `spi_allowed_hosts varsayilani: ${m[1]}`);
  }
  assert.ok(!/https:\/\/[a-z0-9]/i.test(PB), 'playbookta sabit https adresi');
  assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(PB), 'playbookta IP');
});

test('SPI8 playbook: gecici betik, sha1 dogrulama, timeout -k, temizlik', () => {
  assert.match(PB, /prefix: \.spa_package_host\./);
  assert.equal((PB.match(/checksum_algorithm: sha1/g) || []).length, 2);
  // 2026-11-24 (PR-R): dis sinir ic butceden turetilir (HEAD + 3 /config + indirme + adimlar + dogrulama + pay).
  // 2026-12-04 (esitleme): en kotu yol 8 adim (5 kurulum + nginx_rollback + syntax_check + reload) -> 9 adim payi;
  // KILL payi TERM'deki esitleme geri almasina (3 adim) yeter: indirme + 3 x adim + 60.
  assert.match(PB, /timeout -k \{\{ spi_kill_grace \}\} \{\{ spi_run_timeout \}\} bash/);
  assert.match(
    PB,
    /\{\{ 60 \+ 90 \+ \(spi_dl_timeout \| int\) \+ 9 \* \(\(spi_step_timeout \| int\) \+ 10\) \+ 40 \+ 120 \+ 2 \* 60 \}\}/
  );
  assert.match(
    PB,
    /spi_kill_grace: "\{\{ \(spi_dl_timeout \| int\) \+ 3 \* \(spi_step_timeout \| int\) \+ 60 \}\}"/
  );
  assert.match(
    gorev('Run the host script per item'),
    /SPI_STEP_TIMEOUT: "\{\{ spi_step_timeout \| string \}\}"/
  );
  assert.match(gorev('Remove the script'), /state: absent/);
  // Temizlikte assert YOK: tek sunucuda dusen assert yayin play'ini hic kosturmazdi (set_stats kaybolurdu).
  const always = PB.split('- name: "SPA package install - install on nginx hosts"')[1]
    .split('\n      always:\n')[1]
    .split('- name: "SPA package install - publish the result"')[0];
  assert.ok(!/ansible\.builtin\.assert/.test(always), 'always icinde assert');
  assert.match(always, /spi_cleanup_error:/);
  assert.match(PB, /cleanup_errors: "\{\{ spi_cleanup_errors \| default\(\[\]\) \}\}"/);
  assert.match(
    gorev('Run the host script per item'),
    /== \(hostvars\['localhost'\]\.spi_host_src_sha1 \| default\('x'\)\)/
  );
});

test('SPI9 playbook: betige stdin gitmez; job numarasi ve TLS bayragi', () => {
  const kos = gorev('Run the host script per item');
  assert.ok(!/\bstdin:/.test(kos), 'betige stdin gidiyor (application.json artik /configten)');
  assert.match(kos, /SPI_JOB_NO: "\{\{ hostvars\['localhost'\]\.spi_job_no \}\}"/);
  assert.match(
    kos,
    /SPI_INSECURE: "\{\{ '0' if \(hostvars\['localhost'\]\.spi_validate_certs \| default\(true\) \| bool\) else '1' \}\}"/
  );
});

// -- spa_package_host.sh --------------------------------------------------------------------------

const SAHTE_NGINX = [
  '#!/bin/bash',
  'n=$(basename "$0" .sh); n=${n#nginx_}',
  'printf \'%s %s %s\\n\' "nginx_${n}.sh" "$#" "$*" >> "$CALLS"',
  'rcvar="FAKE_RC_${n}"; rc=${!rcvar:-0}',
  // FAKE_SLEEP_<adim>: adim isini yaptiktan sonra bekler (TERM ile kesinti testi, SPI49).
  'svar="FAKE_SLEEP_${n}"',
  'case "$n" in',
  '  unzip)',
  '    [ -n "${FAKE_UNZIP_NODIR:-}" ] && exit "$rc"',
  // Gercek betik gibi: canli dizin varsa <app>_<job> yedegine tasinir (nginx_rollback.sh'in kaynagi, SPI81+).
  '    a="$SPI_APP_ROOT/$2/$3"; [ -d "$a" ] && [ ! -e "${a}_$7" ] && mv "$a" "${a}_$7"',
  '    mkdir -p "$SPI_APP_ROOT/$2/$3"; printf \'%s\\n\' "${FAKE_UNZIP_VERSION:-$4}" > "$SPI_APP_ROOT/$2/$3/.version"',
  '    [ -n "${FAKE_FOREIGN_BACKUP:-}" ] && mkdir -p "$SPI_APP_ROOT/$2/$3_${FAKE_FOREIGN_BACKUP}" ;;',
  '  configuration)',
  // Gercek betik gibi: var olan conf'lar <conf>_<job> olarak yedeklenir, .env source edilir ve origin map satiri
  // (gercek bicim) sunucu conf'una yazilir; gorulen origin $CALLS.envseen'e, sahte curl icin .fake-origin-<ad>'a.
  '    for c in "$SPI_CONF_DIR/$3-$2.conf" "$SPI_CONF_DIR/application-confs/$3-$2.conf"; do [ -f "$c" ] && cp -p "$c" "${c}_$7"; done',
  // .env SOURCE edilir (gercek betik gibi: tirnaksiz a|b boru olur, deger bos kalir). Map satirlari gercek
  // bicimde: methods / headers map basligi, null satiri, origin (bos origin '()' uretir).
  '    ( [ -f "$SPI_HYS_ROOT/$2/$3/.env" ] && . "$SPI_HYS_ROOT/$2/$3/.env"; printf \'%s\\n\' "${ACCESS_CONTROL_ALLOW_ORIGIN:-}" "${ACCESS_CONTROL_ALLOW_METHODS:-}" "${ACCESS_CONTROL_ALLOW_HEADERS:-}" "${ACCESS_CONTROL_ALLOW_NULL_ORIGIN:-}" ) > "$CALLS.vals" 2>/dev/null',
  '    { read -r o; read -r m; read -r h; read -r nl; } < "$CALLS.vals"',
  '    printf \'%s\\n\' "$o" >> "$CALLS.envseen"',
  '    mkdir -p "$SPI_CONF_DIR/application-confs"',
  String.raw`    nl=$(printf %s "$nl" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]'); { printf "map '%s' \$allowed_methods_x {\n" "$m"; printf "map '%s' \$allowed_headers_x {\n" "$h"; [ "$nl" = true ] && echo "  null 'null';"; if [ "$o" = "*" ]; then echo "  default '*';"; else printf '%s(%s)$ %s\n' '  ~*^https?:\/\/' "$o" "'\$http_origin';"; fi;` +
    ' echo "server {"; echo "listen 192.0.2.10:443 ssl;"; echo "server_name $3-$2.apps.invalid;"; echo "include ${FAKE_CONF_INCLUDE:-$SPI_CONF_DIR/application-confs/$3-$2.conf};"; echo "}"; } > "$SPI_CONF_DIR/$3-$2.conf"',
  '    printf %s "$o" > "$SPI_CONF_DIR/.fake-origin-$3-$2.apps.invalid"',
  '    echo "location / { root ${FAKE_CONF_ROOT:-$SPI_APP_ROOT/$2/$3/}; }" > "$SPI_CONF_DIR/application-confs/$3-$2.conf" ;;',
  // Gercek 6-nginx_rollback.sh gibi: <app>_<job> canli dizine, uygulama conf'u <conf>_<job>'dan; yedek yoksa 49.
  // Sunucu conf'unu geri ALMAZ (gercek betik de almaz). FAKE_RC_rollback verilirse hicbir sey yapmadan o kod.
  '  rollback)',
  '    [ "$rc" = 0 ] || exit "$rc"',
  '    a="$SPI_APP_ROOT/$2/$3"; [ -d "${a}_$7" ] || exit 49',
  '    rm -rf "$a"; mv "${a}_$7" "$a"',
  '    ac="$SPI_CONF_DIR/application-confs/$3-$2.conf"; cp -p "${ac}_$7" "$ac" || exit 56 ;;',
  '  delete) rm -rf "$SPI_APP_ROOT/$1/$2" "$SPI_HYS_ROOT/$1/$2" "$SPI_CONF_DIR/$2-$1.conf" "$SPI_CONF_DIR/application-confs/$2-$1.conf" ;;',
  'esac',
  // FAKE_LOCK_PROBE=<uygulama kilidi dizini>: adim kosarken kilidin sahibi (owner step=) $CALLS.lock'a (SPI71).
  '[ -n "${FAKE_LOCK_PROBE:-}" ] && { sed -n "s/^step=//p" "$FAKE_LOCK_PROBE/owner" 2>/dev/null | grep . || echo yok; } >> "$CALLS.lock"',
  '[ -n "${!svar:-}" ] && { echo "$n" >> "$CALLS.sleeping"; sleep "${!svar}"; }',
  'exit "$rc"',
  ''
].join('\n');

// /config adresleri https://cfg<n>.invalid/config: cevap FAKE_CFG<n>_RC (curl cikis kodu),
// FAKE_CFG<n>_CODE (HTTP, varsayilan 200) ve FAKE_CFG<n>_BODY (govde dosyasi; varsayilan
// FAKE_CFG_BODY) ile verilir.
const SAHTE_CURL = [
  '#!/bin/bash',
  'echo "curl $*" >> "$CALLS"',
  'out=""; head=0; w=""; url=""; resolve=0; hdr=""; px=""; np=0; hh=""',
  'while [ $# -gt 0 ]; do',
  '  case "$1" in',
  '    -sSI) head=1 ;;',
  '    -H) hh="$2"; shift ;;',
  '    -o) out="$2"; shift ;;',
  '    -w) w="$2"; shift ;;',
  '    -D) hdr="$2"; shift ;;',
  '    -x) px="$2"; shift ;;',
  '    --noproxy) np=1; shift ;;',
  '    --resolve) resolve=1; shift ;;',
  '    --max-time|--max-redirs|--proto|--proto-redir|--max-filesize) shift ;;',
  '    https://*) url="$1" ;;',
  '  esac',
  '  shift',
  'done',
  // Gercek curl gibi (2026-11-28): --noproxy yoksa ortamdaki no_proxy -x vekilini atlatir, ortamdaki
  // https_proxy / all_proxy da kullanilir (erisilemeyen vekil: rc=5). FAKE_PROXY_ONLY=1: paket adresine
  // yalniz vekilden gidilir (dogrudan zaman asimi, rc=28; saha job 3613959). /config ve dogrulama vekilden
  // giderse rc=97 (saha: route adresine dogrudan 200).
  'if [ $np = 0 ]; then',
  '  [ -n "$px" ] && [ -n "${no_proxy:-}${NO_PROXY:-}" ] && px=""',
  '  [ -z "$px" ] && [ -n "${https_proxy:-}${HTTPS_PROXY:-}${all_proxy:-}${ALL_PROXY:-}" ] && exit 5',
  'fi',
  'if [ $resolve = 1 ] || [[ "$url" =~ ^https://cfg[0-9]\\.invalid/config$ ]]; then',
  '  [ -n "$px" ] && exit 97',
  'elif [ "${FAKE_PROXY_ONLY:-0}" = 1 ] && [ "$px" != "${FAKE_PROXY_EXPECT:-}" ]; then',
  '  exit 28',
  'fi',
  // /config: basliklar -D dosyasina, govde -o hedefine ("-" = stdout). FAKE_CFG<n>_STREAM=1:
  // Content-Length'siz akan govde (64 KB parcalar, en cok 1000); yazilan parca sayisi $CALLS.stream'e.
  'if [ $resolve = 0 ] && [[ "$url" =~ ^https://cfg([0-9])\\.invalid/config$ ]]; then',
  '  n=${BASH_REMATCH[1]}',
  '  rcv="FAKE_CFG${n}_RC"; codev="FAKE_CFG${n}_CODE"; bodyv="FAKE_CFG${n}_BODY"; strv="FAKE_CFG${n}_STREAM"',
  '  [ "${!rcv:-0}" = 0 ] || exit "${!rcv}"',
  '  [ -n "$hdr" ] && printf \'HTTP/1.1 %s X\\r\\n\\r\\n\' "${!codev:-200}" > "$hdr"',
  '  [ "$out" = - ] || exec > "$out"',
  '  if [ "${!strv:-0}" = 1 ]; then',
  "    parca=$(printf '%065536d' 0); i=0",
  '    while [ $i -lt 1000 ]; do printf \'%s\' "$parca" || exit 23; i=$((i+1)); echo $i > "$CALLS.stream"; done',
  '    exit 0',
  '  fi',
  '  cat "${!bodyv:-$FAKE_CFG_BODY}" || exit 23',
  '  exit 0',
  'fi',
  'if [ $head = 1 ]; then',
  '  [ "${FAKE_HEAD_RC:-0}" = 0 ] || exit "$FAKE_HEAD_RC"',
  // Gercek curl -I vekilden (-x, https hedef) once vekilin CONNECT yanit blogunu yazar (SPI58).
  '  [ -n "$px" ] && printf \'HTTP/1.1 200 Connection established\\r\\nProxy-Agent: X\\r\\n\\r\\n\'',
  '  printf \'HTTP/1.1 %s X\\r\\nContent-Length: %s\\r\\n\' "${FAKE_HEAD_CODE:-200}" "${FAKE_CL:-2048}"',
  '  [ "${FAKE_CT-application/zip}" = - ] || printf \'Content-Type: %s\\r\\n\' "${FAKE_CT-application/zip}"',
  "  printf '\\r\\n'",
  '  exit 0',
  'fi',
  // CORS yankisi (env kipi dogrulamasi, -D -): sahte nginx gibi conf'taki origin'e gore. '*' -> '*'; Origin
  // ^https?://(<origin>)$ ile eslesirse ayni deger; FAKE_ACAO verilirse o (bos = baslik yok).
  'if [ $resolve = 1 ] && [ "$hdr" = - ]; then',
  '  name=${url#https://}; name=${name%%/*}',
  '  re=$(cat "$SPI_CONF_DIR/.fake-origin-$name" 2>/dev/null); o=${hh#Origin: }; a=""',
  '  if [ "$re" = "*" ]; then a="*"; elif [ -n "$re" ] && [ -n "$hh" ] && [[ "$o" =~ ^https?://($re)$ ]]; then a=$o; fi',
  '  [ -n "${FAKE_ACAO+x}" ] && a=$FAKE_ACAO',
  "  printf 'HTTP/1.1 200 OK\\r\\n'; [ -n \"$a\" ] && printf 'Access-Control-Allow-Origin: %s\\r\\n' \"$a\"; printf '\\r\\n'; exit 0",
  'fi',
  // Gercek sablon: /ready bir dizine alias, nginx sondaki '/' icin her zaman 301 doner (job 3590287).
  // FAKE_VERIFY_SEQ="404 404 200": dogrulama cagrisi basina siradaki kod (son kod tekrarlanir; reload yarisi, SPI59).
  'if [ -n "$w" ] && [ -n "${FAKE_VERIFY_SEQ:-}" ]; then i=$(cat "$CALLS.vseq" 2>/dev/null || echo 0); set -- $FAKE_VERIFY_SEQ; shift $(( i < $# ? i : $# - 1 )); printf "%s" "$1"; echo $((i+1)) > "$CALLS.vseq"; exit 0; fi',
  'if [ -n "$w" ]; then case "$url" in */ready) printf 301 ;; *) printf \'%s\' "${FAKE_VERIFY_CODE:-200}" ;; esac; exit 0; fi',
  // Indirme govdesi -o - ile stdout'a (2026-11-24: head -c siniri). FAKE_DL_STREAM=N: Content-Length'siz N x 64 KB.
  '[ "$out" = - ] || exec > "$out"',
  'if [ "${FAKE_DL_RC:-0}" != 0 ]; then printf partial; exit "$FAKE_DL_RC"; fi',
  'if [ -n "${FAKE_DL_STREAM:-}" ]; then',
  "  parca=$(printf '%065536d' 0); i=0",
  '  while [ $i -lt "$FAKE_DL_STREAM" ]; do printf \'%s\' "$parca" || exit 23; i=$((i+1)); echo $i > "$CALLS.dlstream"; done',
  '  exit 0',
  'fi',
  'printf PKfake',
  '[ -n "${FAKE_DL_ALSO:-}" ] && printf foreign > "$FAKE_DL_ALSO_DIR/$FAKE_DL_ALSO"',
  '[ -n "${FAKE_DL_MKDIR:-}" ] && mkdir -p "$FAKE_DL_MKDIR"',
  'exit 0',
  ''
].join('\n');

const SAHTE_UNZIP = [
  '#!/bin/bash',
  'echo "unzip $*" >> "$CALLS"',
  'case "$1" in',
  '  -tq) exit "${FAKE_UNZIP_T_RC:-0}" ;;',
  '  -Z1) for f in ${FAKE_ZIP_LIST:-index.html main.js assets/a.css}; do echo "$f"; done ;;',
  'esac',
  'exit 0',
  ''
].join('\n');

// hostname: ad (kilit sahibi) ve -I (env kipi: listen IP == ilk IP denetimi). FAKE_HOST_IPS ile degisir.
const SAHTE_HOSTNAME = [
  '#!/bin/bash',
  'if [ "${1:-}" = -I ]; then echo "${FAKE_HOST_IPS-192.0.2.10 198.51.100.7}"; else echo sahte-nginx; fi',
  ''
].join('\n');

const BETIKLER = [
  'pre_deployment',
  'unzip',
  'configuration',
  'syntax_check',
  'reload',
  'cleanup_backup',
  'delete',
  'rollback'
];

function yaz(dosya, icerik) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  fs.writeFileSync(dosya, icerik, { mode: 0o755 });
}

/** Sahte sunucu agaci: HYSUXSCRIPTS, /hysdeploy, /usr/nginx, curl, unzip. */
function sahteSunucu(eksik = []) {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'spa-pkg-host-'));
  const d = {
    kok,
    scripts: path.join(kok, 'HYSUXSCRIPTS'),
    hys: path.join(kok, 'hysdeploy'),
    apps: path.join(kok, 'applications'),
    conf: path.join(kok, 'conf.d'),
    calls: path.join(kok, 'calls.txt'),
    curl: path.join(kok, 'bin', 'curl'),
    unzip: path.join(kok, 'bin', 'unzip'),
    hostname: path.join(kok, 'bin', 'hostname'),
    tmp: path.join(kok, 'tmp'),
    govde: path.join(kok, 'govde')
  };
  for (const b of BETIKLER) {
    if (!eksik.includes(b)) {
      yaz(path.join(d.scripts, `nginx_${b}.sh`), SAHTE_NGINX);
    }
  }
  for (const x of [d.hys, d.apps, d.conf, d.tmp, d.govde]) {
    fs.mkdirSync(x, { recursive: true });
  }
  yaz(d.curl, SAHTE_CURL);
  yaz(d.unzip, SAHTE_UNZIP);
  yaz(d.hostname, SAHTE_HOSTNAME);
  fs.writeFileSync(d.calls, '');
  fs.writeFileSync(path.join(d.govde, 'gecerli.json'), APPJSON);
  return d;
}

/** /config govdesi olarak kullanilacak dosyayi yazar; betige verilecek (posix) yolu dondurur. */
function govde(d, ad, icerik) {
  const f = path.join(d.govde, ad);
  fs.writeFileSync(f, icerik);
  return posixYol(f);
}

/** hostKos ortami (sahte agac, sahte araclar). */
function temelOrtam(d) {
  return {
    ...process.env,
    SPI_MODE: 'apply',
    SPI_NS: NS,
    SPI_APP: APP,
    SPI_VERSION: VER,
    SPI_JOB_NO: JOB,
    SPI_ZIP_URL: URL,
    SPI_CONFIG_URLS: CFG(1),
    SPI_PYTHON: PY || '',
    FAKE_CFG_BODY: posixYol(path.join(d.govde, 'gecerli.json')),
    TMPDIR: posixYol(d.tmp),
    SPI_SCRIPTS_DIR: posixYol(d.scripts),
    SPI_HYS_ROOT: posixYol(d.hys),
    SPI_APP_ROOT: posixYol(d.apps),
    SPI_CONF_DIR: posixYol(d.conf),
    SPI_CURL: posixYol(d.curl),
    SPI_UNZIP: posixYol(d.unzip),
    SPI_HOSTNAME: posixYol(d.hostname),
    CALLS: posixYol(d.calls),
    // Reload yarisi bekleme suresi: mevcut testler eski aninda davranisi olcer; SPI59 ayrica bekler.
    SPI_VERIFY_WAIT: '0'
  };
}

/** Betigin ciktisindan tek RESULT satiri; ortak denetimler (gecici dizin, /config sizintisi). */
function sonucOku(d, r) {
  const satirlar = r.stdout.replace(/\n$/, '').split('\n');
  const sonuclar = satirlar.filter((l) => l.startsWith('RESULT\t'));
  assert.equal(sonuclar.length, 1, `tek RESULT satiri olmali:\n${r.stdout}\n${r.stderr}`);
  assert.equal(satirlar.at(-1), sonuclar[0], `RESULT son satir degil:\n${r.stdout}`);
  const [, status, step, ...msg] = sonuclar[0].split('\t');
  assert.deepEqual(
    fs.readdirSync(d.tmp).filter((f) => f.startsWith('.spa_package_cfg')),
    [],
    'kosuya ozel /config gecici dizini silinmedi'
  );
  assert.ok(!r.stdout.includes('api.invalid'), `/config icerigi ciktiya yazildi:\n${r.stdout}`);
  assert.ok(!/cfg\d\.invalid/.test(r.stdout), `/config adresi ciktiya yazildi:\n${r.stdout}`);
  const calls = fs.readFileSync(d.calls, 'utf8').trim().split('\n').filter(Boolean);
  return { r, status, step, message: msg.join('\t'), calls };
}

/** Betigi kosturur; RESULT satirini ve cagrilari dondurur. */
function hostKos(d, env = {}) {
  const r = spawnSync(BASH, [posixYol(HOST_SH)], {
    encoding: 'utf8',
    input: '',
    env: { ...temelOrtam(d), ...env }
  });
  return sonucOku(d, r);
}

function sahteIle(eksik, fn) {
  const d = sahteSunucu(eksik);
  try {
    return fn(d);
  } finally {
    fs.rmSync(d.kok, { recursive: true, force: true });
  }
}

const nginxCagrilari = (calls) => calls.filter((c) => c.startsWith('nginx_'));
const curlCagrilari = (calls) => calls.filter((c) => c.startsWith('curl '));
const hysDir = (d) => path.join(d.hys, NS, APP);
const nsDir = (d) => path.join(d.hys, NS);

test(
  'SPI10 host plan: PLAN_OK, hicbir sey yazmaz, deployment betigi cagrilmaz',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.equal(s.step, 'check');
      assert.equal(s.r.status, 0);
      assert.equal(fs.existsSync(hysDir(d)), false, 'plan /hysdeploy dizini acti');
      assert.deepEqual(nginxCagrilari(s.calls), []);
      const curl = curlCagrilari(s.calls);
      assert.equal(curl.length, 2);
      assert.match(curl[0], /-sSI/);
      assert.match(curl[1], /--proto =https --proto-redir =https/);
      assert.match(curl[1], /--max-filesize 1048576 /);
      assert.match(curl[1], /--max-time 30 /);
      assert.ok(curl[1].endsWith(` ${CFG(1)}`), curl[1]);
      assert.match(s.message, /application\.json 1\. config adresinden alindi/);
      assert.ok(!curl[0].includes(' -k '), 'varsayilan TLS dogrulamasi kapali');
      assert.ok(!s.message.includes('repo.invalid'), 'mesajda paket adresi');
    })
);

test('SPI11 host: hedeflerden biri varsa SKIP, uzerine yazilmaz', { skip: SKIP }, () => {
  const hedefler = [
    (d) => fs.mkdirSync(path.join(d.apps, NS, APP), { recursive: true }),
    (d) => fs.writeFileSync(path.join(d.conf, `${APP}-${NS}.conf`), 'x'),
    (d) => {
      fs.mkdirSync(path.join(d.conf, 'application-confs'), { recursive: true });
      fs.writeFileSync(path.join(d.conf, 'application-confs', `${APP}-${NS}.conf`), 'x');
    }
  ];
  for (const kur of hedefler) {
    sahteIle([], (d) => {
      kur(d);
      const s = hostKos(d);
      assert.equal(s.status, 'SKIP', s.r.stdout);
      assert.match(s.message, /zaten kurulu/);
      assert.equal(s.r.status, 0);
      assert.deepEqual(nginxCagrilari(s.calls), []);
      assert.deepEqual(curlCagrilari(s.calls), [], 'SKIP iken paket adresine gidildi');
      assert.equal(fs.existsSync(hysDir(d)), false);
    });
  }
});

test('SPI12 host: indirme hatasi FAIL download, dosya / dizin kalmaz', { skip: SKIP }, () =>
  sahteIle([], (d) => {
    const s = hostKos(d, { FAKE_DL_RC: '22' });
    assert.equal(s.status, 'FAIL');
    assert.equal(s.step, 'download');
    assert.match(s.message, /curl rc=22/);
    assert.equal(s.r.status, 1);
    assert.equal(fs.existsSync(hysDir(d)), false, 'betigin actigi dizin kaldi');
    assert.equal(fs.existsSync(nsDir(d)), false, 'betigin actigi namespace dizini kaldi');
    assert.deepEqual(nginxCagrilari(s.calls), []);
  })
);

test(
  'SPI13 host: /hysdeploy/<ns>/<app> onceden varsa SKIP, hicbir seye dokunulmaz',
  { skip: SKIP },
  () => {
    for (const mod of ['plan', 'apply']) {
      sahteIle([], (d) => {
        fs.mkdirSync(hysDir(d), { recursive: true });
        fs.writeFileSync(path.join(hysDir(d), '.env'), 'X=1\n');
        const s = hostKos(d, { SPI_MODE: mod });
        assert.equal(s.status, 'SKIP', s.r.stdout);
        assert.equal(s.step, 'check');
        assert.match(
          s.message,
          /paket dizini zaten var \(pipeline yuklemis olabilir\); elle bakin/
        );
        assert.equal(s.r.status, 0);
        assert.deepEqual(curlCagrilari(s.calls), [], 'SKIP iken paket adresine gidildi');
        assert.deepEqual(nginxCagrilari(s.calls), []);
        assert.deepEqual(fs.readdirSync(hysDir(d)), ['.env']);
      });
    }
  }
);

test(
  'SPI29 host: namespace dizini betik actiysa 777 ve hatada bossa silinir; onceden varsa kalir',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const s = hostKos(d);
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.ok(fs.statSync(nsDir(d)).isDirectory());
      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(nsDir(d)).mode & 0o777, 0o777, 'namespace dizini 777 degil');
      }
    });
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_UNZIP_T_RC: '2' });
      assert.equal(s.step, 'zip_check');
      assert.equal(fs.existsSync(nsDir(d)), false, 'bos namespace dizini kaldi');
    });
    sahteIle([], (d) => {
      fs.mkdirSync(path.join(nsDir(d), 'baska-app'), { recursive: true });
      const s = hostKos(d, { FAKE_DL_RC: '22' });
      assert.equal(s.step, 'download');
      assert.deepEqual(
        fs.readdirSync(nsDir(d)),
        ['baska-app'],
        'onceden var olan ns dizini bozuldu'
      );
    });
    const kaynak = fs.readFileSync(HOST_SH, 'utf8');
    assert.match(kaynak, /NS_CREATED=1\n\s+chmod 0777 -- "\$NS_DIR"/);
  }
);

test(
  'SPI30 host: indirme sirasinda hedef olusursa FAIL check, nginx_delete cagrilmaz, indirilen silinir',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const hedef = path.join(d.apps, NS, APP);
      const s = hostKos(d, { FAKE_DL_MKDIR: posixYol(hedef) });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'check');
      assert.match(s.message, /kurulum sirasinda baska bir deployment hedefi olusturdu/);
      assert.deepEqual(
        nginxCagrilari(s.calls),
        [],
        'deployment betigi ya da nginx_delete cagrildi'
      );
      assert.equal(fs.existsSync(hysDir(d)), false, 'indirilen dosyalar kaldi');
      assert.equal(fs.existsSync(nsDir(d)), false);
      assert.ok(fs.existsSync(hedef), 'baskasinin hedefi silindi');
    })
);

test(
  'SPI31 host: geri alma yalniz hedef bu kosununsa nginx_delete; degilse dokunulmaz',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_RC_configuration: '7', FAKE_UNZIP_VERSION: '9.9.9-baska' });
      assert.equal(s.step, 'configuration');
      assert.match(
        s.message,
        /geri alma yapilmadi: hedef baska bir surec tarafindan degistirilmis \(\.version 9\.9\.9-baska\)/
      );
      assert.ok(!nginxCagrilari(s.calls).some((c) => c.startsWith('nginx_delete')));
      assert.ok(fs.existsSync(path.join(d.apps, NS, APP)));
    });
    // Ayni surumu kuran baska bir deployment araya girdi: onun unzip yedegi (<app>_<baska job>) var.
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_RC_configuration: '7', FAKE_FOREIGN_BACKUP: '313131' });
      assert.equal(s.step, 'configuration');
      assert.match(s.message, /geri alma yapilmadi: .*baska bir isin yedegi var: .*_313131/);
      assert.ok(!nginxCagrilari(s.calls).some((c) => c.startsWith('nginx_delete')));
      assert.ok(fs.existsSync(path.join(d.apps, NS, APP)));
    });
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_RC_pre_deployment: '59' });
      assert.equal(s.step, 'pre_deployment');
      assert.match(s.message, /geri alma: hedef olusmamisti, indirilen dosyalar silindi/);
      assert.ok(!nginxCagrilari(s.calls).some((c) => c.startsWith('nginx_delete')));
      assert.equal(fs.existsSync(hysDir(d)), false);
      assert.equal(fs.existsSync(nsDir(d)), false);
    });
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_UNZIP_NODIR: '1', FAKE_RC_syntax_check: '5' });
      assert.equal(s.step, 'syntax_check');
      assert.match(s.message, /geri alma: nginx_delete\.sh rc=0/);
      assert.equal(nginxCagrilari(s.calls).at(-1), `nginx_delete.sh 2 ${NS} ${APP}`);
    });
    sahteIle([], (d) => {
      const s = hostKos(d, {
        FAKE_UNZIP_NODIR: '1',
        FAKE_RC_syntax_check: '5',
        FAKE_CONF_ROOT: '/baska/yer/'
      });
      assert.match(s.message, /geri alma yapilmadi: .*conf baska yeri gosteriyor/);
      assert.ok(!nginxCagrilari(s.calls).some((c) => c.startsWith('nginx_delete')));
    });
  }
);

test(
  'SPI32 host: hedef zip onceden varsa uzerine yazilmaz ve silinmez; yalniz .part silinir',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_DL_ALSO: `${VER}.zip`, FAKE_DL_ALSO_DIR: posixYol(hysDir(d)) });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'zip_check');
      assert.match(s.message, /hedef paket zaten var, uzerine yazilmadi/);
      assert.match(s.message, /bos degil, birakildi/);
      assert.deepEqual(fs.readdirSync(hysDir(d)), [`${VER}.zip`]);
      assert.equal(fs.readFileSync(path.join(hysDir(d), `${VER}.zip`), 'utf8'), 'foreign');
      assert.deepEqual(nginxCagrilari(s.calls), []);
    })
);

test('SPI33 host plan: Content-Type ZIP degilse FAIL check', { skip: SKIP }, () => {
  const durumlar = [
    ['application/zip', 'PLAN_OK'],
    ['Application/X-Zip-Compressed', 'PLAN_OK'],
    ['application/octet-stream; charset=binary', 'PLAN_OK'],
    ['text/html; charset=utf-8', 'FAIL'],
    ['application/json', 'FAIL'],
    ['-', 'FAIL']
  ];
  for (const [ct, beklenen] of durumlar) {
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan', FAKE_CT: ct });
      assert.equal(s.status, beklenen, `${ct}: ${s.r.stdout}`);
      if (beklenen === 'FAIL') {
        assert.equal(s.step, 'check');
        assert.match(s.message, /paket ZIP degil \(Content-Type: /);
      }
    });
  }
});

test('SPI34 host plan: /hysdeploy yazilabilir degilse FAIL check', { skip: SKIP }, () => {
  sahteIle([], (d) => {
    const s = hostKos(d, { SPI_MODE: 'plan', SPI_HYS_ROOT: posixYol(path.join(d.kok, 'yok')) });
    assert.equal(s.status, 'FAIL', s.r.stdout);
    assert.match(s.message, /yazilabilir degil/);
    assert.deepEqual(curlCagrilari(s.calls), []);
  });
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  if (process.platform === 'win32' || root) {
    return;
  }
  sahteIle([], (d) => {
    fs.mkdirSync(nsDir(d), { recursive: true });
    fs.chmodSync(nsDir(d), 0o555);
    try {
      const s = hostKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.match(s.message, new RegExp(`${NS} yazilabilir degil`));
    } finally {
      fs.chmodSync(nsDir(d), 0o755);
    }
  });
});

test('SPI14 host: bozuk zip FAIL zip_check, dosya kalmaz', { skip: SKIP }, () =>
  sahteIle([], (d) => {
    const s = hostKos(d, { FAKE_UNZIP_T_RC: '2' });
    assert.equal(s.status, 'FAIL');
    assert.equal(s.step, 'zip_check');
    assert.match(s.message, /bozuk/);
    assert.equal(fs.existsSync(hysDir(d)), false);
  })
);

test('SPI15 host: arsiv kokunde index.html yoksa FAIL zip_check', { skip: SKIP }, () =>
  sahteIle([], (d) => {
    const s = hostKos(d, { FAKE_ZIP_LIST: 'dist/index.html main.js' });
    assert.equal(s.status, 'FAIL');
    assert.equal(s.step, 'zip_check');
    assert.match(s.message, /index\.html yok/);
    assert.equal(fs.existsSync(hysDir(d)), false);
  })
);

test(
  'SPI16 host: configuration duserse nginx_delete.sh ile geri alinir, mesaj sonucu yazar',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_RC_configuration: '7' });
      assert.equal(s.status, 'FAIL');
      assert.equal(s.step, 'configuration');
      assert.match(s.message, /nginx_configuration\.sh rc=7/);
      assert.match(s.message, /geri alma: nginx_delete\.sh rc=0/);
      const n = nginxCagrilari(s.calls);
      assert.equal(n.at(-1), `nginx_delete.sh 2 ${NS} ${APP}`);
      assert.ok(!n.some((c) => c.startsWith('nginx_syntax_check')), 'hatadan sonra devam edildi');
      assert.equal(fs.existsSync(path.join(d.apps, NS, APP)), false);
    })
);

test('SPI17 host: geri alma da duserse mesaj elle inceleme ister', { skip: SKIP }, () =>
  sahteIle([], (d) => {
    const s = hostKos(d, { FAKE_RC_reload: '57', FAKE_RC_delete: '64' });
    assert.equal(s.step, 'reload');
    assert.match(s.message, /geri alma BASARISIZ: nginx_delete\.sh rc=64/);
  })
);

test(
  'SPI18 host mutlu yol: OK, betik sirasi, 7 arguman ve job_no, application.json',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const s = hostKos(d);
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.equal(s.step, 'cleanup');
      assert.equal(s.r.status, 0);
      const n = nginxCagrilari(s.calls);
      const sira = [
        'pre_deployment',
        'unzip',
        'configuration',
        'syntax_check',
        'reload',
        'cleanup_backup'
      ];
      assert.deepEqual(
        n,
        sira.map((b) => `nginx_${b}.sh 7 prod ${NS} ${APP} ${VER} portal / ${JOB}`)
      );
      assert.equal(fs.readFileSync(path.join(hysDir(d), 'application.json'), 'utf8'), APPJSON);
      assert.equal(fs.readFileSync(path.join(hysDir(d), `${VER}.zip`), 'utf8'), 'PKfake');
      assert.ok(!fs.readdirSync(hysDir(d)).some((f) => f.endsWith('.part')), '.part kaldi');
      const dogrulama = curlCagrilari(s.calls).filter((c) => c.includes('--resolve'));
      assert.equal(dogrulama.length, 2);
      // /ready dogrulanmaz: sablonda dizine alias, her zaman 301 (job 3590287); kok (index.html) ve /config 200.
      for (const yol of ['/', '/config']) {
        assert.ok(
          dogrulama.some(
            (c) =>
              c.includes(`${APP}-${NS}.apps.invalid:443:192.0.2.10`) &&
              c.endsWith(`${APP}-${NS}.apps.invalid${yol}`)
          ),
          `${yol} dogrulanmadi`
        );
      }
      assert.ok(!dogrulama.some((c) => c.endsWith('/ready')), '/ready dogrulanmamali');
      assert.ok(!s.message.includes('apps.invalid'), 'mesajda server_name');
    })
);

test('SPI19 host: kok adres 200 degilse FAIL verify ve geri alma', { skip: SKIP }, () =>
  sahteIle([], (d) => {
    const s = hostKos(d, { FAKE_VERIFY_CODE: '404' });
    assert.equal(s.step, 'verify');
    assert.match(s.message, /^\/ HTTP 404 \(beklenen 200, 0 sn denendi\)/);
    assert.equal(nginxCagrilari(s.calls).at(-1), `nginx_delete.sh 2 ${NS} ${APP}`);
  })
);

test(
  'SPI59 host: reload yarisi - gecici kod beklenir, 200 gelince OK; kalici 404 sure dolunca geri alma',
  { skip: SKIP },
  () => {
    // Saha (AWX job 3614133): reload'dan hemen sonra eski worker'lar yeni server_name'i bilmez, '/' 404 doner.
    sahteIle([], (d) => {
      const s = hostKos(d, {
        SPI_VERIFY_WAIT: '6',
        SPI_VERIFY_INTERVAL: '1',
        FAKE_VERIFY_SEQ: '404 000 503 200'
      });
      assert.equal(s.status, 'OK', s.message);
      assert.ok(
        !nginxCagrilari(s.calls).some((c) => c.startsWith('nginx_delete.sh')),
        'geri alinmamali'
      );
    });
    sahteIle([], (d) => {
      const bas = Date.now();
      const s = hostKos(d, {
        SPI_VERIFY_WAIT: '3',
        SPI_VERIFY_INTERVAL: '1',
        FAKE_VERIFY_SEQ: '404'
      });
      assert.equal(s.step, 'verify');
      assert.match(s.message, /^\/ HTTP 404 \(beklenen 200, 3 sn denendi\)/);
      assert.equal(nginxCagrilari(s.calls).at(-1), `nginx_delete.sh 2 ${NS} ${APP}`);
      assert.ok(Date.now() - bas >= 2000, 'sure dolmadan vazgecildi');
    });
    sahteIle([], (d) => {
      // Gecici olmayan kod beklenmez: 500 hemen hata.
      const bas = Date.now();
      const s = hostKos(d, {
        SPI_VERIFY_WAIT: '30',
        SPI_VERIFY_INTERVAL: '1',
        FAKE_VERIFY_SEQ: '500 200'
      });
      assert.equal(s.step, 'verify');
      assert.match(s.message, /^\/ HTTP 500/);
      assert.ok(Date.now() - bas < 20000, '500 icin beklenmemeli');
    });
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_VERIFY_WAIT: 'x' });
      assert.equal(s.status, 'FAIL');
      assert.equal(s.step, 'check');
      assert.match(s.message, /gecersiz dogrulama bekleme suresi/);
    });
  }
);

test(
  'SPI20 host: gecersiz girdi (config adresleri dahil) FAIL check, hicbir adrese ve betiklere gidilmez',
  { skip: SKIP },
  () => {
    const durumlar = [
      { SPI_NS: 'Kotu NS' },
      { SPI_APP: 'a;rm -rf /' },
      { SPI_VERSION: '../x' },
      { SPI_JOB_NO: 'abc' },
      { SPI_MODE: 'sil' },
      { SPI_ZIP_URL: URL.replace('https://', 'http://') },
      { SPI_ZIP_URL: URL.replace(`${VER}.zip`, 'baska.zip') },
      { SPI_MAX_ZIP_MB: '0' },
      { SPI_CONFIG_URLS: '' },
      { SPI_CONFIG_URLS: 'http://cfg1.invalid/config' },
      { SPI_CONFIG_URLS: 'https://cfg1.invalid/ready' },
      { SPI_CONFIG_URLS: 'https://cfg1.invalid:8443/config' },
      { SPI_CONFIG_URLS: 'https://u@cfg1.invalid/config' },
      { SPI_CONFIG_URLS: `${CFG(1)} ${CFG(1)}` },
      { SPI_CONFIG_URLS: [1, 2, 3, 4].map(CFG).join(' ') },
      // Satir sonu: read -a yalniz ilk satiri okurdu, ikinci adres sessizce duserdi.
      { SPI_CONFIG_URLS: `${CFG(1)}\n${CFG(2)}` },
      { SPI_CONFIG_URLS: `${CFG(1)}\n` },
      { SPI_CONFIG_URLS: `${CFG(1)}  ${CFG(2)}` },
      { SPI_CONFIG_URLS: ` ${CFG(1)}` },
      { SPI_CONFIG_URLS: 'https://169.254.169.254/config' },
      { SPI_CONFIG_URLS: 'https://127.0.0.1/config' },
      { SPI_CONFIG_URLS: 'https://localhost/config' },
      {
        SPI_CONFIG_URLS: `https://${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.invalid/config`
      }
    ];
    for (const env of durumlar) {
      sahteIle([], (d) => {
        const s = hostKos(d, env);
        assert.equal(s.status, 'FAIL', JSON.stringify(env));
        assert.equal(s.step, 'check');
        assert.equal(s.r.status, 1);
        assert.deepEqual(s.calls, [], `cagri yapildi: ${JSON.stringify(env)}`);
      });
    }
  }
);

test('SPI21 host: eksik betik, HEAD 404 ve boyut siniri FAIL check', { skip: SKIP }, () => {
  sahteIle(['reload'], (d) => {
    const s = hostKos(d, { SPI_MODE: 'plan' });
    assert.match(s.message, /eksik deployment betigi.*nginx_reload\.sh/);
  });
  sahteIle([], (d) => {
    const s = hostKos(d, { SPI_MODE: 'plan', FAKE_HEAD_CODE: '404' });
    assert.equal(s.status, 'FAIL');
    assert.match(s.message, /HTTP 404/);
  });
  sahteIle([], (d) => {
    const s = hostKos(d, { SPI_MODE: 'plan', SPI_MAX_ZIP_MB: '1', FAKE_CL: '2097152' });
    assert.equal(s.status, 'FAIL');
    assert.match(s.message, /cok buyuk/);
  });
  sahteIle([], (d) => {
    const s = hostKos(d, { SPI_MODE: 'plan', SPI_INSECURE: '1' });
    assert.equal(s.status, 'PLAN_OK');
    assert.match(curlCagrilari(s.calls)[0], / -k /);
  });
});

// -- /config (application.json kaynagi) ----------------------------------------------------------

const ONE_MB = 1048576;

test(
  'SPI22 host: /config bos yanit FAIL config; plan ve apply hicbir sey yazmaz, paket indirilmez',
  { skip: SKIP },
  () => {
    for (const mod of ['plan', 'apply']) {
      sahteIle([], (d) => {
        const s = hostKos(d, { SPI_MODE: mod, FAKE_CFG_BODY: govde(d, 'bos.json', '') });
        assert.equal(s.status, 'FAIL', s.r.stdout);
        assert.equal(s.step, 'config');
        assert.equal(s.r.status, 1);
        assert.match(
          s.message,
          /^application\.json \/config'ten alinamadi \(1\. adres: bos yanit\)$/
        );
        assert.equal(fs.existsSync(hysDir(d)), false, `${mod}: /hysdeploy dizini acildi`);
        assert.equal(fs.existsSync(nsDir(d)), false);
        assert.deepEqual(nginxCagrilari(s.calls), []);
        assert.ok(
          !curlCagrilari(s.calls).some((c) => c.includes(' -o ') && c.endsWith(URL)),
          'config gecmeden paket indirildi'
        );
      });
    }
  }
);

test(
  'SPI42 host: /config HTML, dizi, gecersiz JSON, 404, erisilemez, 1 MB ustu -> FAIL config',
  { skip: SKIP },
  () => {
    const durumlar = [
      [{ body: '<!DOCTYPE html>\n<html><body>giris</body></html>' }, 'HTML dondu \\(JSON degil\\)'],
      [{ body: '  \n <html></html>' }, 'HTML dondu \\(JSON degil\\)'],
      [{ body: '[{"a":1}]' }, 'JSON nesnesi degil \\(dizi ya da tek deger\\)'],
      [{ body: '"metin"' }, 'JSON nesnesi degil \\(dizi ya da tek deger\\)'],
      [{ body: '{"a":' }, 'gecerli JSON degil'],
      [{ body: '{"a":1} fazla' }, 'gecerli JSON degil'],
      [{ code: '404' }, 'HTTP 404'],
      [{ code: '302' }, 'HTTP 302'],
      [{ rc: '6' }, 'erisilemedi \\(curl rc=6\\)'],
      [{ rc: '63' }, '1 MB ustu'],
      [{ body: JSON.stringify({ a: 'x'.repeat(ONE_MB) }) }, '1 MB ustu']
    ];
    for (const [cevap, beklenen] of durumlar) {
      for (const mod of ['plan', 'apply']) {
        sahteIle([], (d) => {
          const env = { SPI_MODE: mod };
          if (cevap.body !== undefined) {
            env.FAKE_CFG1_BODY = govde(d, 'c.json', cevap.body);
          }
          if (cevap.code) {
            env.FAKE_CFG1_CODE = cevap.code;
          }
          if (cevap.rc) {
            env.FAKE_CFG1_RC = cevap.rc;
          }
          const s = hostKos(d, env);
          const ad = `${mod} ${JSON.stringify(cevap).slice(0, 60)}`;
          assert.equal(s.status, 'FAIL', `${ad}: ${s.r.stdout}`);
          assert.equal(s.step, 'config', ad);
          assert.match(s.message, new RegExp(`\\(1\\. adres: ${beklenen}\\)$`), ad);
          assert.equal(fs.existsSync(hysDir(d)), false, `${ad}: yazildi`);
          assert.deepEqual(nginxCagrilari(s.calls), [], ad);
        });
      }
    }
  }
);

test(
  'SPI43 host: ilk adres duserse sonraki denenir; mesaj sira numarasini yazar, adresi yazmaz',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const s = hostKos(d, {
        SPI_MODE: 'plan',
        SPI_CONFIG_URLS: `${CFG(1)} ${CFG(2)}`,
        FAKE_CFG1_CODE: '404'
      });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.match(s.message, /application\.json 2\. config adresinden alindi/);
      const cfg = curlCagrilari(s.calls).filter(
        (c) => c.endsWith('/config') && !c.includes('--resolve')
      );
      assert.deepEqual(
        cfg.map((c) => c.split(' ').at(-1)),
        [CFG(1), CFG(2)]
      );
    });
    // Ilk gecerli alinir; sonraki adrese gidilmez.
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan', SPI_CONFIG_URLS: `${CFG(1)} ${CFG(2)} ${CFG(3)}` });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      const cfg = curlCagrilari(s.calls).filter((c) => c.endsWith('/config'));
      assert.equal(cfg.length, 1, 'gecerli ilk adresten sonra digerlerine gidildi');
    });
    // Ucu de duser: her birinin nedeni sirayla.
    sahteIle([], (d) => {
      const s = hostKos(d, {
        SPI_MODE: 'apply',
        SPI_CONFIG_URLS: `${CFG(1)} ${CFG(2)} ${CFG(3)}`,
        FAKE_CFG1_CODE: '404',
        FAKE_CFG2_BODY: govde(d, 'html', '<html></html>'),
        FAKE_CFG3_BODY: govde(d, 'dizi', '[]')
      });
      assert.equal(s.step, 'config');
      assert.equal(
        s.message,
        "application.json /config'ten alinamadi (1. adres: HTTP 404; 2. adres: HTML dondu (JSON degil); 3. adres: JSON nesnesi degil (dizi ya da tek deger))"
      );
      assert.equal(fs.existsSync(hysDir(d)), false);
    });
  }
);

test(
  'SPI44 host apply: yazilan application.json /config icerigiyle bayt bayt ayni (ikinci adresten)',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const icerik = Buffer.from(
        '\uFEFF{\r\n  "baslik": "Gelir özeti",\r\n  "liste": [1, 2],\r\n  "ic": {"x": null}\r\n}',
        'utf8'
      );
      const ikinci = path.join(d.govde, 'ikinci.json');
      fs.writeFileSync(ikinci, icerik);
      const s = hostKos(d, {
        SPI_CONFIG_URLS: `${CFG(1)} ${CFG(2)}`,
        FAKE_CFG1_BODY: govde(d, 'html', '<html>oturum</html>'),
        FAKE_CFG2_BODY: posixYol(ikinci)
      });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, /application\.json 2\. config adresinden/);
      const yazilan = fs.readFileSync(path.join(hysDir(d), 'application.json'));
      assert.ok(yazilan.equals(icerik), 'application.json /config icerigiyle ayni degil');
      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(path.join(hysDir(d), 'application.json')).mode & 0o777, 0o644);
      }
      assert.ok(
        !fs.readdirSync(hysDir(d)).some((f) => f.startsWith('.application.json')),
        'gecici application.json kaldi'
      );
    })
);

test('SPI45 host: SPI_INSECURE=1 /config isteginde de -k; varsayilanda yok', { skip: SKIP }, () => {
  for (const [insecure, beklenen] of [
    ['0', false],
    ['1', true]
  ]) {
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan', SPI_INSECURE: insecure });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      const cfg = curlCagrilari(s.calls).find((c) => c.endsWith(CFG(1)));
      assert.equal(/ -k /.test(cfg), beklenen, cfg);
    });
  }
});

test(
  "SPI46 host: SPI_PYTHON yoksa ya da gecersizse PATH'teki python bulunur",
  { skip: SKIP },
  () => {
    const pathte = spawnSync(BASH, ['-c', 'command -v python3 || command -v python'], {
      encoding: 'utf8'
    });
    if (pathte.status !== 0) {
      return;
    }
    for (const py of ['', '/yok/python3']) {
      sahteIle([], (d) => {
        const s = hostKos(d, { SPI_MODE: 'plan', SPI_PYTHON: py });
        assert.equal(s.status, 'PLAN_OK', `${py}: ${s.r.stdout}`);
      });
    }
  }
);

test('SPI28 betik ASCII ve set -u; files/ altinda yalniz host betigi (OCP / birlestirme betigi yok)', () => {
  const s = fs.readFileSync(HOST_SH, 'utf8');
  assert.match(s, /^#!\/bin\/bash\n/);
  assert.match(s, /\nset -u\n/);
  assert.ok(!/[^\t\n\x20-\x7e]/.test(s), 'ASCII disi karakter: spa_package_host.sh');
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'files')), ['spa_package_host.sh']);
  assert.ok(!/base64/.test(s), 'betik hala base64 / stdin bekliyor');
  assert.match(s, /^CFG_MAX=1048576$/m);
  assert.match(s, /fetch_one_config\(\) \{[\s\S]*--proto '=https' --proto-redir '=https'/);
});

test(
  "SPI47 host: Content-Length'siz akan /config govdesi 1 MB + bir parcada kesilir (indirme sinirli)",
  { skip: SKIP },
  () => {
    for (const mod of ['plan', 'apply']) {
      sahteIle([], (d) => {
        const s = hostKos(d, { SPI_MODE: mod, FAKE_CFG1_STREAM: '1' });
        assert.equal(s.status, 'FAIL', s.r.stdout);
        assert.equal(s.step, 'config');
        assert.match(s.message, /\(1\. adres: 1 MB ustu\)$/);
        // 64 KB parcalar: 1 MB'a 16 parca; boru tamponu birkac parca daha alir. Sinirsiz indirme
        // 1000 parcanin (64 MB) hepsini yazar.
        const yazilan = Number(fs.readFileSync(`${d.calls}.stream`, 'utf8').trim());
        assert.ok(yazilan >= 16, `akan govde kesilmedi: ${yazilan} parca`);
        assert.ok(yazilan < 100, `akan govde kesilmedi: ${yazilan} parca`);
        assert.equal(fs.existsSync(hysDir(d)), false);
      });
    }
  }
);

// -- Girdi kapisi gercek Python re + Jinja ile ---------------------------------------------------
// Ansible 'match' testi Python re.match'tir ve '$' sondaki '\n'i kabul eder; JS RegExp bunu gormez.
// Ansible bu makinede yok: kapinin 'Item format' kosullari duz jinja2 ile, Ansible'in match / regex
// testleri ve difference filtresinin esdegeriyle degerlendirilir (Templar degil; kosullar yalniz
// bunlari kullanir - SPI48 kullanilan test / filtre listesini de kilitler).
const KAPI_HARNESS = [
  'import json, re, sys, yaml, jinja2',
  'pb = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))',
  'play = pb[0]',
  'task = next(t for t in play["tasks"] + [b for x in play["tasks"] for b in x.get("block", [])] if t.get("name") == "Item format")',
  'that = task["ansible.builtin.assert"]["that"]',
  'env = jinja2.Environment()',
  'env.tests["match"] = lambda v, p: re.match(p, v) is not None',
  'env.filters["difference"] = lambda a, b: [x for x in dict.fromkeys(a) if x not in b]',
  // Ansible'in unique'i liste dondurur (jinja2'ninki uretec: '| length' patlar).
  'env.filters["unique"] = lambda a: list(dict.fromkeys(a))',
  'out = {}',
  'for ad, item in json.loads(sys.stdin.read()).items():',
  '    sonuc = []',
  '    for kosul in that:',
  '        try:',
  '            t = env.from_string("{% if " + kosul + " %}1{% else %}0{% endif %}")',
  '            sonuc.append(t.render(item=item, spi_allowed_hosts=["NGINXP01", "nginxp02"], **play["vars"]))',
  '        except Exception as e:',
  '            sonuc.append("hata: " + type(e).__name__)',
  '    out[ad] = sonuc',
  'print(json.dumps({"that": that, "out": out}))',
  ''
].join('\n');

test('SPI48 girdi kapisi Python re + Jinja: sondaki satir sonu, IP / localhost adresi, izinsiz sunucu gecmez', () => {
  const py = pythonBul();
  assert.ok(
    py,
    'SPI48 KOR: python3 + jinja2 + PyYAML bulunamadi (PORTAL_TEST_PYTHON ile gosterin)'
  );
  const iyi = {
    id: `${NS}/${APP}`,
    namespace: NS,
    application: APP,
    version: VER,
    cluster: 'arkprod1',
    hosts: ['NGINXP01', 'NGINXP02'],
    config_urls: [CFG(1), CFG(2)]
  };
  const durumlar = {
    iyi,
    urlSatirSonu: { ...iyi, config_urls: [`${CFG(1)}\n`] },
    urlIcindeSatir: { ...iyi, config_urls: [`${CFG(1)}\n${CFG(2)}`] },
    nsSatirSonu: { ...iyi, namespace: `${NS}\n`, id: `${NS}\n/${APP}` },
    appSatirSonu: { ...iyi, application: `${APP}\n`, id: `${NS}/${APP}\n` },
    surumSatirSonu: { ...iyi, version: `${VER}\n` },
    ip: { ...iyi, config_urls: ['https://169.254.169.254/config'] },
    localhost: { ...iyi, config_urls: ['https://localhost/config'] },
    uzun: {
      ...iyi,
      config_urls: [
        `https://${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.invalid/config`
      ]
    },
    tekrar: { ...iyi, config_urls: [CFG(1), CFG(1)] },
    dort: { ...iyi, config_urls: [1, 2, 3, 4].map(CFG) },
    sayi: { ...iyi, config_urls: [5] },
    izinsiz: { ...iyi, hosts: ['NGINXP09'] }
  };
  const r = spawnSync(py.komut, [...py.on, '-c', KAPI_HARNESS, PLAYBOOK], {
    input: JSON.stringify(durumlar),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' }
  });
  assert.equal(r.status, 0, r.stderr);
  const { that, out } = JSON.parse(r.stdout);
  // Kosullar yalniz harness'in esdegerini sagladigi Ansible test / filtrelerini kullanir.
  const ansibleOzel = new Set(
    that.flatMap((k) => [...k.matchAll(/(?:is|\|)\s*(?:not\s+)?([a-z_]+)/g)].map((m) => m[1]))
  );
  const bilinen = new Set([
    'mapping',
    'defined',
    'string',
    'match',
    'sequence',
    'length',
    'select',
    'list',
    'unique',
    'difference',
    'map',
    'trim',
    'max'
  ]);
  assert.deepEqual(
    [...ansibleOzel].filter((x) => !bilinen.has(x)),
    [],
    'harness kapsamadigi test / filtre'
  );
  assert.deepEqual(
    out.iyi,
    that.map(() => '1'),
    `gecerli kalem reddedildi: ${JSON.stringify(out.iyi)}`
  );
  for (const [ad, sonuc] of Object.entries(out)) {
    if (ad === 'iyi') {
      continue;
    }
    assert.ok(
      sonuc.some((x) => x !== '1'),
      `kapidan gecti: ${ad}`
    );
  }
  // Kanit: Python re '$' sondaki satir sonunu kabul eder; bu durumu yalniz trim kosulu yakalar.
  const desenKosulu = that.findIndex((k) => k.includes("select('match', spi_config_url_re)"));
  const trimKosulu = that.findIndex((k) => k.includes("map('trim')"));
  assert.equal(out.urlSatirSonu[desenKosulu], '1', "Python re '$' davranisi degisti mi?");
  assert.equal(out.urlSatirSonu[trimKosulu], '0');
  const nsDesen = that.findIndex((k) => k.includes('item.namespace is match(spi_ns_re)'));
  assert.equal(out.nsSatirSonu[nsDesen], '1');
});

// -- Kesinti (2026-11-24, PR-R; playbook-denetci kaniti) ---------------------------------------------
// Dis `timeout` TERM'u bash'e yollar; bash on plandaki adim bitmeden trap'i calistirmiyor, KILL gelince geri alma
// hic kosmuyor, sunucuda yarim kurulum kaliyordu. Okuyan taraf giderse (SIGPIPE) betik log satirinda oluyordu.

/** Betigi arka planda baslatir; `adim` beklemeye girince `sonra(cocuk)` cagrilir. Cikti ve cagrilar doner. */
function hostKosAsync(d, env, adim, sonra) {
  return new Promise((coz, red) => {
    const c = spawn(BASH, [posixYol(HOST_SH)], {
      env: {
        ...process.env,
        SPI_MODE: 'apply',
        SPI_NS: NS,
        SPI_APP: APP,
        SPI_VERSION: VER,
        SPI_JOB_NO: JOB,
        SPI_ZIP_URL: URL,
        SPI_CONFIG_URLS: CFG(1),
        SPI_PYTHON: PY || '',
        FAKE_CFG_BODY: posixYol(path.join(d.govde, 'gecerli.json')),
        TMPDIR: posixYol(d.tmp),
        SPI_SCRIPTS_DIR: posixYol(d.scripts),
        SPI_HYS_ROOT: posixYol(d.hys),
        SPI_APP_ROOT: posixYol(d.apps),
        SPI_CONF_DIR: posixYol(d.conf),
        SPI_CURL: posixYol(d.curl),
        SPI_UNZIP: posixYol(d.unzip),
        CALLS: posixYol(d.calls),
        ...env
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    c.stdout.on('data', (b) => (stdout += b));
    c.stderr.on('data', () => {});
    const bekle = `${d.calls}.sleeping`;
    const t0 = Date.now();
    const yokla = setInterval(() => {
      if (fs.existsSync(bekle) && fs.readFileSync(bekle, 'utf8').includes(adim)) {
        clearInterval(yokla);
        sonra(c);
      } else if (Date.now() - t0 > 20000) {
        clearInterval(yokla);
        c.kill('SIGKILL');
        red(new Error(`${adim} adimi baslamadi:\n${stdout}`));
      }
    }, 50);
    c.on('close', (kod) => {
      clearInterval(yokla);
      const calls = fs.readFileSync(d.calls, 'utf8').trim().split('\n').filter(Boolean);
      coz({ kod, stdout, calls, sure: Date.now() - t0 });
    });
  });
}

test(
  'SPI49 host: adim sirasinda TERM -> adim durur, hedef bu kosununsa geri alinir, tek RESULT',
  { skip: SKIP },
  async () => {
    const d = sahteSunucu();
    try {
      const r = await hostKosAsync(d, { FAKE_SLEEP_configuration: '60' }, 'configuration', (c) =>
        c.kill('SIGTERM')
      );
      assert.equal(r.kod, 1, r.stdout);
      assert.ok(r.sure < 20000, `TERM adim bitmeden islenmedi (${r.sure} ms)`);
      const sonuc = r.stdout
        .trim()
        .split('\n')
        .filter((l) => l.startsWith('RESULT\t'));
      assert.equal(sonuc.length, 1, r.stdout);
      assert.match(
        sonuc[0],
        /^RESULT\tFAIL\tconfiguration\tkesildi \(TERM\/INT: sure siniri ya da is iptali\); geri alma: nginx_delete\.sh rc=0/
      );
      assert.ok(
        r.calls.some((c) => c.startsWith('nginx_delete.sh 2')),
        'geri alma cagrilmadi'
      );
      assert.ok(!fs.existsSync(path.join(d.apps, NS, APP)), 'yarim kurulum kaldi');
      assert.ok(!fs.existsSync(hysDir(d)), 'indirilen paket kaldi');
    } finally {
      fs.rmSync(d.kok, { recursive: true, force: true });
    }
  }
);

test(
  'SPI50 host: ciktiyi okuyan taraf giderse (SIGPIPE) kurulum yarim kalmaz, tamamlanir',
  { skip: SKIP },
  async () => {
    const d = sahteSunucu();
    try {
      const r = await hostKosAsync(d, { FAKE_SLEEP_unzip: '1' }, 'unzip', (c) =>
        c.stdout.destroy()
      );
      const adimlar = r.calls.filter((c) => c.startsWith('nginx_')).map((c) => c.split(' ')[0]);
      assert.deepEqual(
        adimlar,
        [
          'nginx_pre_deployment.sh',
          'nginx_unzip.sh',
          'nginx_configuration.sh',
          'nginx_syntax_check.sh',
          'nginx_reload.sh',
          'nginx_cleanup_backup.sh'
        ],
        'okuyan gidince betik log satirinda oldu (yarim kurulum)'
      );
      assert.equal(r.kod, 0);
      assert.ok(fs.existsSync(path.join(hysDir(d), `${VER}.zip`)));
    } finally {
      fs.rmSync(d.kok, { recursive: true, force: true });
    }
  }
);

test(
  'SPI51 host: Content-Length bilinmeyen indirme siniri asinca durur; FAIL download, dosya kalmaz',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const s = hostKos(d, { FAKE_DL_STREAM: '40', SPI_MAX_ZIP_MB: '1' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'download');
      assert.match(s.message, /paket boyut siniri asildi \(1 MB\)/);
      assert.ok(!fs.existsSync(hysDir(d)), 'yarim paket kaldi');
      const parca = Number(fs.readFileSync(`${d.calls}.dlstream`, 'utf8').trim());
      assert.ok(parca < 40, `indirme siniri asinca durmadi (${parca} / 40 parca)`);
      assert.deepEqual(nginxCagrilari(s.calls), []);
    })
);

// -- Paket vekili (2026-11-28, saha AWX job 3613959) ------------------------------------------------
// Glomo disi Pendik sunuculari Artifactory'ye dogrudan cikamiyor (36 satirin hepsi 'paket adresine erisilemedi
// (curl rc=28)'), kurum vekilinden 200; uygulama route /config adresine dogrudan 200. Sablon Variables'ta
// istege bagli spi_https_proxy: yalniz paket HEAD ve indirme vekilden; /config ve dogrulama her zaman dogrudan;
// ortamdaki *_proxy degiskenleri hicbir istegi etkilemez (bos vekil = bugunku davranis, dogrudan).
const PROXY = 'http://proxy.example.invalid:3128';
const PROXY_IYI = [
  PROXY,
  'http://proxy.example.invalid:80/',
  'http://10-0-0-1.proxy.invalid:65535',
  'http://proxy.example.invalid:1'
];
const PROXY_KOTU = [
  `http://kul:${sahteSir('tok')}@proxy.example.invalid:3128`,
  'http://kul@proxy.example.invalid:3128',
  'https://proxy.example.invalid:3128',
  'http://proxy example.invalid:3128',
  'http://proxy.example.invalid:99999',
  'http://proxy.example.invalid:65536',
  'http://proxy.example.invalid:0',
  'http://proxy.example.invalid:3128/yol',
  'http://proxy.example.invalid:3128?x=1',
  'socks5://proxy.example.invalid:1080',
  'proxy.example.invalid:3128',
  // Port zorunlu: portsuz vekilde curl surume gore 80 ya da 1080'e gider (2026-11-28 inceleme).
  'http://proxy.example.invalid',
  'http://proxy.example.invalid/',
  'http://proxy.example.invalid:',
  `http://${'a'.repeat(254)}:80`
];

test('SPI52 vekil: desen iyi / kotu degerler; kapi ve betikte ayni; SPI_HTTPS_PROXY ortamdan gider', () => {
  const desen = /spi_proxy_re: '([^']+)'/.exec(PB)?.[1];
  assert.ok(desen, 'spi_proxy_re yok');
  const re = new RegExp(desen);
  for (const iyi of PROXY_IYI) {
    assert.ok(re.test(iyi), `reddedildi: ${iyi}`);
  }
  for (const kotu of PROXY_KOTU) {
    assert.ok(!re.test(kotu), `kabul edildi: ${kotu}`);
  }
  const betik = fs.readFileSync(HOST_SH, 'utf8');
  assert.equal(/^PROXY_RE='([^']+)'$/m.exec(betik)?.[1], desen, 'betik PROXY_RE kapidan farkli');
  const kapi = gorev('Optional package proxy');
  assert.match(kapi, /is match\(spi_proxy_re\)/);
  assert.match(kapi, /== \(spi_https_proxy \| default\('', true\) \| trim\)/);
  assert.match(
    plays()[0],
    /"Optional package proxy"[\s\S]*add_host/,
    'vekil kapisi add_host sonrasinda'
  );
  const kos = gorev('Run the host script per item');
  assert.match(
    kos,
    /SPI_HTTPS_PROXY: "\{\{ hostvars\['localhost'\]\.spi_https_proxy \| default\('', true\) \| string \}\}"/
  );
  assert.ok(!/proxy/i.test(kos.split('environment:')[0]), 'vekil komut satirinda');
});

// Ansible'in 'match' testi Python re.match; '$' sondaki satir sonunu kabul eder. Kosullar duz jinja2 ile
// (SPI48 kalibi); kullanilan test / filtre listesi kilitli.
const VEKIL_HARNESS = [
  'import json, re, sys, yaml, jinja2',
  'pb = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))',
  'play = pb[0]',
  'task = next(t for t in play["tasks"] + [b for x in play["tasks"] for b in x.get("block", [])] if t.get("name") == "Optional package proxy")',
  'that = task["ansible.builtin.assert"]["that"]',
  'env = jinja2.Environment()',
  'env.tests["match"] = lambda v, p: re.match(p, v) is not None',
  'out = {}',
  'for ad, deger in json.loads(sys.stdin.read()).items():',
  '    sonuc = []',
  '    ctx = dict(play["vars"])',
  '    if deger != "__YOK__":',
  '        ctx["spi_https_proxy"] = deger',
  '    for kosul in that:',
  '        try:',
  '            t = env.from_string("{% if " + kosul + " %}1{% else %}0{% endif %}")',
  '            sonuc.append(t.render(**ctx))',
  '        except Exception as e:',
  '            sonuc.append("hata: " + type(e).__name__)',
  '    out[ad] = sonuc',
  'print(json.dumps({"that": that, "out": out}))',
  ''
].join('\n');

test('SPI53 vekil girdi kapisi Python re + Jinja: bos / yok gecer; kimlik bilgili, https, bosluk, port 99999, satir sonu gecmez', () => {
  const py = pythonBul();
  assert.ok(
    py,
    'SPI53 KOR: python3 + jinja2 + PyYAML bulunamadi (PORTAL_TEST_PYTHON ile gosterin)'
  );
  const gecer = { yok: '__YOK__', bos: '', nul: null };
  PROXY_IYI.forEach((v, i) => (gecer[`iyi${i}`] = v));
  // Metin olmayan "bos" degerler (0, false, [], {}) sessizce "vekil yok" sayilmaz (2026-11-28 inceleme).
  const gecmez = {
    satirSonu: `${PROXY}\n`,
    basBosluk: ` ${PROXY}`,
    sayi: 8080,
    liste: [PROXY],
    sifir: 0,
    yanlis: false,
    bosListe: [],
    bosSozluk: {}
  };
  PROXY_KOTU.forEach((v, i) => (gecmez[`kotu${i}`] = v));
  const r = spawnSync(py.komut, [...py.on, '-c', VEKIL_HARNESS, PLAYBOOK], {
    input: JSON.stringify({ ...gecer, ...gecmez }),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' }
  });
  assert.equal(r.status, 0, r.stderr);
  const { that, out } = JSON.parse(r.stdout);
  const kullanilan = new Set(
    that.flatMap((k) => [...k.matchAll(/(?:is|\|)\s*(?:not\s+)?([a-z_]+)/g)].map((m) => m[1]))
  );
  assert.deepEqual(
    [...kullanilan].filter(
      (x) => !['default', 'string', 'trim', 'length', 'match', 'defined', 'none'].includes(x)
    ),
    [],
    'harness kapsamadigi test / filtre'
  );
  for (const ad of Object.keys(gecer)) {
    assert.deepEqual(
      out[ad],
      that.map(() => '1'),
      `gecerli vekil reddedildi: ${ad} ${JSON.stringify(out[ad])}`
    );
  }
  for (const ad of Object.keys(gecmez)) {
    assert.ok(
      out[ad].some((x) => x !== '1'),
      `kapidan gecti: ${ad}`
    );
  }
  // Kanit: '$' sondaki satir sonunu kabul eder; bu durumu yalniz trim kosulu yakalar.
  const desenKosulu = that.findIndex((k) => k.includes('match(spi_proxy_re)'));
  const trimKosulu = that.findIndex((k) => k.includes('| trim)'));
  assert.equal(out.satirSonu[desenKosulu], '1', "Python re '$' davranisi degisti mi?");
  assert.equal(out.satirSonu[trimKosulu], '0');
});

const headCagrisi = (calls) => curlCagrilari(calls).filter((c) => c.includes(' -sSI '));
const indirmeCagrisi = (calls) => curlCagrilari(calls).filter((c) => c.includes(' -fsS '));
const cfgCagrisi = (calls) => curlCagrilari(calls).filter((c) => c.includes(' -D '));
const dogrulamaCagrisi = (calls) => curlCagrilari(calls).filter((c) => c.includes(' --resolve '));
// Ortamdaki vekil degiskenleri: betik bunlardan etkilenmemeli (sahte curl gercek curl gibi davranir).
const ORTAM_VEKILI = {
  https_proxy: 'http://ortam.example.invalid:8080',
  HTTPS_PROXY: 'http://ortam.example.invalid:8080',
  http_proxy: 'http://ortam.example.invalid:8080',
  ALL_PROXY: 'http://ortam.example.invalid:8080',
  no_proxy: '*',
  NO_PROXY: '*'
};

test(
  'SPI54 host vekil dolu: paket HEAD ve indirme vekilden (-x, bos --noproxy); /config ve dogrulama dogrudan',
  { skip: SKIP },
  () => {
    for (const ortam of [{}, ORTAM_VEKILI]) {
      sahteIle([], (d) => {
        const s = hostKos(d, {
          ...ortam,
          SPI_HTTPS_PROXY: PROXY,
          FAKE_PROXY_ONLY: '1',
          FAKE_PROXY_EXPECT: PROXY
        });
        assert.equal(s.status, 'OK', `${s.r.stdout}\n${s.calls.join('\n')}`);
        const paket = [...headCagrisi(s.calls), ...indirmeCagrisi(s.calls)];
        assert.equal(paket.length, 2, s.calls.join('\n'));
        for (const c of paket) {
          assert.ok(c.includes(` -x ${PROXY} --noproxy  `), `vekilsiz: ${c}`);
        }
        const dogrudan = [...cfgCagrisi(s.calls), ...dogrulamaCagrisi(s.calls)];
        assert.equal(dogrudan.length, 3, s.calls.join('\n'));
        for (const c of dogrudan) {
          assert.ok(!/ -x /.test(c), `vekilden gitti: ${c}`);
          assert.ok(c.includes(' --noproxy * '), `ortam vekiline acik: ${c}`);
        }
        assert.ok(!s.r.stdout.includes('proxy.example.invalid'), 'vekil adresi ciktiya yazildi');
      });
    }
    // Saha durumu: vekil verilmezse paket adresine erisilemez (rc=28), /config'e gidilmez.
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan', FAKE_PROXY_ONLY: '1', FAKE_PROXY_EXPECT: PROXY });
      assert.equal(s.status, 'FAIL');
      assert.equal(s.message, 'paket adresine erisilemedi (curl rc=28)');
      assert.deepEqual(cfgCagrisi(s.calls), []);
    });
  }
);

test(
  'SPI55 host vekil bos: hicbir curl cagrisinda -x yok, hepsi --noproxy *; ortam vekili etkilemez',
  { skip: SKIP },
  () => {
    for (const vekil of [undefined, '']) {
      sahteIle([], (d) => {
        /** @type {Record<string, string>} */
        const env = { ...ORTAM_VEKILI };
        if (vekil !== undefined) {
          env.SPI_HTTPS_PROXY = vekil;
        }
        const s = hostKos(d, env);
        assert.equal(s.status, 'OK', `${s.r.stdout}\n${s.calls.join('\n')}`);
        const hepsi = curlCagrilari(s.calls);
        assert.equal(hepsi.length, 5, hepsi.join('\n'));
        for (const c of hepsi) {
          assert.ok(!/ -x /.test(c), `vekil kullanildi: ${c}`);
          assert.ok(c.includes(' --noproxy * '), `ortam vekiline acik: ${c}`);
        }
      });
    }
  }
);

test(
  'SPI56 host: gecersiz vekil FAIL check, hicbir adrese ve betiklere gidilmez',
  { skip: SKIP },
  () => {
    for (const kotu of [...PROXY_KOTU, `${PROXY}\n`, ` ${PROXY}`]) {
      sahteIle([], (d) => {
        const s = hostKos(d, { SPI_MODE: 'plan', SPI_HTTPS_PROXY: kotu });
        assert.equal(s.status, 'FAIL', kotu);
        assert.equal(s.step, 'check');
        assert.match(s.message, /^gecersiz paket vekili /);
        assert.ok(!s.message.includes('example.invalid'), 'vekil adresi mesajda');
        assert.deepEqual(curlCagrilari(s.calls), [], kotu);
      });
    }
  }
);

// GERCEK curl ile bayraklarin anlami: ortam no_proxy -x'i atlatir (--noproxy '' engeller), ortam vekili
// --noproxy '*' ile kapanir. Kapali yerel porta HEAD: dogrudan -> rc=7 (baglanti reddi), cozulemeyen vekil -> rc=5.
const GERCEK_CURL = spawnSync(BASH, ['-c', 'command -v curl'], { encoding: 'utf8' }).stdout.trim();
test(
  'SPI57 host gercek curl: vekil bosken ortam vekili kullanilmaz; doluyken ortam no_proxy vekili atlatmaz',
  { skip: SKIP || (!GERCEK_CURL && 'curl yok') },
  () => {
    const url = `https://127.0.0.1:9/artifactory/ark/${NS}/${APP}/${VER}.zip`;
    for (const [env, rc] of [
      [{ ...ORTAM_VEKILI, no_proxy: '', NO_PROXY: '' }, '7'],
      [{ ...ORTAM_VEKILI, SPI_HTTPS_PROXY: PROXY }, '5, vekil ile']
    ]) {
      sahteIle([], (d) => {
        const s = hostKos(d, { SPI_MODE: 'plan', SPI_ZIP_URL: url, SPI_CURL: GERCEK_CURL, ...env });
        assert.equal(s.status, 'FAIL', s.r.stdout);
        assert.equal(s.message, `paket adresine erisilemedi (curl rc=${rc})`, JSON.stringify(env));
      });
    }
  }
);

// Vekilden HEAD: curl cikisinda once CONNECT blogu (200 Connection established, Content-Type yok), sonra
// hedefin yaniti. Betik son blogu saymali; ilk blogu sayan kod vekil arkasindaki 404'u 200 sanirdi.
// Vekille dusen paket istekleri mesajda ', vekil ile' der (adres yazilmaz).
test(
  'SPI58 host vekil: CONNECT blogu sayilmaz (404 / HTML yakalanir); vekille hata mesaji vekil ile der',
  { skip: SKIP },
  () => {
    const vekil = { SPI_HTTPS_PROXY: PROXY, FAKE_PROXY_ONLY: '1', FAKE_PROXY_EXPECT: PROXY };
    for (const [env, mesaj] of [
      [{ FAKE_HEAD_CODE: '404' }, 'paket bulunamadi ya da erisilemiyor (HTTP 404)'],
      [{ FAKE_CT: 'text/html' }, 'paket ZIP degil (Content-Type: text/html)'],
      [{ FAKE_HEAD_RC: '56' }, 'paket adresine erisilemedi (curl rc=56, vekil ile)']
    ]) {
      sahteIle([], (d) => {
        const s = hostKos(d, { SPI_MODE: 'plan', ...vekil, ...env });
        assert.equal(s.status, 'FAIL', JSON.stringify(env));
        assert.equal(s.step, 'check');
        assert.equal(s.message, mesaj);
        assert.deepEqual(cfgCagrisi(s.calls), []);
      });
    }
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan', ...vekil });
      assert.equal(s.status, 'PLAN_OK', `${s.r.stdout}\n${s.calls.join('\n')}`);
      assert.match(s.message, /paket erisilebilir \(1 MB\)/);
    });
    sahteIle([], (d) => {
      const s = hostKos(d, { ...vekil, FAKE_DL_RC: '56' });
      assert.equal(s.status, 'FAIL');
      assert.equal(s.message, 'paket indirilemedi (curl rc=56, vekil ile)');
    });
  }
);

// -- Uygulama .env'i (2026-11-29) ---------------------------------------------------------------------
// Saha: paket kurulumuyla / elle kurulan SPA'larda /hysdeploy/<ns>/<app>/.env yok ya da ACCESS_CONTROL_* yok;
// nginx_configuration.sh CORS map'lerini .env'den uretir, .env yoksa CORS'u kapali uretir -> CORS hatasi.
// Kalemde istege bagli 'env' (yalniz yonetilen anahtarlar) ve spi_op=env (KURULU uygulamanin .env'i). Elle
// yapilan akista bulunan deger hatalari (https://, :443, '||', kacissiz nokta, tipografik / tek tirnak, satir
// sonu) kapida ve betikte yakalanir; iki tarafin desenleri ayni.

const ENV_ANAHTARLAR = [
  'ACCESS_CONTROL_ALLOW_ORIGIN',
  'ACCESS_CONTROL_ALLOW_METHODS',
  'ACCESS_CONTROL_ALLOW_HEADERS',
  'ACCESS_CONTROL_ALLOW_NULL_ORIGIN',
  'NO_CACHE_JS_FILES'
];
const [O, M, H, N, NC] = ENV_ANAHTARLAR;
const ORIGIN = String.raw`portal\.example\.invalid|ops\.example\.invalid:8443`;
const ORIGIN_ESKI = String.raw`eski\.example\.invalid`;
const SOMUT = 'https://portal.example.invalid';
const DESEN_ESLERI = [
  ['spi_env_origin_re', 'ENV_ORIGIN_RE'],
  ['spi_env_origin_deny_re', 'ENV_ORIGIN_DENY_RE'],
  ['spi_env_methods_re', 'ENV_METHODS_RE'],
  ['spi_env_headers_re', 'ENV_HEADERS_RE'],
  ['spi_env_null_re', 'ENV_NULL_RE'],
  ['spi_env_nocache_re', 'ENV_NOCACHE_RE']
];

// [ad, anahtar, deger, betik mesaji] - hem girdi kapisi (SPI62) hem betik (SPI63) reddeder.
const ENV_KOTU = [
  ['semaHttps', O, String.raw`https://portal\.example\.invalid`, /sema yazilmaz/],
  [
    'semaIkinci',
    O,
    String.raw`portal\.example\.invalid|http://ops\.example\.invalid`,
    /sema yazilmaz/
  ],
  ['port443', O, String.raw`portal\.example\.invalid:443`, /varsayilan port/],
  [
    'port80Arada',
    O,
    String.raw`portal\.example\.invalid:80|ops\.example\.invalid`,
    /varsayilan port/
  ],
  ['bosSecenek', O, String.raw`portal\.example\.invalid||ops\.example\.invalid`, /bos secenek/],
  ['basBoru', O, String.raw`|portal\.example\.invalid`, /bos secenek/],
  ['sonBoru', O, String.raw`portal\.example\.invalid|`, /bos secenek/],
  ['bosGrup', O, String.raw`(a|)\.example\.invalid`, /bos grup/],
  ['kacissizNokta', O, 'portal.example.invalid', /kacissiz nokta/],
  ['yarimKacis', O, String.raw`portal\.example.invalid`, /kacissiz nokta/],
  ['tipografikTek', O, '‘portal\\.example\\.invalid’', /ASCII disi/],
  ['tipografikCift', O, '“portal\\.example\\.invalid”', /ASCII disi/],
  ['tekTirnak', O, "'portal\\.example\\.invalid'", /tirnak, \$ ya da ters tirnak/],
  ['dolar', O, String.raw`portal\.example\.invalid$`, /tirnak, \$ ya da ters tirnak/],
  ['tersTirnak', O, 'portal\\.ex`id`', /tirnak, \$ ya da ters tirnak/],
  ['satirArasi', O, `${ORIGIN_ESKI}\n${ORIGIN}`, /satir sonu/],
  ['satirSonu', O, `${ORIGIN}\n`, /satir sonu/],
  [
    'bosluk',
    O,
    String.raw`portal\.example\.invalid ops\.example\.invalid`,
    /izinli olmayan karakter/
  ],
  ['yol', O, String.raw`portal\.example\.invalid/app`, /izinli olmayan karakter/],
  ['ciftTers', O, String.raw`portal\\.example\.invalid`, /izinli olmayan karakter/],
  // Uretilen ~*^https?://( ... )$ grubundan tasma: [+-z] araligi (. : / harf rakam) ve dengesiz parantez her
  // origin'le eslesir (ACAO yankisi + credentials 'true'); niceleyiciyle baslayan secenek ve (? / (* nginx -t dusurur.
  ['araliktanTasma', O, '[+-z]*', /izinli olmayan karakter ya da yapi/],
  ['aralikTire', O, '[--z]+', /izinli olmayan karakter ya da yapi/],
  ['dengesizParantez', O, 'a)|(x*', /izinli olmayan karakter ya da yapi/],
  ['grupTasma', O, String.raw`portal\.example\.invalid)|(x`, /izinli olmayan karakter ya da yapi/],
  ['nicelikBas', O, String.raw`*\.example\.invalid`, /izinli olmayan karakter ya da yapi/],
  ['nicelikBoru', O, String.raw`portal\.example\.invalid|?b`, /izinli olmayan karakter ya da yapi/],
  ['ciftYildiz', O, '**', /izinli olmayan karakter ya da yapi/],
  ['pcreFiil', O, '(*a)', /izinli olmayan karakter ya da yapi/],
  ['satirIciBayrak', O, '(?i)portal', /izinli olmayan karakter ya da yapi/],
  ['icIceGrup', O, '((a)b)', /izinli olmayan karakter ya da yapi/],
  ['olumsuzSinif', O, '[^a]', /izinli olmayan karakter ya da yapi/],
  ['globNokta', O, '*.example.invalid', /kacissiz nokta/],
  ['uzun', O, 'a'.repeat(2049), /en cok 2048/],
  ['yontemKucuk', M, 'get, post', /buyuk harfli/],
  ['yontemTirnak', M, "GET'", /tirnak/],
  ['baslikNoktaliVirgul', H, 'Content-Type; x', /baslik adlari/],
  ['nullEvet', N, 'yes', /true ya da false/],
  ['nullSatir', N, 'true\n', /satir sonu/],
  ['nocacheBosluk', NC, 'remoteEntry main', /harf, rakam/],
  ['nocacheEgik', NC, 'remote/Entry', /harf, rakam/]
];
const ENV_IYI = {
  origin: { [O]: ORIGIN },
  yildiz: { [O]: '*' },
  grup: { [O]: String.raw`([a-z0-9-]+\.)?portal\.example\.invalid` },
  sinif: { [O]: String.raw`[a-z0-9-]+\.example\.invalid|[a-z0-9\.-]*\.ops\.invalid` },
  grupBoru: { [O]: String.raw`(portal|ops)-[0-9]+\.example\.invalid|x\.invalid:8443` },
  hepsi: {
    [O]: ORIGIN,
    [M]: 'GET, POST, OPTIONS',
    [H]: 'Content-Type,Authorization',
    [N]: 'true',
    [NC]: 'remoteEntry|main'
  },
  silme: { [O]: '', [M]: '' }
};

/** Sunucu conf'u: nginx_configuration.sh'in map satirlari (gercek bicim; sahte configuration ile ayni). */
function sunucuConf(
  { origin = '', methods = '', headers = '', nul = '', listen = '192.0.2.10:443' },
  aconf
) {
  const l = [`map '${methods}' $allowed_methods_x {`, `map '${headers}' $allowed_headers_x {`];
  if (nul.trim().toLowerCase() === 'true') {
    l.push("  null 'null';");
  }
  l.push(origin === '*' ? "  default '*';" : sunucuConfSatiri(origin));
  return `${l.join('\n')}\nserver {\nlisten ${listen} ssl;\nserver_name ${APP}-${NS}.apps.invalid;\ninclude ${posixYol(aconf)};\n}\n`;
}

/** Kurulu uygulama: uygulama dizini + .version, iki conf (map satirlari gercek bicimde), paket dizini + zip. */
function kurulu(
  d,
  {
    env,
    origin = '',
    methods = '',
    headers = '',
    nul = '',
    listen,
    surum = VER,
    zip = true,
    eksik = []
  } = {}
) {
  const app = path.join(d.apps, NS, APP);
  const sconf = path.join(d.conf, `${APP}-${NS}.conf`);
  const aconf = path.join(d.conf, 'application-confs', `${APP}-${NS}.conf`);
  const envDosya = path.join(hysDir(d), '.env');
  if (!eksik.includes('app')) {
    fs.mkdirSync(app, { recursive: true });
    if (surum !== null) {
      fs.writeFileSync(path.join(app, '.version'), `${surum}\n`);
    }
    fs.writeFileSync(path.join(app, 'index.html'), 'x');
  }
  fs.mkdirSync(path.join(d.conf, 'application-confs'), { recursive: true });
  if (!eksik.includes('sconf')) {
    fs.writeFileSync(sconf, sunucuConf({ origin, methods, headers, nul, listen }, aconf));
  }
  if (!eksik.includes('aconf')) {
    fs.writeFileSync(aconf, `location / { root ${posixYol(app)}/; }\n`);
  }
  fs.writeFileSync(path.join(d.conf, `.fake-origin-${APP}-${NS}.apps.invalid`), origin);
  if (!eksik.includes('hys')) {
    fs.mkdirSync(hysDir(d), { recursive: true });
    if (zip) {
      fs.writeFileSync(path.join(hysDir(d), `${VER}.zip`), 'PKfake');
    }
    fs.writeFileSync(path.join(hysDir(d), 'application.json'), APPJSON);
    if (env !== undefined) {
      fs.writeFileSync(envDosya, env);
    }
  }
  return { app, sconf, aconf, envDosya };
}

/** env kipinde betik: deger = {ANAHTAR: deger}. */
function envKos(d, deger, ek = {}) {
  /** @type {Record<string, string>} */
  const env = { SPI_OP: 'env', SPI_ENV_KEYS: Object.keys(deger).join(' '), SPI_ENV_LOCK_WAIT: '0' };
  for (const [k, v] of Object.entries(deger)) {
    env[`SPI_ENV_${k}`] = v;
  }
  return hostKos(d, { ...env, ...ek });
}

const ENV_ESKI = [
  '# genel sablon',
  SIR_SATIRI,
  `ACCESS_CONTROL_ALLOW_ORIGIN='${ORIGIN_ESKI}'`,
  'OTHER_SETTING="a b"',
  `export ACCESS_CONTROL_ALLOW_ORIGIN="${ORIGIN_ESKI}"`,
  ''
].join('\n');
const sunucuConfSatiri = (o) => `  ~*^https?:\\/\\/(${o})$ '$http_origin';`;
const okunur = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
// nginx_deploy_lock.sh'in uygulama kilidi: <HYSUXSCRIPTS>/.app.lock/<ns>/<app>.
const uygKilit = (d) => path.join(d.scripts, '.app.lock', NS, APP);
const kilitYok = (d) => {
  assert.ok(!fs.existsSync(uygKilit(d)), 'uygulama kilidi kaldi');
  const ns = path.join(d.scripts, '.app.lock', NS);
  if (fs.existsSync(ns)) {
    assert.deepEqual(fs.readdirSync(ns), [], 'kilit artigi kaldi');
  }
};

test('SPI60 env: izinli anahtarlar ve deger desenleri kapi ile betikte ayni; playbook env alanini betige tasir', () => {
  const betik = fs.readFileSync(HOST_SH, 'utf8');
  for (const [pb, sh] of DESEN_ESLERI) {
    const a = new RegExp(`^ {4}${pb}: '([^']+)'$`, 'm').exec(PB)?.[1];
    const b = new RegExp(`^${sh}='([^']+)'$`, 'm').exec(betik)?.[1];
    assert.ok(a, `playbookta yok: ${pb}`);
    assert.equal(b, a, `${sh} kapidaki ${pb} ile ayni degil`);
  }
  const pbAnahtar = /\n {4}spi_env_keys:\n((?: {6}- [A-Z_]+\n)+)/.exec(PB)?.[1];
  assert.deepEqual(
    pbAnahtar
      .trim()
      .split('\n')
      .map((l) => l.trim().slice(2)),
    ENV_ANAHTARLAR
  );
  const shAnahtar = /^ENV_ALLOWED=\(([^)]+)\)/m.exec(betik)?.[1];
  assert.deepEqual(shAnahtar.split(/\s+/).filter(Boolean), ENV_ANAHTARLAR);
  // nginx_configuration.sh ACCESS_CONTROL_ALLOW_CREDENTIALS'i okumaz (origin'den turetir): izinli degil.
  assert.ok(!/ACCESS_CONTROL_ALLOW_CREDENTIALS/.test(PB));
  assert.match(
    gorev('Required inputs'),
    /spi_op \| default\('install'\) is string and \(spi_op \| default\('install'\)\) in \['install', 'env'\]/
  );
  assert.match(
    plays()[0],
    /"Item format"[\s\S]*"Item env format"[\s\S]*add_host/,
    'env kapisi yerinde degil'
  );
  assert.match(gorev('Jobs per nginx host'), /'env': item\.0\.env \| default\(\{\}\)/);
  const kos = gorev('Run the host script per item');
  assert.match(kos, /SPI_OP: "\{\{ hostvars\['localhost'\]\.spi_op \| default\('install'\) \}\}"/);
  assert.match(kos, /SPI_ENV_KEYS: "\{\{ item\.env \| list \| join\(' '\) \}\}"/);
  for (const k of ENV_ANAHTARLAR) {
    assert.ok(
      kos.includes(`SPI_ENV_${k}: "{{ item.env.${k} | default('') }}"`),
      `SPI_ENV_${k} betige gitmiyor`
    );
  }
  assert.ok(!/proxy|SPI_ENV/i.test(kos.split('environment:')[0]), 'env komut satirinda');
  // GERI_ALINDI sonuc satiri taninir ve basarisiz sayilir; yayin op'u tasir.
  assert.match(gorev('Host results'), /'SKIP', 'FAIL', 'GERI_ALINDI'\]/);
  const son = plays().at(-1);
  assert.match(son, /spi_bad_status:\n {6}- FAIL\n {6}- GERI_ALINDI\n/);
  assert.ok(!/'equalto', 'FAIL'/.test(son), "FAIL sayimi GERI_ALINDI'yi kaciriyor");
  assert.equal((son.match(/selectattr\('status', 'in', spi_bad_status\)/g) || []).length, 5);
  assert.match(
    gorev('spa_package_install_result is published'),
    /op: "\{\{ spi_op \| default\('install'\) \}\}"/
  );
  assert.match(gorev('Host results'), /\.env \/ conf yarim kalmis olabilir: \.env\.bak-/);
});

test('SPI61 env: Portal kalemi env / spi_op gondermez (paket kurulumu davranisi degismez)', () => {
  const portal = fs.readFileSync(
    path.join(__dirname, '..', '..', 'nginx-console', 'spa-paket-kurulum.cjs'),
    'utf8'
  );
  const govde = /const kalem = \(a\) => \(\{([\s\S]*?)\}\);/.exec(portal)?.[1];
  assert.ok(govde, 'kalem kurucusu bulunamadi');
  assert.deepEqual(
    [...govde.matchAll(/^\s+([a-z_]+):/gm)].map((m) => m[1]),
    ['id', 'namespace', 'application', 'version', 'cluster', 'hosts', 'config_urls']
  );
  assert.match(portal, /extraVars = \{ spi_mode: uygula \? 'apply' : 'plan', spi_items: items \};/);
  for (const f of [
    path.join('nginx-console', 'spa-paket-kurulum.cjs'),
    path.join('audit', 'nginx-migration.cjs'),
    path.join('audit', 'denetim.cjs')
  ]) {
    assert.ok(
      !/spi_op|SPI_ENV/.test(fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8')),
      `${f} env kipi gonderiyor`
    );
  }
});

// 'Item env format' kosullari duz jinja2 ile (SPI48 kalibi); Ansible'in zincirlenebilir undefined'i
// ChainableUndefined ile. fail_msg da islenir (onerilen origin).
const ENV_HARNESS = [
  'import json, re, sys, yaml, jinja2',
  'pb = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))',
  'play = pb[0]',
  'task = next(t for t in play["tasks"] + [b for x in play["tasks"] for b in x.get("block", [])] if t.get("name") == "Item env format")',
  'that = task["ansible.builtin.assert"]["that"]',
  'msg = task["ansible.builtin.assert"]["fail_msg"]',
  'env = jinja2.Environment(undefined=jinja2.ChainableUndefined)',
  'env.tests["match"] = lambda v, p: re.match(p, v) is not None',
  'env.tests["search"] = lambda v, p: re.search(p, v) is not None',
  'env.filters["difference"] = lambda a, b: [x for x in dict.fromkeys(a) if x not in b]',
  'env.filters["dict2items"] = lambda d: [{"key": k, "value": v} for k, v in d.items()]',
  'env.filters["regex_replace"] = lambda s, p, r: re.sub(p, r, s)',
  'out = {}',
  'for ad, durum in json.loads(sys.stdin.read()).items():',
  '    ctx = dict(play["vars"])',
  '    ctx["item"] = {"id": "x/y", **({"env": durum["env"]} if "env" in durum else {})}',
  '    if "op" in durum: ctx["spi_op"] = durum["op"]',
  '    sonuc = []',
  '    for kosul in that:',
  '        try:',
  '            sonuc.append(env.from_string("{% if " + kosul + " %}1{% else %}0{% endif %}").render(**ctx))',
  '        except Exception as e:',
  '            sonuc.append("hata: " + type(e).__name__)',
  '    try:',
  '        mesaj = env.from_string(msg).render(**ctx)',
  '    except Exception as e:',
  '        mesaj = "hata: " + type(e).__name__',
  '    out[ad] = {"that": sonuc, "msg": mesaj}',
  'print(json.dumps({"that": that, "out": out}))',
  ''
].join('\n');

test('SPI62 env girdi kapisi Python re + Jinja: gecerli env gecer; https://, :443, ||, kacissiz nokta, tirnaklar, satir sonu, izinsiz anahtar gecmez', () => {
  const py = pythonBul();
  assert.ok(
    py,
    'SPI62 KOR: python3 + jinja2 + PyYAML bulunamadi (PORTAL_TEST_PYTHON ile gosterin)'
  );
  const gecer = { envYok: {}, installBos: { env: {} } };
  for (const [ad, env] of Object.entries(ENV_IYI)) {
    gecer[ad] = { env, op: 'env' };
  }
  // Joker onerisinin kendisi kapidan gecer (eskiden *\. onerilirdi: kapidan gecip nginx -t'yi dusururdu).
  const JOKER_ONERI = String.raw`[a-z0-9-]+\.example\.invalid|a[a-z0-9\.-]*`;
  gecer.jokerOnerisi = { env: { [O]: JOKER_ONERI }, op: 'env' };
  const gecmez = {
    envKipindeBos: { env: {}, op: 'env' },
    envKipindeYok: { op: 'env' },
    envListe: { env: ['x'] },
    izinsizKimlik: { env: { ACCESS_CONTROL_ALLOW_CREDENTIALS: 'true' } },
    izinsizAd: { env: { FOO: 'x' } },
    sayi: { env: { [N]: true } },
    liste: { env: { [O]: [ORIGIN] } },
    basBosluk: { env: { [M]: ' GET' } }
  };
  for (const [ad, k, v] of ENV_KOTU) {
    gecmez[ad] = { env: { [k]: v }, op: 'env' };
  }
  gecmez.oneri = { env: { [O]: 'https://portal.example.invalid:443|ops.example.invalid' } };
  gecmez.oneriJoker = { env: { [O]: '*.example.invalid|a.*' } };
  const r = spawnSync(py.komut, [...py.on, '-c', ENV_HARNESS, PLAYBOOK], {
    input: JSON.stringify({ ...gecer, ...gecmez }),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' }
  });
  assert.equal(r.status, 0, r.stderr);
  const { that, out } = JSON.parse(r.stdout);
  const kullanilan = new Set(
    that.flatMap((k) => [...k.matchAll(/(?:is|\|)\s*(?:not\s+)?([a-z_0-9]+)/g)].map((m) => m[1]))
  );
  const bilinen = [
    'defined',
    'mapping',
    'default',
    'length',
    'list',
    'difference',
    'dict2items',
    'map',
    'select',
    'match',
    'search'
  ];
  assert.deepEqual(
    [...kullanilan].filter((x) => !bilinen.includes(x)),
    [],
    'harness kapsamadigi test / filtre'
  );
  for (const ad of Object.keys(gecer)) {
    assert.deepEqual(
      out[ad].that,
      that.map(() => '1'),
      `gecerli env reddedildi: ${ad} ${JSON.stringify(out[ad].that)}`
    );
  }
  for (const ad of Object.keys(gecmez)) {
    assert.ok(
      out[ad].that.some((x) => x !== '1'),
      `kapidan gecti: ${ad}`
    );
  }
  // Kanit: Python re '$' sondaki satir sonunu kabul eder; bunu yalniz trim kosulu yakalar.
  const desen = that.findIndex((k) => k.includes('is match(spi_env_origin_re)'));
  const trim = that.findIndex((k) => k.includes("map('trim')"));
  assert.equal(out.satirSonu.that[desen], '1', "Python re '$' davranisi degisti mi?");
  assert.equal(out.satirSonu.that[trim], '0');
  // :443 deseni gecer, yalniz yasak deseni yakalar.
  const yasak = that.findIndex((k) => k.includes('spi_env_origin_deny_re'));
  assert.equal(out.port443.that[desen], '1');
  assert.equal(out.port443.that[yasak], '0');
  // Onerilen origin: sema ve varsayilan port atilir, noktalar kacislanir (kullanici kendisi yazar).
  assert.ok(
    out.oneri.msg.includes(
      String.raw`Onerilen origin (kendiniz yazin, otomatik donusturulmez): portal\.example\.invalid|ops\.example\.invalid.`
    ),
    out.oneri.msg
  );
  assert.ok(
    out.oneriJoker.msg.includes(
      `Onerilen origin (kendiniz yazin, otomatik donusturulmez): ${JOKER_ONERI}.`
    ),
    out.oneriJoker.msg
  );
});

test(
  'SPI63 host env girdisi: kapinin reddettigi her deger betikte de FAIL check; hicbir seye dokunulmaz',
  { skip: SKIP },
  () => {
    for (const [ad, k, v, mesaj] of ENV_KOTU) {
      sahteIle([], (d) => {
        const { envDosya } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
        const s = envKos(d, { [k]: v });
        assert.equal(s.status, 'FAIL', `${ad}: ${s.r.stdout}`);
        assert.equal(s.step, 'check', ad);
        assert.match(s.message, new RegExp(`^gecersiz env degeri: ${k} - `), ad);
        assert.match(s.message, mesaj, `${ad}: ${s.message}`);
        assert.deepEqual(s.calls, [], `${ad}: cagri yapildi`);
        assert.equal(okunur(envDosya), ENV_ESKI, `${ad}: .env degisti`);
        assert.ok(!s.message.includes('example.invalid'), `${ad}: deger mesajda`);
      });
    }
    const durumlar = [
      [
        {
          SPI_OP: 'env',
          SPI_ENV_KEYS: 'ACCESS_CONTROL_ALLOW_CREDENTIALS',
          SPI_ENV_ACCESS_CONTROL_ALLOW_CREDENTIALS: 'true'
        },
        /izin verilmeyen env anahtari: ACCESS_CONTROL_ALLOW_CREDENTIALS/
      ],
      [{ SPI_OP: 'env', SPI_ENV_KEYS: 'FOO_BAR' }, /izin verilmeyen env anahtari: FOO_BAR/],
      [
        { SPI_OP: 'env', SPI_ENV_KEYS: `${O} ${O}`, [`SPI_ENV_${O}`]: '*' },
        /env anahtari tekrarli/
      ],
      [{ SPI_OP: 'env', SPI_ENV_KEYS: `${O}\n${M}` }, /gecersiz env anahtar listesi/],
      [{ SPI_OP: 'env', SPI_ENV_KEYS: '' }, /env kipinde en az bir env anahtari gerekir/],
      [{ SPI_OP: 'sil' }, /gecersiz islem/]
    ];
    for (const [env, mesaj] of durumlar) {
      sahteIle([], (d) => {
        kurulu(d, { env: ENV_ESKI });
        const s = hostKos(d, env);
        assert.equal(s.status, 'FAIL', JSON.stringify(env));
        assert.match(s.message, mesaj);
        assert.deepEqual(s.calls, []);
      });
    }
    for (const [ad, deger] of Object.entries(ENV_IYI)) {
      sahteIle([], (d) => {
        kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
        const s = envKos(d, deger, { SPI_MODE: 'plan' });
        assert.notEqual(s.status, 'FAIL', `${ad}: ${s.r.stdout}`);
      });
    }
  }
);

test(
  'SPI64 host env plan: yonetilen anahtarlarin farki, diger .env satirlari ciktiya yazilmaz, hicbir sey degismez',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const { envDosya, sconf } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const confOnce = okunur(sconf);
      const s = envKos(d, { [O]: ORIGIN, [M]: 'GET, POST', [NC]: '' }, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.equal(s.step, 'check');
      assert.equal(s.message, `CORS DEGISECEK: ${O} ${M}; .env var, kurulu surum ${VER}`);
      const out = s.r.stdout;
      // ENV_ESKI'de origin iki kez tanimli (tek tirnak + export cift tirnak): kanonik degil, isaretlenir.
      assert.ok(
        out.includes(
          `ENV ${O}: '${ORIGIN_ESKI}' [kanonik degil: tirnaksiz / export / tekrarli / CRLF / yorum] -> '${ORIGIN}'`
        ),
        out
      );
      assert.ok(out.includes(`ENV ${M}: (yok) -> 'GET, POST'`), out);
      assert.ok(out.includes(`ENV ${NC}: (yok) (ayni)`), out);
      for (const gizli of ['gizli-deger-123', 'SECRET_TOKEN', 'OTHER_SETTING', '# genel']) {
        assert.ok(!out.includes(gizli), `yonetilmeyen .env satiri ciktida: ${gizli}`);
      }
      assert.equal(okunur(envDosya), ENV_ESKI, 'plan .env yazdi');
      assert.equal(okunur(sconf), confOnce, 'plan conf yazdi');
      assert.deepEqual(
        fs.readdirSync(hysDir(d)).sort(),
        ['.env', `${VER}.zip`, 'application.json'].sort()
      );
      assert.deepEqual(s.calls, [], 'plan deployment betigi ya da curl cagirdi');
    });
    sahteIle([], (d) => {
      kurulu(d);
      const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.match(s.message, /; \.env yok, kurulu surum /);
      assert.ok(s.r.stdout.includes(`ENV ${O}: (yok) -> '${ORIGIN}'`));
      assert.ok(!fs.existsSync(path.join(hysDir(d), '.env')));
    });
  }
);

test(
  'SPI65 host env apply: .env birlesir (diger satirlar birebir), yedek, configuration -> syntax -> reload, CORS yankisi',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const { envDosya, sconf } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      if (process.platform !== 'win32') {
        fs.chmodSync(envDosya, 0o600);
      }
      const s = envKos(d, { [O]: ORIGIN, [M]: 'GET, POST', [H]: '' });
      assert.equal(s.status, 'OK', `${s.r.stdout}\n${s.calls.join('\n')}`);
      assert.equal(s.step, 'cleanup');
      assert.equal(s.r.status, 0);
      assert.equal(
        s.message,
        `CORS guncellendi (${O} ${M}): / 200, Access-Control-Allow-Origin yankisi dogrulandi, eski .env: .env.bak-${JOB}`
      );
      assert.equal(
        okunur(envDosya),
        [
          '# genel sablon',
          SIR_SATIRI,
          `${O}='${ORIGIN}'`,
          'OTHER_SETTING="a b"',
          `${M}='GET, POST'`,
          ''
        ].join('\n')
      );
      assert.equal(
        okunur(path.join(hysDir(d), `.env.bak-${JOB}`)),
        ENV_ESKI,
        'yedek eski .env degil'
      );
      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(envDosya).mode & 0o777, 0o600, 'izin korunmadi');
      }
      assert.deepEqual(
        nginxCagrilari(s.calls),
        ['configuration', 'syntax_check', 'reload', 'cleanup_backup'].map(
          (b) => `nginx_${b}.sh 7 prod ${NS} ${APP} ${VER} portal / ${JOB}`
        )
      );
      // nginx_configuration.sh yeni .env'i gordu; conf yeni origin'i tasiyor.
      assert.equal(okunur(`${d.calls}.envseen`), `${ORIGIN}\n`);
      assert.ok(okunur(sconf).includes(sunucuConfSatiri(ORIGIN)), okunur(sconf));
      const dog = dogrulamaCagrisi(s.calls);
      assert.equal(dog.length, 2, dog.join('\n'));
      assert.ok(dog[0].includes(' -w '));
      assert.ok(dog[0].endsWith(`${APP}-${NS}.apps.invalid/`));
      assert.ok(dog[1].includes(` -H Origin: ${SOMUT} `), dog[1]);
      assert.ok(dog[1].includes(`--resolve ${APP}-${NS}.apps.invalid:443:192.0.2.10`));
      assert.ok(
        !fs.readdirSync(hysDir(d)).some((f) => f.startsWith('.env.spi')),
        'gecici .env kaldi'
      );
      kilitYok(d);
    });
    // .env hic yoktu: yalniz yonetilen satirlarla acilir (0644); yedek yok. '*' -> Origin'siz istek, '*' beklenir.
    sahteIle([], (d) => {
      const { envDosya } = kurulu(d);
      const s = envKos(d, { [O]: '*', [N]: 'false' });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.equal(okunur(envDosya), `${O}='*'\n${N}='false'\n`);
      assert.ok(!fs.existsSync(`${envDosya}.bak-${JOB}`));
      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(envDosya).mode & 0o777, 0o644);
      }
      const dog = dogrulamaCagrisi(s.calls);
      assert.ok(!dog[1].includes(' -H '), dog[1]);
      assert.ok(!s.message.includes('eski .env'));
    });
    // Somut olmayan origin (ilk secenekte grup): yanki denetlenmez, mesaj soyler.
    sahteIle([], (d) => {
      kurulu(d, { env: ENV_ESKI });
      const s = envKos(d, { [O]: String.raw`([a-z]+\.)?portal\.example\.invalid` });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, /Access-Control-Allow-Origin denetlenmedi \(somut origin yok\)/);
      assert.equal(dogrulamaCagrisi(s.calls).length, 1);
    });
  }
);

test(
  'SPI66 host env: degisiklik yoksa hicbir sey yazilmaz ve cagrilmaz; conf eskiyse yalniz conf yeniden uretilir',
  { skip: SKIP },
  () => {
    const ayni = `# x\n${O}='${ORIGIN}'\n${M}="GET, POST"\n`;
    for (const mod of ['plan', 'apply']) {
      sahteIle([], (d) => {
        const { envDosya, sconf } = kurulu(d, { env: ayni, origin: ORIGIN, methods: 'GET, POST' });
        const once = fs.statSync(envDosya).mtimeMs;
        const conf = okunur(sconf);
        const s = envKos(d, { [O]: ORIGIN, [M]: 'GET, POST', [NC]: '' }, { SPI_MODE: mod });
        assert.equal(s.status, 'SKIP', `${mod}: ${s.r.stdout}`);
        assert.match(s.message, /^DEGISIKLIK YOK: /);
        assert.equal(s.r.status, 0);
        assert.deepEqual(s.calls, [], `${mod}: cagri yapildi`);
        assert.equal(okunur(envDosya), ayni);
        assert.equal(fs.statSync(envDosya).mtimeMs, once, '.env yeniden yazildi');
        assert.equal(okunur(sconf), conf);
        assert.deepEqual(
          fs.readdirSync(hysDir(d)).filter((f) => f.startsWith('.')),
          ['.env']
        );
      });
    }
    // .env dogru ama conf eski (.env elle duzeltilmis, configuration kosmamis): .env'e dokunulmaz, conf uretilir.
    sahteIle([], (d) => {
      const { envDosya, sconf } = kurulu(d, { env: ayni, origin: '', methods: 'GET, POST' });
      const p = envKos(d, { [O]: ORIGIN }, { SPI_MODE: 'plan' });
      assert.equal(p.status, 'PLAN_OK');
      assert.match(p.message, /^CORS DEGISECEK: conf yeniden uretilecek; /);
      const s = envKos(d, { [O]: ORIGIN });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, /^CORS guncellendi \(conf yeniden uretildi\)/);
      assert.equal(okunur(envDosya), ayni);
      assert.ok(!fs.existsSync(`${envDosya}.bak-${JOB}`), 'degismeyen .env yedeklendi');
      assert.ok(okunur(sconf).includes(sunucuConfSatiri(ORIGIN)));
      assert.equal(nginxCagrilari(s.calls).length, 4);
      // Ikinci kosu: conf artik guncel -> SKIP (idempotent).
      fs.writeFileSync(d.calls, '');
      const t = envKos(d, { [O]: ORIGIN });
      assert.equal(t.status, 'SKIP', t.r.stdout);
      assert.deepEqual(t.calls, []);
    });
    // Origin conf'ta ama methods / headers / null map'i .env'i yansitmiyor: kalemde yalniz origin olsa da conf eski.
    for (const [ad, ayar] of [
      ['methods', { methods: '' }],
      ['headers', { headers: 'X-Eski' }],
      ['null', { nul: 'true' }]
    ]) {
      sahteIle([], (d) => {
        kurulu(d, { env: ayni, origin: ORIGIN, methods: 'GET, POST', ...ayar });
        const p = envKos(d, { [O]: ORIGIN }, { SPI_MODE: 'plan' });
        assert.equal(p.status, 'PLAN_OK', `${ad}: ${p.r.stdout}`);
        assert.match(p.message, /^CORS DEGISECEK: conf yeniden uretilecek; /, ad);
      });
    }
  }
);

test(
  'SPI67 host env: dogrulama / adim duserse .env ve conf geri, reload -> GERI_ALINDI; geri alma duserse FAIL',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const { envDosya, sconf, aconf } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const [c1, c2] = [okunur(sconf), okunur(aconf)];
      const s = envKos(d, { [O]: ORIGIN }, { FAKE_ACAO: '' });
      assert.equal(s.status, 'GERI_ALINDI', s.r.stdout);
      assert.equal(s.step, 'verify');
      assert.equal(s.r.status, 1);
      assert.match(
        s.message,
        /^Access-Control-Allow-Origin yankisi gelmedi \(gelen: yok, 0 sn denendi\); geri alindi: \.env yedegi geri kondu, /
      );
      assert.equal(okunur(envDosya), ENV_ESKI, '.env geri konmadi');
      assert.equal(okunur(sconf), c1, 'sunucu conf geri konmadi');
      assert.equal(okunur(aconf), c2, 'uygulama conf geri konmadi');
      assert.deepEqual(
        nginxCagrilari(s.calls).map((c) => c.split(' ')[0]),
        [
          'nginx_configuration.sh',
          'nginx_syntax_check.sh',
          'nginx_reload.sh',
          'nginx_syntax_check.sh',
          'nginx_reload.sh'
        ]
      );
      kilitYok(d);
    });
    // Yanki farkli origin: yine geri alinir.
    sahteIle([], (d) => {
      kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const s = envKos(d, { [O]: ORIGIN }, { FAKE_ACAO: 'https://baska.invalid' });
      assert.equal(s.status, 'GERI_ALINDI');
      assert.match(s.message, /gelen: farkli deger/);
    });
    // configuration duser: reload hic baslamadi, conf'lar yedekten geri, reload yok.
    sahteIle([], (d) => {
      const { envDosya, sconf } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const c1 = okunur(sconf);
      const s = envKos(d, { [O]: ORIGIN }, { FAKE_RC_configuration: '61' });
      assert.equal(s.status, 'GERI_ALINDI', s.r.stdout);
      assert.equal(s.step, 'configuration');
      assert.match(s.message, /^nginx_configuration\.sh rc=61; geri alindi: /);
      assert.equal(okunur(envDosya), ENV_ESKI);
      assert.equal(okunur(sconf), c1);
      assert.deepEqual(
        nginxCagrilari(s.calls).map((c) => c.split(' ')[0]),
        ['nginx_configuration.sh']
      );
    });
    // .env yoktu: dogrulama duserse yeni .env silinir.
    sahteIle([], (d) => {
      const { envDosya } = kurulu(d);
      const s = envKos(d, { [O]: ORIGIN }, { FAKE_ACAO: '' });
      assert.equal(s.status, 'GERI_ALINDI', s.r.stdout);
      assert.match(s.message, /geri alindi: yeni \.env silindi/);
      assert.ok(!fs.existsSync(envDosya));
    });
    // Geri almadaki reload da duser: FAIL, elle inceleme.
    sahteIle([], (d) => {
      kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const s = envKos(d, { [O]: ORIGIN }, { FAKE_RC_reload: '57' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'reload');
      assert.match(
        s.message,
        /geri alma BASARISIZ: .*reload rc=57 - elle inceleyin \(\.env\.bak-424242/
      );
    });
  }
);

test('SPI68 host env: kurulu degilse SKIP, hicbir sey olusturulmaz', { skip: SKIP }, () => {
  for (const eksik of [['app'], ['sconf'], ['aconf'], ['hys'], ['app', 'sconf', 'aconf', 'hys']]) {
    for (const mod of ['plan', 'apply']) {
      sahteIle([], (d) => {
        kurulu(d, { eksik });
        const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: mod });
        assert.equal(s.status, 'SKIP', `${eksik} ${mod}: ${s.r.stdout}`);
        assert.match(s.message, /^kurulu degil \(eksik: /);
        assert.deepEqual(s.calls, []);
        assert.ok(!fs.existsSync(path.join(hysDir(d), '.env')), '.env olusturuldu');
        if (eksik.includes('hys')) {
          assert.ok(!fs.existsSync(hysDir(d)), 'paket dizini acildi');
        } else {
          kilitYok(d);
        }
      });
    }
  }
});

test(
  'SPI69 host env: surum uyusmazligi / .version yok / paket yok -> FAIL, tahmin yok, hicbir sey degismez',
  { skip: SKIP },
  () => {
    const durumlar = [
      [
        { surum: '0.7.0' },
        /^surum uyusmazligi: kurulu 0\.7\.0, kalem 0\.8\.0-68-prod; hicbir sey degistirilmedi/
      ],
      [{ surum: 'a b;c' }, /^surum uyusmazligi: kurulu \(gecersiz\), kalem /],
      [{ surum: null }, /^kurulu surum okunamadi/],
      [{ zip: false }, /^kurulu surumun paketi yok/]
    ];
    for (const [ayar, mesaj] of durumlar) {
      for (const mod of ['plan', 'apply']) {
        sahteIle([], (d) => {
          const { envDosya } = kurulu(d, { env: ENV_ESKI, ...ayar });
          const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: mod });
          assert.equal(s.status, 'FAIL', s.r.stdout);
          assert.equal(s.step, 'check');
          assert.match(s.message, mesaj);
          assert.deepEqual(s.calls, []);
          assert.equal(okunur(envDosya), ENV_ESKI);
          kilitYok(d);
        });
      }
    }
  }
);

test(
  'SPI70 host install + env: .env configuration adimindan once yazilir; env yoksa .env olusmaz (eski davranis)',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const p = hostKos(d, {
        SPI_MODE: 'plan',
        SPI_ENV_KEYS: `${O} ${N}`,
        [`SPI_ENV_${O}`]: ORIGIN,
        [`SPI_ENV_${N}`]: 'true'
      });
      assert.equal(p.status, 'PLAN_OK', p.r.stdout);
      assert.match(p.message, new RegExp(`, \\.env yazilacak \\(${O} ${N}\\)$`));
    });
    sahteIle([], (d) => {
      const s = hostKos(d, {
        SPI_ENV_KEYS: `${N} ${O}`,
        [`SPI_ENV_${O}`]: ORIGIN,
        [`SPI_ENV_${N}`]: 'true'
      });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, new RegExp(`, \\.env yazildi \\(${O} ${N}\\)$`));
      assert.equal(okunur(path.join(hysDir(d), '.env')), `${O}='${ORIGIN}'\n${N}='true'\n`);
      assert.equal(okunur(`${d.calls}.envseen`), `${ORIGIN}\n`, "configuration .env'i gormedi");
      const n = nginxCagrilari(s.calls).map((c) => c.split(' ')[0]);
      assert.deepEqual(n.slice(0, 3), [
        'nginx_pre_deployment.sh',
        'nginx_unzip.sh',
        'nginx_configuration.sh'
      ]);
    });
    // Kurulum duserse indirilenlerle birlikte .env de silinir.
    sahteIle([], (d) => {
      const s = hostKos(d, {
        FAKE_RC_pre_deployment: '59',
        SPI_ENV_KEYS: O,
        [`SPI_ENV_${O}`]: ORIGIN
      });
      assert.equal(s.step, 'pre_deployment');
      assert.ok(!fs.existsSync(hysDir(d)), 'paket dizini / .env kaldi');
    });
    // Yalniz bos deger: .env yazilmaz.
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_ENV_KEYS: O, [`SPI_ENV_${O}`]: '' });
      assert.equal(s.status, 'OK');
      assert.ok(!fs.existsSync(path.join(hysDir(d), '.env')));
    });
    // env'siz install: .env olusmaz, mesaj eskisi gibi; gecersiz env degeri install'da da durur.
    for (const ek of [{}, { SPI_OP: 'install' }]) {
      sahteIle([], (d) => {
        const s = hostKos(d, ek);
        assert.equal(s.status, 'OK', s.r.stdout);
        assert.ok(!fs.existsSync(path.join(hysDir(d), '.env')));
        assert.ok(!s.message.includes('.env'), s.message);
        assert.equal(okunur(`${d.calls}.envseen`), '\n');
      });
    }
    sahteIle([], (d) => {
      const s = hostKos(d, { SPI_ENV_KEYS: O, [`SPI_ENV_${O}`]: 'https://portal.example.invalid' });
      assert.equal(s.status, 'FAIL');
      assert.match(s.message, /sema yazilmaz/);
      assert.deepEqual(s.calls, []);
    });
  }
);

test(
  'SPI71 host env kilidi: nginx_deploy_lock.sh uygulama kilidi; canli sahip -> bekler / FAIL, sahipsiz kaldirilir, kilit silinir',
  { skip: SKIP },
  async () => {
    const uyut = async (sn) => {
      const c = spawn(BASH, ['-c', `echo $$; exec sleep ${sn}`], {
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const pid = await new Promise((coz) => c.stdout.once('data', (b) => coz(String(b).trim())));
      return { c, pid };
    };
    const uzun = await uyut(60);
    try {
      const kilitle = (d, sahip, eski = false) => {
        const k = uygKilit(d);
        fs.mkdirSync(k, { recursive: true });
        if (sahip !== null) {
          fs.writeFileSync(path.join(k, 'owner'), sahip);
        }
        if (eski) {
          const t = new Date(Date.now() - 5 * 60 * 1000);
          fs.utimesSync(k, t, t);
        }
        return k;
      };
      const sahipMetni = (host, pid) =>
        `job=777\nstep=unzip\nhost=${host}\npid=${pid}\napp=${NS}/${APP}\n`;
      for (const [sahip, mesaj] of [
        [
          sahipMetni('sahte-nginx', uzun.pid),
          /ayni uygulamada baska bir is suruyor \(uygulama kilidi: job 777, adim unzip\)/
        ],
        [sahipMetni('baska-sunucu', '1'), /ayni uygulamada baska bir is suruyor/],
        [null, /ayni uygulamada baska bir is suruyor/]
      ]) {
        sahteIle([], (d) => {
          const { envDosya } = kurulu(d, { env: ENV_ESKI });
          const k = kilitle(d, sahip);
          const s = envKos(d, { [O]: ORIGIN });
          assert.equal(s.status, 'FAIL', s.r.stdout);
          assert.match(s.message, mesaj);
          assert.deepEqual(s.calls, []);
          assert.equal(okunur(envDosya), ENV_ESKI);
          assert.ok(fs.existsSync(k), 'baskasinin kilidi silindi');
          if (sahip !== null) {
            assert.equal(okunur(path.join(k, 'owner')), sahip);
          }
        });
      }
      for (const [sahip, eski] of [
        [sahipMetni('sahte-nginx', '999999'), false],
        [null, true]
      ]) {
        sahteIle([], (d) => {
          kurulu(d, { env: ENV_ESKI });
          kilitle(d, sahip, eski);
          const s = envKos(d, { [O]: ORIGIN });
          assert.equal(s.status, 'OK', s.r.stdout);
          assert.match(s.r.stdout, /sahipsiz uygulama kilidi kaldirildi/);
          kilitYok(d);
        });
      }
      // Kilit is suresince tutulur: her deployment adimi kosarken uygulama kilidinin sahibi bu env isi.
      sahteIle([], (d) => {
        kurulu(d, { env: ENV_ESKI });
        const s = envKos(d, { [O]: ORIGIN }, { FAKE_LOCK_PROBE: posixYol(uygKilit(d)) });
        assert.equal(s.status, 'OK', s.r.stdout);
        assert.equal(okunur(`${d.calls}.lock`), 'spa_package_env\n'.repeat(4));
        assert.match(s.r.stdout, new RegExp(`== kilit: uygulama kilidi alindi \\(${NS}/${APP}\\)`));
        kilitYok(d);
      });
    } finally {
      uzun.c.kill('SIGKILL');
    }
    // Sahip is bitirince bekleyen env isi kilidi alir. Sahip Node'un cocugu degil (zombi kill -0'a canli gorunurdu).
    const kisa = {
      pid: spawnSync(BASH, ['-c', 'sleep 3 </dev/null >/dev/null 2>&1 & echo $!'], {
        encoding: 'utf8'
      }).stdout.trim()
    };
    {
      const d = sahteSunucu();
      try {
        kurulu(d, { env: ENV_ESKI });
        fs.mkdirSync(uygKilit(d), { recursive: true });
        fs.writeFileSync(
          path.join(uygKilit(d), 'owner'),
          `job=778\nstep=rollback\nhost=sahte-nginx\npid=${kisa.pid}\n`
        );
        const s = envKos(d, { [O]: ORIGIN }, { SPI_ENV_LOCK_WAIT: '30' });
        assert.equal(s.status, 'OK', s.r.stdout);
        assert.match(
          s.r.stdout,
          /ayni uygulamada baska bir is suruyor \(job 778, adim rollback\); en fazla 30 sn beklenir/
        );
        kilitYok(d);
      } finally {
        fs.rmSync(d.kok, { recursive: true, force: true });
      }
    }
  }
);

// -- Mevcut .env'in okunusu source ile ayni (2026-11-29 dusmanca inceleme) ------------------------------
// nginx_configuration.sh .env'i SOURCE eder: tirnaksiz a\.b|c\.d bir boru olarak kosar (deger bos), tirnaksiz a\.b
// a.b olur (kacissiz nokta). Metin olarak 'ayni' gorunen kanonik olmayan satir degisiklik sayilir, KEY='deger' olur.
test(
  'SPI72 host env: kanonik olmayan yonetilen satir (tirnaksiz / yorum / CRLF / export) yeniden yazilir; kalemde olmayan ACCESS_CONTROL_* kanonik degilse DUR',
  { skip: SKIP },
  () => {
    const BORU = String.raw`portal\.example\.invalid|ops\.example\.invalid`;
    for (const [ad, satir, deger] of [
      ['tirnaksizBoru', `${O}=${BORU}`, BORU],
      ['tirnaksizNokta', `${O}=${ORIGIN_ESKI}`, ORIGIN_ESKI],
      ['yorum', `${O}='${ORIGIN_ESKI}' # not`, ORIGIN_ESKI],
      ['crlf', `${O}='${ORIGIN_ESKI}'\r`, ORIGIN_ESKI],
      ['export', `export ${O}='${ORIGIN_ESKI}'`, ORIGIN_ESKI]
    ]) {
      sahteIle([], (d) => {
        const env = `${SIR_SATIRI}\r\n${satir}\nOTHER=1\n`;
        const { envDosya } = kurulu(d, { env, origin: deger });
        const p = envKos(d, { [O]: deger }, { SPI_MODE: 'plan' });
        assert.equal(p.status, 'PLAN_OK', `${ad}: ${p.r.stdout}`);
        assert.equal(p.message, `CORS DEGISECEK: ${O}; .env var, kurulu surum ${VER}`, ad);
        assert.match(p.r.stdout, /\[kanonik degil: /, ad);
        assert.ok(!p.r.stdout.includes(ENV_SIR), ad);
        const s = envKos(d, { [O]: deger });
        assert.equal(s.status, 'OK', `${ad}: ${s.r.stdout}`);
        assert.equal(
          okunur(envDosya),
          `${SIR_SATIRI}\r\n${O}='${deger}'\nOTHER=1\n`,
          `${ad}: yeniden yazilmadi`
        );
        // configuration degeri source sonrasi BIREBIR gordu (boru / kacis kaybi yok).
        assert.equal(okunur(`${d.calls}.envseen`), `${deger}\n`, ad);
        fs.writeFileSync(d.calls, '');
        const t = envKos(d, { [O]: deger });
        assert.equal(t.status, 'SKIP', `${ad}: ikinci kosu ${t.r.stdout}`);
        assert.deepEqual(t.calls, [], ad);
      });
    }
    // Kalemde yalniz METHODS; .env'deki ORIGIN tirnaksiz: conf'a ne gidecegi bilinmez -> DUR, hicbir sey degismez.
    for (const satir of [`${O}=${BORU}`, `${M}=GET, POST`]) {
      sahteIle([], (d) => {
        const env = `${satir}\n`;
        const { envDosya } = kurulu(d, { env });
        const istek = satir.startsWith(O) ? { [M]: 'GET' } : { [O]: ORIGIN };
        for (const mod of ['plan', 'apply']) {
          const s = envKos(d, istek, { SPI_MODE: mod });
          assert.equal(s.status, 'FAIL', s.r.stdout);
          assert.match(
            s.message,
            /kanonik degil \(source edilince deger degisebilir\); kalemin env'inde /
          );
          assert.deepEqual(s.calls, []);
          assert.equal(okunur(envDosya), env);
        }
      });
    }
    // Cok satirli tirnakli deger: birlestirme yarim satir birakirdi -> DUR.
    sahteIle([], (d) => {
      kurulu(d, { env: `${O}='a\\.b\nc'\n` });
      const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'FAIL');
      assert.match(s.message, /tirnagi ayni satirda kapanmiyor/);
    });
  }
);

test(
  'SPI73 host env: bos deger anahtarin butun tanimlarini siler (export dahil), diger satirlar kalir, ikinci kosu SKIP',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const env = `# x\nexport ${M}='GET'\n${SIR_SATIRI}\n${O}='${ORIGIN}'\n${M}="GET, POST"\n`;
      const { envDosya } = kurulu(d, { env, origin: ORIGIN, methods: 'GET, POST' });
      const p = envKos(d, { [M]: '' }, { SPI_MODE: 'plan' });
      assert.equal(p.status, 'PLAN_OK', p.r.stdout);
      assert.ok(p.r.stdout.includes(`ENV ${M}: 'GET, POST' [kanonik degil`), p.r.stdout);
      assert.match(p.r.stdout, new RegExp(`ENV ${M}: .* -> \\(silinecek\\)`));
      assert.equal(p.message, `CORS DEGISECEK: ${M}; .env var, kurulu surum ${VER}`);
      const s = envKos(d, { [M]: '' });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.equal(okunur(envDosya), `# x\n${SIR_SATIRI}\n${O}='${ORIGIN}'\n`);
      assert.equal(okunur(path.join(hysDir(d), `.env.bak-${JOB}`)), env);
      fs.writeFileSync(d.calls, '');
      const t = envKos(d, { [M]: '' });
      assert.equal(t.status, 'SKIP', t.r.stdout);
      assert.match(t.message, /^DEGISIKLIK YOK: /);
      assert.deepEqual(t.calls, []);
    });
  }
);

/** env kipinde betik arka planda; `adim` uyurken bash'ten TERM (Windows'ta Node sinyali bash'e ulasmaz). */
function envKosTerm(d, deger, adim) {
  const sarmal = [
    'bash "$1" & p=$!',
    'i=0',
    `until grep -q '${adim}' "$CALLS.sleeping" 2>/dev/null; do sleep 0.1; i=$((i + 1)); [ $i -gt 300 ] && break; done`,
    'kill -TERM "$p"',
    'wait "$p"',
    'echo "KOD=$?" >&2'
  ].join('\n');
  /** @type {Record<string, string>} */
  const env = { SPI_OP: 'env', SPI_ENV_KEYS: Object.keys(deger).join(' '), SPI_ENV_LOCK_WAIT: '0' };
  for (const [k, v] of Object.entries(deger)) {
    env[`SPI_ENV_${k}`] = v;
  }
  const r = spawnSync(BASH, ['-c', sarmal, '_', posixYol(HOST_SH)], {
    encoding: 'utf8',
    input: '',
    env: { ...temelOrtam(d), ...env, [`FAKE_SLEEP_${adim}`]: '8' }
  });
  return { ...sonucOku(d, r), kod: /KOD=(\d+)/.exec(r.stderr)?.[1] };
}

test(
  'SPI74 host env: adim sirasinda TERM -> .env ve conf geri, GERI_ALINDI, tek RESULT, kilit ve gecici dosya kalmaz',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const { envDosya, sconf, aconf } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const [c1, c2] = [okunur(sconf), okunur(aconf)];
      const s = envKosTerm(d, { [O]: ORIGIN }, 'configuration');
      assert.equal(s.kod, '1', s.r.stdout);
      assert.equal(s.status, 'GERI_ALINDI', s.r.stdout);
      assert.equal(s.step, 'configuration');
      assert.match(
        s.message,
        /^kesildi \(TERM\/INT: sure siniri ya da is iptali\); geri alindi: \.env yedegi geri kondu, /
      );
      assert.equal(okunur(envDosya), ENV_ESKI, '.env geri konmadi');
      assert.equal(okunur(sconf), c1, 'sunucu conf geri konmadi');
      assert.equal(okunur(aconf), c2, 'uygulama conf geri konmadi');
      assert.ok(!fs.readdirSync(hysDir(d)).some((f) => f.includes('.spi-')), 'gecici dosya kaldi');
      kilitYok(d);
    });
  }
);

test(
  'SPI75 host env: paket dizini yazilamazsa plan da FAIL (plan PLAN_OK deyip apply dusmesin)',
  { skip: SKIP || process.platform === 'win32' || process.getuid?.() === 0 },
  () => {
    for (const mod of ['plan', 'apply']) {
      sahteIle([], (d) => {
        kurulu(d, { env: ENV_ESKI });
        fs.chmodSync(hysDir(d), 0o555);
        try {
          const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: mod });
          assert.equal(s.status, 'FAIL', s.r.stdout);
          assert.match(
            s.message,
            /^paket dizini bu kullaniciyla yazilabilir degil \(sahip \/ izin: /
          );
          assert.deepEqual(s.calls, []);
        } finally {
          fs.chmodSync(hysDir(d), 0o755);
        }
      });
    }
  }
);

test(
  "SPI76 host env: conf'ta server_name / listen IP okunamazsa ya da listen hostname -I ilk IP'si degilse DUR, hicbir sey yazilmaz",
  { skip: SKIP },
  () => {
    for (const [ad, ayar, ek, mesaj] of [
      ['ipsizListen', { listen: '443' }, {}, /listen <IP>:443 okunamadi/],
      ['baskaIp', {}, { FAKE_HOST_IPS: '198.51.100.7 192.0.2.10' }, /hostname -I ilk IP'si degil/]
    ]) {
      for (const mod of ['plan', 'apply']) {
        sahteIle([], (d) => {
          const { envDosya, sconf } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI, ...ayar });
          const conf = okunur(sconf);
          const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: mod, ...ek });
          assert.equal(s.status, 'FAIL', `${ad} ${mod}: ${s.r.stdout}`);
          assert.equal(s.step, 'check');
          assert.match(s.message, mesaj);
          assert.match(s.message, /hicbir sey degistirilmedi$/);
          assert.deepEqual(s.calls, []);
          assert.equal(okunur(envDosya), ENV_ESKI);
          assert.equal(okunur(sconf), conf);
          kilitYok(d);
        });
      }
    }
    // hostname -I IP vermezse (bos) denetim atlanir.
    sahteIle([], (d) => {
      kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const s = envKos(d, { [O]: ORIGIN }, { SPI_MODE: 'plan', FAKE_HOST_IPS: '' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
    });
  }
);

test(
  'SPI77 host env dogrulama: ust duzey ilk SOMUT secenek denenir (grup icindeki | bolmez); somut yoksa denetlenmez',
  { skip: SKIP },
  () => {
    for (const [origin, gonderilen] of [
      [String.raw`([a-z]+\.)?x\.invalid|portal\.example\.invalid`, SOMUT],
      [String.raw`(a|b)\.invalid|ops\.example\.invalid:8443`, 'https://ops.example.invalid:8443']
    ]) {
      sahteIle([], (d) => {
        kurulu(d, { env: ENV_ESKI });
        const s = envKos(d, { [O]: origin });
        assert.equal(s.status, 'OK', s.r.stdout);
        assert.match(s.message, /Access-Control-Allow-Origin yankisi dogrulandi/);
        const dog = dogrulamaCagrisi(s.calls);
        assert.equal(dog.length, 2, dog.join('\n'));
        assert.ok(dog[1].includes(` -H Origin: ${gonderilen} `), dog[1]);
      });
    }
    sahteIle([], (d) => {
      kurulu(d, { env: ENV_ESKI });
      const s = envKos(d, { [O]: String.raw`(a|b)\.invalid|[a-z]+\.ops\.invalid` });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, /denetlenmedi \(somut origin yok\)/);
    });
  }
);

test(
  'SPI78 host env: basarida en yeni 3 .env yedegi kalir; baska adli dosyalara dokunulmaz',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const { envDosya } = kurulu(d, { env: ENV_ESKI, origin: ORIGIN_ESKI });
      const eski = ['.env.bak-11', '.env.bak-12', '.env.bak-13', '.env.bak-elle'];
      eski.forEach((f, i) => {
        const p = path.join(hysDir(d), f);
        fs.writeFileSync(p, 'x');
        const t = new Date(Date.now() - (10 - i) * 60 * 1000);
        fs.utimesSync(p, t, t);
      });
      const s = envKos(d, { [O]: ORIGIN });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, /eski \.env yedeklerinden 1 silindi \(son 3 kalir\)/);
      assert.deepEqual(
        fs
          .readdirSync(hysDir(d))
          .filter((f) => f.startsWith('.env.bak-'))
          .sort(),
        [`.env.bak-${JOB}`, '.env.bak-12', '.env.bak-13', '.env.bak-elle'].sort()
      );
      assert.ok(fs.existsSync(envDosya));
    });
  }
);

// -- Esitleme: kalem op 'upgrade' (2026-12-04, Portal SPA Uygulamalari 'Esitle') ------------------------------------
// Kurulu uygulamayi kalem surumune (OpenShift'teki surum) getirir: nginx_unzip.sh canli dizini <app>_<job>'a tasir,
// adim duserse nginx_rollback.sh ONCEKI surume doner (uygulama SILINMEZ, nginx_delete.sh cagrilmaz); sunucu conf'u
// (nginx_rollback.sh geri almaz) ve application.json bu kosunun yedeklerinden geri konur.

const ESKI = '0.7.9-60-prod';
const ESKI_APPJSON = '{"apiUrl": "https://eski.invalid"}\n';

/** Kurulu eski surum: uygulama dizini (.version ESKI), iki conf, paket dizini (eski application.json, hedef zip yok). */
function eskiKurulu(d, ek = {}) {
  const k = kurulu(d, { surum: ESKI, zip: false, ...ek });
  fs.writeFileSync(path.join(hysDir(d), 'application.json'), ESKI_APPJSON);
  // Isaret: sahte configuration conf'lari bu satir olmadan yeniden uretir; geri alma isareti geri getirmeli.
  fs.appendFileSync(k.sconf, '# eski sunucu conf\n');
  fs.appendFileSync(k.aconf, '# eski uygulama conf\n');
  return k;
}
const upKos = (d, ek = {}) => hostKos(d, { SPI_ITEM_OP: 'upgrade', ...ek });
/** Esitleme sirasinda yalniz gercek betigin yazdigi yedek adlari (kalinti denetimi). */
const yedekAdlari = (d) => [
  ...fs.readdirSync(path.join(d.apps, NS)).filter((f) => f !== APP),
  ...fs.readdirSync(d.conf).filter((f) => f.includes(`_${JOB}`) || f.endsWith('.spi-restore')),
  ...fs
    .readdirSync(path.join(d.conf, 'application-confs'))
    .filter((f) => f.includes(`_${JOB}`) || f.endsWith('.spi-restore')),
  ...fs.readdirSync(hysDir(d)).filter((f) => f.startsWith('.'))
];

test('SPI79 playbook: kalem op kapisi, betige SPI_ITEM_OP, sonucta op; spi_op kapisi degismedi', () => {
  const kapi = gorev('Item operation format');
  for (const b of [
    "item.op is not defined or (item.op is string and item.op in ['install', 'upgrade'])",
    "(item.op | default('install')) == 'install' or (spi_op | default('install')) == 'install'",
    "(item.op | default('install')) == 'install' or (item.env | default({}) | length) == 0"
  ]) {
    assert.ok(kapi.includes(b), `op kapisinda yok: ${b}`);
  }
  assert.match(
    plays()[0],
    /"Item env format"[\s\S]*"Item operation format"[\s\S]*"Item ids are unique"[\s\S]*add_host/,
    'op kapisi yerinde degil (add_host kapilardan sonra)'
  );
  assert.match(
    gorev('Required inputs'),
    /\(spi_op \| default\('install'\)\) in \['install', 'env'\]/,
    "spi_op 'upgrade' almamali (op kalem alanidir)"
  );
  assert.match(gorev('Jobs per nginx host'), /'op': item\.0\.op \| default\('install'\)/);
  const kos = gorev('Run the host script per item');
  assert.match(kos, /SPI_ITEM_OP: "\{\{ item\.op \}\}"/);
  assert.match(kos, /SPI_OP: "\{\{ hostvars\['localhost'\]\.spi_op \| default\('install'\) \}\}"/);
  assert.match(gorev('Result per item'), /'op': item\.op \| default\('install'\),/);
  const sonuc = gorev('Host results');
  assert.match(sonuc, /esitleme yarim kalmis olabilir: nginx_rollback\.sh prod /);
  assert.match(sonuc, /if item\.op == 'upgrade'/);
  assert.match(
    sonuc,
    /kurulum yarim kalmis olabilir: nginx_delete\.sh /,
    'ilk kurulum mesaji kalmali'
  );
  assert.match(
    gorev('Clean run summary (no command, environment or address)'),
    /'op': item\.item\.op/
  );
});

// 'Item operation format' kosullari duz jinja2 ile (SPI62 kalibi; ChainableUndefined).
const OP_HARNESS = [
  'import json, sys, yaml, jinja2',
  'pb = yaml.safe_load(open(sys.argv[1], encoding="utf-8"))',
  'play = pb[0]',
  'task = next(t for t in play["tasks"] + [b for x in play["tasks"] for b in x.get("block", [])] if t.get("name") == "Item operation format")',
  'that = task["ansible.builtin.assert"]["that"]',
  'env = jinja2.Environment(undefined=jinja2.ChainableUndefined)',
  'out = {}',
  'for ad, durum in json.loads(sys.stdin.read()).items():',
  '    ctx = dict(play["vars"])',
  '    ctx["item"] = {k: v for k, v in durum.items() if k != "spi_op"}',
  '    if "spi_op" in durum: ctx["spi_op"] = durum["spi_op"]',
  '    sonuc = []',
  '    for kosul in that:',
  '        try:',
  '            sonuc.append(env.from_string("{% if " + kosul + " %}1{% else %}0{% endif %}").render(**ctx))',
  '        except Exception as e:',
  '            sonuc.append("hata: " + type(e).__name__)',
  '    out[ad] = sonuc',
  'print(json.dumps({"that": that, "out": out}))',
  ''
].join('\n');

test('SPI80 op girdi kapisi Python + Jinja: install / upgrade gecer; bilinmeyen op, env kipinde upgrade, envli upgrade gecmez', () => {
  const py = pythonBul();
  assert.ok(
    py,
    'SPI80 KOR: python3 + jinja2 + PyYAML bulunamadi (PORTAL_TEST_PYTHON ile gosterin)'
  );
  const gecer = {
    opYok: {},
    install: { op: 'install' },
    upgrade: { op: 'upgrade' },
    upgradeAcikInstall: { op: 'upgrade', spi_op: 'install' },
    envKipiInstallKalemi: { spi_op: 'env', env: { [O]: '*' } },
    upgradeBosEnv: { op: 'upgrade', env: {} }
  };
  const gecmez = {
    bilinmeyen: { op: 'sil' },
    buyukHarf: { op: 'UPGRADE' },
    liste: { op: ['upgrade'] },
    envKipindeUpgrade: { op: 'upgrade', spi_op: 'env' },
    envliUpgrade: { op: 'upgrade', env: { [O]: '*' } }
  };
  const r = spawnSync(py.komut, [...py.on, '-c', OP_HARNESS, PLAYBOOK], {
    input: JSON.stringify({ ...gecer, ...gecmez }),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' }
  });
  assert.equal(r.status, 0, r.stderr);
  const { that, out } = JSON.parse(r.stdout);
  assert.equal(that.length, 3);
  for (const ad of Object.keys(gecer)) {
    assert.deepEqual(out[ad], ['1', '1', '1'], `gecerli kalem reddedildi: ${ad} ${out[ad]}`);
  }
  for (const ad of Object.keys(gecmez)) {
    assert.ok(
      out[ad].some((x) => x !== '1'),
      `kapidan gecti: ${ad}`
    );
  }
});

test(
  'SPI81 host upgrade plan: PLAN_OK kurulu -> hedef, hicbir sey yazmaz, deployment betigi cagrilmaz',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const { app, sconf, aconf } = eskiKurulu(d);
      const once = [okunur(sconf), okunur(aconf), fs.readdirSync(hysDir(d)).sort()];
      const s = upKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.equal(s.step, 'check');
      assert.equal(
        s.message,
        `esitlenebilir: kurulu ${ESKI} -> ${VER}, paket erisilebilir (1 MB), application.json 1. config adresinden alindi (JSON nesnesi)`
      );
      assert.deepEqual(nginxCagrilari(s.calls), []);
      assert.equal(headCagrisi(s.calls).length, 1);
      assert.equal(indirmeCagrisi(s.calls).length, 0, 'plan paket indirdi');
      assert.deepEqual([okunur(sconf), okunur(aconf), fs.readdirSync(hysDir(d)).sort()], once);
      assert.equal(okunur(path.join(hysDir(d), 'application.json')), ESKI_APPJSON);
      assert.equal(okunur(path.join(app, '.version')), `${ESKI}\n`);
      assert.deepEqual(yedekAdlari(d), [], 'plan yedek / gecici dosya birakti');
    })
);

test(
  'SPI82 host upgrade: hedef surum dizinde varsa indirilmez (unzip -t ile denetlenir); bozuksa FAIL check',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      eskiKurulu(d, { zip: true });
      const s = upKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.match(s.message, /, paket dizinde var, /);
      assert.equal(headCagrisi(s.calls).length, 0, 'dizindeki paket icin HEAD yapildi');
      assert.ok(s.calls.some((c) => c.startsWith('unzip -tq ')));
    });
    sahteIle([], (d) => {
      eskiKurulu(d, { zip: true });
      const s = upKos(d, { SPI_MODE: 'plan', FAKE_UNZIP_T_RC: '2' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'check');
      assert.match(s.message, /paket dizindeki .*\.zip bozuk \(unzip -t basarisiz\)/);
    });
  }
);

test(
  'SPI83 host upgrade apply: OK; betik sirasi ve 7 arguman; application.json /config icerigi; geri alma yok',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const { app } = eskiKurulu(d);
      const s = upKos(d);
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.equal(s.step, 'cleanup');
      assert.equal(s.r.status, 0);
      assert.equal(
        s.message,
        `esitlendi: ${ESKI} -> ${VER}, application.json 1. config adresinden, / ve /config 200`
      );
      const sira = [
        'pre_deployment',
        'unzip',
        'configuration',
        'syntax_check',
        'reload',
        'cleanup_backup'
      ];
      assert.deepEqual(
        nginxCagrilari(s.calls),
        sira.map((b) => `nginx_${b}.sh 7 prod ${NS} ${APP} ${VER} portal / ${JOB}`)
      );
      assert.equal(okunur(path.join(app, '.version')), `${VER}\n`);
      assert.equal(okunur(path.join(hysDir(d), 'application.json')), APPJSON);
      assert.equal(okunur(path.join(hysDir(d), `${VER}.zip`)), 'PKfake');
      assert.ok(
        fs.existsSync(path.join(d.apps, NS, `${APP}_${JOB}`)),
        'unzip yedegi (eski surum) yok'
      );
      assert.ok(
        !fs.readdirSync(hysDir(d)).some((f) => f.startsWith('.')),
        'gecici / yedek application.json kaldi'
      );
      assert.equal(dogrulamaCagrisi(s.calls).length, 2);
    })
);

test(
  'SPI84 host upgrade: reload sonrasi dogrulama duserse nginx_rollback.sh ile ONCEKI surume doner (GERI_ALINDI); silme yok',
  { skip: SKIP },
  () =>
    sahteIle([], (d) => {
      const { app, sconf, aconf } = eskiKurulu(d);
      const confOnce = [okunur(sconf), okunur(aconf)];
      const s = upKos(d, { FAKE_VERIFY_CODE: '404' });
      assert.equal(s.status, 'GERI_ALINDI', s.r.stdout);
      assert.equal(s.step, 'verify');
      assert.equal(s.r.status, 1);
      assert.match(
        s.message,
        /^\/ HTTP 404 \(beklenen 200, 0 sn denendi\); geri alindi: onceki surum 0\.7\.9-60-prod \(/
      );
      assert.match(s.message, /nginx_rollback\.sh rc=0/);
      assert.match(s.message, /reload rc=/);
      const n = nginxCagrilari(s.calls);
      const arg = `7 prod ${NS} ${APP} ${VER} portal / ${JOB}`;
      assert.deepEqual(n.slice(-3), [
        `nginx_rollback.sh ${arg}`,
        `nginx_syntax_check.sh ${arg}`,
        `nginx_reload.sh ${arg}`
      ]);
      assert.ok(!n.some((c) => c.startsWith('nginx_delete')), 'esitlemede uygulama silinmemeli');
      assert.equal(okunur(path.join(app, '.version')), `${ESKI}\n`, 'onceki surume donulmedi');
      assert.deepEqual([okunur(sconf), okunur(aconf)], confOnce, 'conf geri konmadi');
      assert.equal(okunur(path.join(hysDir(d), 'application.json')), ESKI_APPJSON);
      assert.ok(!fs.existsSync(path.join(hysDir(d), `${VER}.zip`)), 'indirilen paket kaldi');
      assert.deepEqual(yedekAdlari(d), [], 'yedek / gecici dosya kaldi');
    })
);

test(
  "SPI85 host upgrade: geri almanin reload'u ya da nginx_rollback.sh duserse FAIL ve elle inceleme; adimdan once dusme",
  { skip: SKIP },
  () => {
    // Sahte reload her cagride duser: paket geri doner ama geri almanin reload'u da duser -> GERI_ALINDI DENMEZ.
    sahteIle([], (d) => {
      const { app } = eskiKurulu(d);
      const s = upKos(d, { FAKE_RC_reload: '57' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'reload');
      assert.match(
        s.message,
        /^nginx_reload\.sh rc=57; geri alma BASARISIZ: nginx_rollback\.sh rc=0, .*reload rc=57/
      );
      assert.equal(okunur(path.join(app, '.version')), `${ESKI}\n`, 'paket geri donmeliydi');
    });
    sahteIle([], (d) => {
      eskiKurulu(d);
      const s = upKos(d, { FAKE_RC_configuration: '7', FAKE_RC_rollback: '55' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'configuration');
      assert.match(s.message, /geri alma BASARISIZ: nginx_rollback\.sh rc=55/);
      assert.match(
        s.message,
        new RegExp(`elle inceleyin \\(nginx_rollback\\.sh prod ${NS} ${APP} ${VER} portal / ${JOB}`)
      );
      assert.ok(
        fs.existsSync(path.join(d.conf, `${APP}-${NS}.conf_${JOB}`)),
        'BASARISIZ geri almada conf yedegi silinmemeli'
      );
    });
    // Deployment adimindan once (pre_deployment) duserse uygulama dizini degismemistir: nginx_rollback.sh cagrilmaz.
    sahteIle([], (d) => {
      eskiKurulu(d);
      const s = upKos(d, { FAKE_RC_pre_deployment: '3' });
      assert.equal(s.status, 'GERI_ALINDI', s.r.stdout);
      assert.match(s.message, /uygulama dizini degismemisti/);
      assert.ok(!nginxCagrilari(s.calls).some((c) => c.startsWith('nginx_rollback')));
      assert.equal(okunur(path.join(hysDir(d), 'application.json')), ESKI_APPJSON);
      assert.deepEqual(yedekAdlari(d), []);
    });
  }
);

test(
  'SPI86 host upgrade: hedef surumdeyse SKIP; yarim kurulum FAIL; hic kurulu degilse ilk kurulum yolu',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      kurulu(d);
      const s = upKos(d);
      assert.equal(s.status, 'SKIP', s.r.stdout);
      assert.match(s.message, /^zaten hedef surumde/);
      assert.deepEqual(s.calls, []);
    });
    for (const eksik of [['aconf'], ['hys'], ['sconf', 'aconf']]) {
      sahteIle([], (d) => {
        kurulu(d, { surum: ESKI, eksik });
        const s = upKos(d);
        assert.equal(s.status, 'FAIL', `${eksik}: ${s.r.stdout}`);
        assert.equal(s.step, 'check');
        assert.match(s.message, /^yarim kurulum \(eksik: /);
        assert.deepEqual(s.calls, [], `${eksik}: cagri yapildi`);
      });
    }
    sahteIle([], (d) => {
      const s = upKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
      assert.match(s.message, /^kurulabilir: /);
      assert.match(s.r.stdout, /== kurulu degil: ilk kurulum yolu/);
    });
    sahteIle([], (d) => {
      const s = upKos(d);
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.message, /^kuruldu: surum /);
    });
  }
);

test(
  'SPI87 host upgrade girdisi: bilinmeyen op, env kipinde upgrade, envli upgrade, eksik nginx_rollback.sh FAIL check',
  { skip: SKIP },
  () => {
    for (const [env, mesaj] of [
      [{ SPI_ITEM_OP: 'sil' }, /gecersiz kalem islemi/],
      [
        { SPI_ITEM_OP: 'upgrade', SPI_OP: 'env', SPI_ENV_KEYS: O, [`SPI_ENV_${O}`]: '*' },
        /upgrade yalniz spi_op install iken/
      ],
      [
        { SPI_ITEM_OP: 'upgrade', SPI_ENV_KEYS: O, [`SPI_ENV_${O}`]: '*' },
        /upgrade kaleminde env olamaz/
      ]
    ]) {
      sahteIle([], (d) => {
        eskiKurulu(d);
        const s = hostKos(d, env);
        assert.equal(s.status, 'FAIL', JSON.stringify(env));
        assert.equal(s.step, 'check');
        assert.match(s.message, mesaj);
        assert.deepEqual(s.calls, []);
      });
    }
    sahteIle(['rollback'], (d) => {
      eskiKurulu(d);
      const s = upKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.match(s.message, /eksik deployment betigi.*nginx_rollback\.sh/);
    });
    // Ilk kurulum (op yok) nginx_rollback.sh istemez: davranis degismedi.
    sahteIle(['rollback'], (d) => {
      const s = hostKos(d, { SPI_MODE: 'plan' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
    });
  }
);

test(
  'SPI88 host upgrade: indirme / yazim asamasinda duserse yalniz betigin yazdiklari geri alinir; deployment yok',
  { skip: SKIP },
  () => {
    sahteIle([], (d) => {
      const { app } = eskiKurulu(d);
      const s = upKos(d, { FAKE_DL_RC: '22' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'download');
      assert.deepEqual(nginxCagrilari(s.calls), []);
      assert.equal(okunur(path.join(hysDir(d), 'application.json')), ESKI_APPJSON);
      assert.equal(okunur(path.join(app, '.version')), `${ESKI}\n`);
      assert.deepEqual(yedekAdlari(d), [], 'kalinti');
    });
    sahteIle([], (d) => {
      eskiKurulu(d);
      const s = upKos(d, { FAKE_ZIP_LIST: 'main.js' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'zip_check');
      assert.match(s.message, /^paket arsiv kokunde index\.html yok/);
      assert.ok(!fs.existsSync(path.join(hysDir(d), `${VER}.zip`)));
      assert.deepEqual(yedekAdlari(d), []);
    });
  }
);

test(
  'SPI89 host upgrade kilidi: application.json / conf yedegi uygulama kilidi altinda; kilit doluysa indirilen paket silinir, FAIL check; kilit deployment adimlarindan once birakilir',
  { skip: SKIP },
  () => {
    // Sahibi yazilmamis taze kilit dizini canli sayilir (env kipiyle ayni kural): bekleme 0 -> FAIL.
    sahteIle([], (d) => {
      const { app, sconf, aconf } = eskiKurulu(d);
      const confOnce = [okunur(sconf), okunur(aconf)];
      const k = uygKilit(d);
      fs.mkdirSync(k, { recursive: true });
      const s = upKos(d, { SPI_ENV_LOCK_WAIT: '0' });
      assert.equal(s.status, 'FAIL', s.r.stdout);
      assert.equal(s.step, 'check');
      assert.match(s.message, /ayni uygulamada baska bir is suruyor/);
      assert.equal(indirmeCagrisi(s.calls).length, 1, 'kilitten once paket indirilmeli');
      assert.deepEqual(nginxCagrilari(s.calls), []);
      assert.ok(!fs.existsSync(path.join(hysDir(d), `${VER}.zip`)), 'indirilen paket kaldi');
      assert.equal(okunur(path.join(hysDir(d), 'application.json')), ESKI_APPJSON);
      assert.deepEqual([okunur(sconf), okunur(aconf)], confOnce);
      assert.equal(okunur(path.join(app, '.version')), `${ESKI}\n`);
      assert.deepEqual(yedekAdlari(d), [], 'kalinti');
      assert.ok(fs.existsSync(k), 'baskasinin kilidi silindi');
    });
    // Kilit alinir ve deployment adimlarindan once birakilir: unzip / rollback kilidi kendileri alir.
    sahteIle([], (d) => {
      eskiKurulu(d);
      const s = upKos(d, { FAKE_LOCK_PROBE: posixYol(uygKilit(d)) });
      assert.equal(s.status, 'OK', s.r.stdout);
      assert.match(s.r.stdout, new RegExp(`== kilit: uygulama kilidi alindi \\(${NS}/${APP}\\)`));
      assert.equal(okunur(`${d.calls}.lock`), 'yok\n'.repeat(6));
      kilitYok(d);
    });
    // Plan kilit almaz.
    sahteIle([], (d) => {
      eskiKurulu(d);
      fs.mkdirSync(uygKilit(d), { recursive: true });
      const s = upKos(d, { SPI_MODE: 'plan', SPI_ENV_LOCK_WAIT: '0' });
      assert.equal(s.status, 'PLAN_OK', s.r.stdout);
    });
  }
);
