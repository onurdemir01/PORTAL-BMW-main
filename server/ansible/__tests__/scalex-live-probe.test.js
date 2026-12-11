// server/ansible/__tests__/scalex-live-probe.test.js
// `state` KESFINDE CANLI REPLICA YOKLAMASI — GERCEK BETIK, SAHTE `oc`.
//
// `discover_state` yalnizca durum ConfigMap'lerini listeliyordu. Portal "ConfigMap
// yok" gordugunde "biri elle geri almis OLABILIR" diye TAHMIN yuruttuyordu; oysa
// uygulama ayakta da olabilir (sorun yok), 0'da da (geri alma bilgisi kayip).
// Ayirt etmek icin canli replica sart.
//
// EN KRITIK KONTROL LP3: yoklama listesi ConfigMap LISTELEMESINI SUZMEMELI. Suzseydi
// cluster'da durdurulmus ama portalda kaydi olmayan uygulamalar (`unknown_to_portal`)
// gorunmez olur ve sapma tespitinin YARISI sessizce kaybolurdu.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const RUNNER = path.join(
  ROOT,
  'server/ansible/playbooks/bmw_portal/scalex/scalex_app/files/scalex_runner.sh'
);

/**
 * `discover_state`i SAHTE bir `oc` ile calistirir ve hem uretilen satirlari hem de
 * `oc` cagri sayisini doner. Betigin tamami oturum acma ister; buraya yalnizca
 * kesif fonksiyonlari ve bagimliliklari `awk` ile cikarilip `eval` edilir —
 * olculen sey GERCEK kod olur, kopyasi degil.
 *
 * PAKET 25: canli yoklama namespace basina TIP BASINA tek liste cagrisi yapar. `liste`:
 * { dc|deploy|sts|rollout: ['ad|spec|status|ready|ref|gitops|paused|faz', ...] };
 * `hata`: { tip: 'stderr metni' } (o tipin listesi basarisiz). `workloads` kisayolu:
 * { app: 'spec|status|ready' } -> Deployment satiri.
 */
function discoverState({
  configMaps = [],
  workloads = {},
  liste = {},
  hata = {},
  probeApps = [],
  appRaw = ''
}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-lp-'));
  try {
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    const calls = path.join(tmp, 'calls');
    fs.writeFileSync(calls, '');
    // `configMaps`: her satir `ad|app|kind|prev|phase|created_at|created_by|job`
    fs.writeFileSync(
      path.join(tmp, 'cms'),
      configMaps.join('\n') + (configMaps.length ? '\n' : '')
    );
    // `probeApps`: her satir bir uygulama adi. DOSYADAN okunuyor cunku bash cift
    // tirnak icinde `\n` YORUMLAMAZ — liste tek satira yapisip yoklama hic kosmazdi.
    fs.writeFileSync(
      path.join(tmp, 'probe'),
      probeApps.join('\n') + (probeApps.length ? '\n' : '')
    );
    const tipler = { dc: [], deploy: [], sts: [], rollout: [], ...liste };
    for (const [a, v] of Object.entries(workloads)) {
      tipler.deploy = [...tipler.deploy, `${a}|${v}|||||`];
    }
    for (const [k, satirlar] of Object.entries(tipler)) {
      fs.writeFileSync(path.join(tmp, `wl_${k}`), satirlar.map((x) => `${x}\n`).join(''));
    }
    for (const [k, metin] of Object.entries(hata)) {
      fs.writeFileSync(path.join(tmp, `wl_${k}.err`), metin);
    }
    fs.writeFileSync(
      path.join(bin, 'oc'),
      [
        '#!/bin/sh',
        'echo "$@" >> "$OC_CALLS"',
        'liste() { if [ -f "$OC_DIR/wl_$1.err" ]; then cat "$OC_DIR/wl_$1.err" >&2; exit 1; fi; cat "$OC_DIR/wl_$1"; }',
        'case "$*" in',
        '  *"auth can-i"*) echo yes ;;',
        '  *"get cm"*) cat "$OC_CMS" ;;',
        '  "get deploymentconfigs.apps.openshift.io "*) liste dc ;;',
        '  "get deployments.apps "*) liste deploy ;;',
        '  "get statefulsets.apps "*) liste sts ;;',
        '  "get rollouts.argoproj.io "*) liste rollout ;;',
        '  *) echo "" ;;',
        'esac',
        'exit 0'
      ].join('\n'),
      { mode: 0o755 }
    );
    const harness = path.join(tmp, 'h.sh');
    fs.writeFileSync(
      harness,
      [
        '#!/bin/bash',
        `NS=ns1; CLUSTER=c1; JUMP_SERVER=j1; WORKDIR="${tmp}"`,
        'STATE_CM_PREFIX="scalex-state-"; STATE_CM_PREFIX_LEGACY="chaos-scale-state-"',
        `APPS_TEXT="${appRaw}"`,
        'LIVE_PROBE_TEXT="$(cat "$OC_PROBE")"',
        'log() { printf \'%s;%s;%s;%s;%s;%s;%s\\n\' "$1" "$2" "$3" "$4" "$5" "$6" "$7"; }',
        'disc_val() { printf %s "${1:--}" | tr " " "_"; }',
        `eval "$(grep -E '^LIVE_TIPLER=' "$1")"`,
        `eval "$(awk '/^pc_full\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^kind_to_display\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^disc_app_wanted\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^live_jsonpath\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^live_red_sebebi\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^live_dizin_yukle\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^live_eslesenler\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^discover_live_probe\\(\\)/,/^}$/' "$1")"`,
        `eval "$(awk '/^discover_state\\(\\)/,/^}$/' "$1")"`,
        'discover_state'
      ].join('\n'),
      { mode: 0o755 }
    );
    const r = spawnSync('bash', [harness, RUNNER], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        OC_CALLS: calls,
        OC_CMS: path.join(tmp, 'cms'),
        OC_DIR: tmp,
        OC_PROBE: path.join(tmp, 'probe')
      }
    });
    const ocCalls = fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean);
    return { out: r.stdout || '', err: r.stderr || '', ocCalls };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const CM = 'scalex-state-app1|app1|Deployment|2|scaled_down|2026-09-17|svcac|1';

test('LP1 yoklama listesindeki her uygulama icin bir `LIVE` satiri basiliyor', () => {
  const r = discoverState({
    configMaps: [CM],
    workloads: { app1: '1|1|1', app2: '3|3|2' },
    probeApps: ['app1', 'app2']
  });
  // `namespace=` ALANI PR-E ILE EKLENDI: bir is artik birden fazla namespace
  // tarayabiliyor ve satirin hangi namespace'e ait oldugu ancak boyle bilinir
  // (`refreshDrift` satir basina namespace kullaniyor).
  assert.match(
    r.out,
    /app1;Deployment;LIVE;OK;namespace=ns1 name=app1 spec=1 status=1 ready=1 ref=- gitops=- paused=- phase=-/,
    'app1 LIVE satiri yok'
  );
  assert.match(
    r.out,
    /app2;Deployment;LIVE;OK;namespace=ns1 name=app2 spec=3 status=3 ready=2 ref=- gitops=- paused=- phase=-/,
    'app2 LIVE satiri yok'
  );
});

test('LP2 namespace`te OLMAYAN uygulama `workload_absent` ile raporlaniyor', () => {
  // "Bakamadim" ile "yok" karistirilmamali — ikincisi de bir CEVAP.
  const r = discoverState({ configMaps: [CM], workloads: {}, probeApps: ['silinmis-app'] });
  assert.match(
    r.out,
    /silinmis-app;-;LIVE;INFO;namespace=ns1 workload_absent=yes/,
    'yok olan uygulama raporlanmadi'
  );
});

// LP3 — EN KRITIK. Yoklama listesi ConfigMap LISTELEMESINI SUZMEMELI.
test('LP3 yoklama listesi ConfigMap listelemesini SUZMUYOR', () => {
  const r = discoverState({
    configMaps: [CM, 'scalex-state-yabanci|yabanci|Deployment|4|scaled_down|-|baskasi|2'],
    workloads: { app1: '0|0|0' },
    probeApps: ['app1'] // yabanci BU LISTEDE YOK
  });
  assert.match(
    r.out,
    /yabanci;Deployment;STATE;OK/,
    'portalda kaydi olmayan durdurma GORUNMEZ oldu — sapma tespitinin yarisi kayip'
  );
});

test('LP4 yoklama listesi BOSSA hic `LIVE` satiri basilmiyor (ek `oc` maliyeti yok)', () => {
  const r = discoverState({ configMaps: [CM], workloads: { app1: '1|1|1' }, probeApps: [] });
  assert.doesNotMatch(r.out, /;LIVE;/, 'liste bos ama yoklama kosmus');
  // ConfigMap listeleme + `can-i` disinda ek cagri OLMAMALI.
  assert.equal(
    r.ocCalls.filter((c) => /^get (deploy|rollout|statefulset)/.test(c)).length,
    0,
    `bos listede ${r.ocCalls.length} oc cagrisi yapildi`
  );
});

// LP5 (paket 25): maliyet uygulama sayisindan BAGIMSIZ — namespace basina tip basina TEK liste cagrisi.
test('LP5 yoklama maliyeti sabit: namespace basina tip basina TEK liste cagrisi', () => {
  const uygulamalar = Array.from({ length: 12 }, (_, i) => `app${i}`);
  const r = discoverState({
    configMaps: [],
    workloads: Object.fromEntries(uygulamalar.map((a) => [a, '1|1|1'])),
    probeApps: uygulamalar
  });
  const probe = r.ocCalls.filter((c) =>
    /^get (deploymentconfigs|deployments|statefulsets|rollouts)\./.test(c)
  );
  assert.equal(probe.length, 4, `12 uygulama icin ${probe.length} liste cagrisi yapildi`);
  assert.ok(
    probe.every((c) => / -n ns1 /.test(c) && /jsonpath=/.test(c)),
    probe.join('\n')
  );
  assert.equal(r.out.match(/;LIVE;OK;/g)?.length, 12);
});

// LP6 — SOZLESME: portal degiskeni playbook uzerinden betige ULASIYOR mu. Betik
// dogru yazilip degisken hic gecirilmezse yoklama HIC kosmaz ve hicbir sey patlamaz.
test('LP6 `scalex_live_probe_apps` playbook`tan betige gecuriliyor', () => {
  const task = fs.readFileSync(
    path.join(
      ROOT,
      'server/ansible/playbooks/bmw_portal/scalex/scalex_app/tasks/discovery/10_discover.yml'
    ),
    'utf8'
  );
  assert.match(
    task,
    /SCALEX_LIVE_PROBE_APPS:\s*"\{\{ scalex_live_probe_apps \| default\(''\) \}\}"/,
    'playbook degiskeni betige gecirmiyor — yoklama HIC kosmaz'
  );
  const index = fs.readFileSync(path.join(ROOT, 'server/scalex/index.cjs'), 'utf8');
  assert.match(
    index,
    /scalex_live_probe_apps: liveProbe\.join\(','\)/,
    'portal listeyi gondermiyor'
  );
});

// LP7 — ZINCIRIN SON HALKASI. Mutasyon turunda `liveStates`i `refreshDrift`e HIC
// gecirmedigimde HICBIR bekci kirmizi donmedi (2026-09-17 bekci korlugu): betik
// yokluyor, ayristirici ayristiriyor, ama karar merciine ULASMIYOR — ozellik
// tamamen OLU, hicbir sey de patlamiyor. Bu deponun "var denilen ama hic
// ateslenmeyen kapi" sinifi tam olarak bu.
//
// Cagri BLOGUNU cikarip iceriginde `parsed.live`den turetilen bir `liveStates`
// oldugunu dogruluyoruz; sabit pencere yerine parantez eslestirmesi kullaniliyor
// (bkz. scalex-restore-outcome.test.js, sabit pencere olcmedigini olcer).
test('LP7 `liveStates` GERCEKTEN `refreshDrift`e geciriliyor', () => {
  // 2026-12-10: esleme ortak isleyicide (durum-tarama.cjs `durumKaydiKur`); `isle` onu refreshDrift'e verir.
  const src = fs.readFileSync(path.join(ROOT, 'server/scalex/durum-tarama.cjs'), 'utf8');
  assert.match(
    src,
    /await refreshDrift\(durumKaydiKur\(parsed\)\)/,
    '`refreshDrift` esleme ciktisiyla cagrilmiyor'
  );
  const at = src.indexOf('function durumKaydiKur(');
  assert.ok(at > 0, '`durumKaydiKur` bulunamadi');
  const open = src.indexOf('{', at);
  let depth = 0;
  let body = '';
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') {
      depth++;
    } else if (src[i] === '}' && --depth === 0) {
      body = src.slice(open, i);
      break;
    }
  }
  assert.ok(body.length > 0, 'cagri blogu ayristirilamadi');
  assert.match(body, /liveStates:/, '`liveStates` gecirilmiyor — canli yoklama OLU KOD');
  assert.match(
    body,
    /parsed\.live\b/,
    '`liveStates` `parsed.live`den turetilmiyor — betigin bastigi satirlar kullanilmiyor'
  );
  assert.match(body, /readyReplicas:/, '`readyReplicas` tasinmiyor — karar olcutu kaybolur');
});

// ── PAKET 25: TIP TASIMA, ATIL NESNE, OKUNAMAYAN TIP (2026-12-11) ───────────────
// Uretim: DeploymentConfig Argo Rollout'a tasindi; eski DC atil kaldi ya da silindi. Eski yoklama adi tek nesneye
// cozuyordu: iki tipte ayni ad `ambiguous` -> `workload_absent=yes` ("deploy yok"), tip degisimi portala hic
// ulasmiyordu, farkli adli Rollout (`workloadRef`) gorulmuyordu, okunamayan tip "yok" sayiliyordu.
const LIVE = (app, tip, ek) => new RegExp(`${app};${tip};LIVE;OK;namespace=ns1 ${ek}`);

test('LP8 ayni ad iki tipte: HER nesneye bir satir, "deploy yok" YAZILMAZ', () => {
  const r = discoverState({
    liste: { dc: ['app1|0|0||||-|'], rollout: ['app1|2|2|2||argo-app1||Healthy'] },
    probeApps: ['app1']
  });
  assert.match(r.out, LIVE('app1', 'DeploymentConfig', 'name=app1 spec=0 status=0 ready=0 ref=-'));
  assert.match(
    r.out,
    LIVE(
      'app1',
      'ArgoRollout',
      'name=app1 spec=2 status=2 ready=2 ref=- gitops=argo-app1 paused=- phase=Healthy'
    )
  );
  assert.doesNotMatch(r.out, /workload_absent|workload_unknown/, 'iki nesne "yok" sayildi');
});

test('LP9 Deployment i workloadRef ile yoneten FARKLI adli Rollout eslesir', () => {
  const r = discoverState({
    liste: { deploy: ['app1|0|0||||-|'], rollout: ['app1-rollout|3|3|3|app1|||Healthy'] },
    probeApps: ['app1']
  });
  assert.match(r.out, LIVE('app1', 'Deployment', 'name=app1 spec=0'));
  assert.match(
    r.out,
    LIVE('app1', 'ArgoRollout', 'name=app1-rollout spec=3 status=3 ready=3 ref=app1')
  );
});

test('LP10 okunamayan tip "yok" sayilmaz: namespace satiri + workload_unknown', () => {
  const r = discoverState({
    workloads: { var: '1|1|1' },
    hata: {
      rollout: 'Error from server (Forbidden): rollouts.argoproj.io is forbidden: cannot list'
    },
    probeApps: ['var', 'bilinmeyen']
  });
  assert.match(r.out, /-;-;LIVE;INFO;namespace=ns1 unreadable=rollout:forbidden/);
  assert.equal(
    r.out.match(/unreadable=/g)?.length,
    1,
    'okunamayan tip uygulama basina tekrarlandi'
  );
  assert.match(r.out, /bilinmeyen;-;LIVE;INFO;namespace=ns1 workload_unknown=yes/);
  assert.doesNotMatch(r.out, /workload_absent/, 'okunamayan tip varken "yok" dendi');
  assert.match(r.out, LIVE('var', 'Deployment', 'name=var spec=1'));
});

test('LP11 tip cluster da yoksa (CRD) bu bir CEVAPTIR: okunamadi degil, yok', () => {
  const r = discoverState({
    hata: { rollout: 'error: the server doesn\'t have a resource type "rollouts"' },
    probeApps: ['silinmis']
  });
  assert.doesNotMatch(r.out, /unreadable=/, 'CRD yoklugu yetki sorunu gibi gosterildi');
  assert.match(r.out, /silinmis;-;LIVE;INFO;namespace=ns1 workload_absent=yes/);
});

test('LP12 API 0 iken status/ready alanini yazmaz: bos = 0; spec bos = bilinmiyor', () => {
  const r = discoverState({ liste: { rollout: ['app1|||||||Paused'] }, probeApps: ['app1'] });
  assert.match(
    r.out,
    LIVE(
      'app1',
      'ArgoRollout',
      'name=app1 spec=- status=0 ready=0 ref=- gitops=- paused=- phase=Paused'
    )
  );
});

// NAMESPACE FAIL eki: yalniz KESIN cevap (NotFound) "silinmis" der; yasak ya da baska hata ayrimi yapilmaz.
function nsEki({ phase, err }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-ns-'));
  try {
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'oc'), `#!/bin/sh\necho '${err}' >&2\nexit 1\n`, {
      mode: 0o755
    });
    const h = path.join(tmp, 'h.sh');
    fs.writeFileSync(
      h,
      [
        '#!/bin/bash',
        `NS=ns1; PHASE=${phase}`,
        `eval "$(awk '/^ns_red_ek\\(\\)/,/^}$/' "$1")"`,
        'printf "[%s]" "$(ns_red_ek)"'
      ].join('\n'),
      { mode: 0o755 }
    );
    const r = spawnSync('bash', [h, RUNNER], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }
    });
    return r.stdout;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('LP13 namespace sebebi yalniz kesin cevapla; kesif disinda sorulmaz', () => {
  const yok = 'Error from server (NotFound): namespaces "ns1" not found';
  const yasak = 'Error from server (Forbidden): namespaces "ns1" is forbidden';
  assert.equal(nsEki({ phase: 'discover', err: yok }), '[ namespace=ns1 reason=not_found]');
  assert.equal(nsEki({ phase: 'discover', err: yasak }), '[ namespace=ns1 reason=forbidden]');
  assert.equal(nsEki({ phase: 'discover', err: 'baglanti koptu' }), '[ namespace=ns1]');
  assert.equal(nsEki({ phase: 'execute', err: yok }), '[]', 'islem yolunda ek oc cagrisi yapildi');
});
