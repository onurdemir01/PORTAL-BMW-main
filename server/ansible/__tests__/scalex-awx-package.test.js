// server/ansible/__tests__/scalex-awx-package.test.js
//
// `server/ansible/playbooks/bmw_portal/scalex/` altindaki AWX paketi ile PORTALIN sozlesmesini
// kilitler. Paket AWX'e ELLE kopyalaniyor; uyusmazlik aksi halde ancak URETIMDE,
// "sonuc bulunamadi" ya da "400 variables_needed_to_start" olarak ortaya cikar.
//
// Testlerin cogu DAVRANIS kosturur: gercek `scalex_runner.sh` sahte bir `oc` ile
// calistirilir ve ciktisi portalin GERCEK ayristiricisindan (`result.cjs`) gecirilir.
'use strict';
const { esnek } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const result = require('../../scalex/result.cjs');

const { SCALEX_PKG: PKG } = require('../paths.cjs');
const { sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');

const APP = path.join(PKG, 'scalex_app');
const RUNNER = path.join(APP, 'files', 'scalex_runner.sh');
const read = (p) => fs.readFileSync(p, 'utf8');

const LAUNCH = read(path.join(__dirname, '..', '..', 'scalex', 'launch.cjs'));
const SCALEX_INDEX = read(path.join(__dirname, '..', '..', 'scalex', 'index.cjs'));

// ── SURVEY ↔ PORTAL EXTRA_VARS ──────────────────────────────────────────────

function survey(name) {
  return JSON.parse(read(path.join(PKG, 'awx', name)));
}

// Portalin `buildRunExtraVars` ile gonderdigi anahtarlar (H1 bekcisi ayni bloku
// kilitliyor; burada okuyoruz ki iki test birbirinden BAGIMSIZ kalsin).
function portalRunKeys() {
  const i = LAUNCH.indexOf('return {', LAUNCH.indexOf('async function buildRunExtraVars'));
  const block = LAUNCH.slice(i, LAUNCH.indexOf('\n}', i));
  const keys = new Set([...block.matchAll(/^\s{4}([a-z_]+):/gm)].map((m) => m[1]));
  // Kosullu gonderilenler yayilma (`...`) icinde oldugu icin girintileri farkli.
  for (const m of block.matchAll(/\{\s*([a-z_]+):/g)) {
    keys.add(m[1]);
  }
  return keys;
}

test("S1 HICBIR survey sorusu zorunlu DEGIL (zorunlu soru portalin launch'ini 400 ile duserir)", () => {
  // AWX, `survey_enabled: true` iken API launch'inda zorunlu survey sorularini
  // dogrular ve eksik olan icin `400 variables_needed_to_start` doner. Uretimdeki
  // eski survey'de 14 sorunun 13'u zorunluydu ve uygulama alani `oc_app` adiyla
  // tanimliydi — portal `oc_app` GONDERMIYOR. Yani o survey aynen acilsaydi
  // portalin HER launch'i reddedilirdi.
  for (const f of ['scalex_run.survey.json', 'scalex_discovery.survey.json']) {
    for (const q of survey(f).spec) {
      assert.equal(
        q.required,
        false,
        `${f}: "${q.variable}" zorunlu — portalin API launch'i 400 alir`
      );
    }
  }
});

test('S2 survey degisken adlari portalin GONDERDIGI adlarla birebir', () => {
  const portal = portalRunKeys();
  const vars = survey('scalex_run.survey.json').spec.map((q) => q.variable);

  // `oc_app` TUZAGI: uretimdeki survey uygulama alanini bu adla tanimliyordu,
  // portal ise `target_app_names` gonderiyor.
  assert.ok(
    !vars.includes('oc_app'),
    'survey hala `oc_app` kullaniyor — portal `target_app_names` gonderiyor'
  );
  assert.ok(vars.includes('target_app_names'), 'survey `target_app_names` sorusunu tasimali');

  // Survey'deki her degisken portalin gonderdigi bir anahtar olmali; olmayan bir ad
  // elle calistirmada playbook'un okumadigi bir alan yaratirdi.
  const bilinmeyen = vars.filter((v) => !portal.has(v));
  assert.deepEqual(
    bilinmeyen,
    [],
    `survey'de portalin gondermedigi degisken(ler) var: ${bilinmeyen.join(', ')}`
  );
});

test("S3 portalin SKALER anahtarlarinin hepsi survey'de (elle calistirma bozulmasin)", () => {
  // Dict/list tasiyanlar survey'e KONULAMAZ (AWX survey tipleri skaler); onlar
  // "Prompt on launch > Variables" ile gelir. Gerisi survey'de olmali, yoksa
  // AWX arayuzunden elle calistiran kisi o alani hic giremez.
  const YAPISAL = new Set([
    'scalex_clusters_override',
    'scalex_target_clusters',
    // Cluster basina workload-kind haritasi (dict); AWX survey skaler alir,
    // bu anahtar "Prompt on launch > Variables" ile API govdesinden gelir.
    'cluster_workload_kinds',
    // Cluster basina UYGULAMA listesi (dict) — hedef bazli secim. Ayni gerekce:
    // dict, survey'e konulamaz. Elle calistirmada gonderilmez ve playbook
    // `target_app_names`e (tam carpim) duser — yani elle calistirma BOZULMAZ.
    'scalex_cluster_apps'
  ]);
  const vars = new Set(survey('scalex_run.survey.json').spec.map((q) => q.variable));
  const eksik = [...portalRunKeys()].filter((k) => !YAPISAL.has(k) && !vars.has(k));
  assert.deepEqual(eksik.sort(), [], `portal gonderiyor ama survey'de yok: ${eksik.join(', ')}`);
});

test('S4 kosullu alanlarin VARSAYILANI YOK (AWX gonderilmeyen alana varsayilan enjekte eder)', () => {
  // `target_replicas`, `hpa_pin`, `mail_cc` portal tarafindan YALNIZCA belirli
  // durumlarda gonderilir. Bir varsayilan tanimlanirsa AWX onu diger tum
  // calistirmalara da enjekte eder: or. `hpa_pin: true` varsayilani, kullanici
  // hic istemedigi halde HER islemde HPA'ya dokunulmasi demek olurdu.
  const spec = Object.fromEntries(
    survey('scalex_run.survey.json').spec.map((q) => [q.variable, q])
  );
  for (const v of ['target_replicas', 'hpa_pin', 'mail_cc']) {
    assert.ok(spec[v], `${v} survey'de yok`);
    assert.equal(spec[v].default, '', `${v} varsayilani "${spec[v].default}" — bos olmali`);
  }
});

// KATALOGDAN beslenen alanlar: degerleri `ocp_cluster_index` tablosundan, yani ADMIN
// EKRANINDAN gelir. Bunlar coktan secmeli OLAMAZ — AWX secim uyeligini dogrular ve
// katalogda yeni bir deger tanimlandiginda survey guncellenene kadar portalin HER
// launch'i 400 ile reddedilir. 2026-09-01'de tam olarak bu yasandi: `digital_assets_wyden`,
// `digital_assets_metaco` ve `ark-ai` gercek tenant'lardi ama survey listesinde yoklardi.
const KATALOGDAN_GELEN = ['target_cluster_name', 'target_platform', 'target_environment'];

test('S5 katalogdan beslenen alanlar SERBEST METIN (coktan secmeli liste bayatlar)', () => {
  for (const f of ['scalex_run.survey.json', 'scalex_discovery.survey.json']) {
    for (const v of KATALOGDAN_GELEN) {
      const q = survey(f).spec.find((x) => x.variable === v);
      assert.ok(q, `${f}: ${v} yok`);
      assert.equal(
        q.type,
        'text',
        `${f}: ${v} coktan secmeli — katalogda yeni bir deger tanimlandiginda portal 400 alir`
      );
    }
  }
});

test('S5b playbook da sabit platform/ortam beyaz listesi TASIMAMALI', () => {
  // Ikinci bir dogruluk kaynagi. Gercek dogrulama katalog uyeligiyle yapilir
  // (02_select_targets.yml); sabit liste yalnizca bayatlar ve isi dusurur.
  for (const f of ['tasks/01_prepare.yml', 'tasks/discovery/01_prepare.yml']) {
    const src = read(path.join(APP, f));
    assert.doesNotMatch(
      src,
      esnek(/oc_platform in \[/),
      `${f}: sabit platform beyaz listesi geri gelmis`
    );
    assert.doesNotMatch(
      src,
      esnek(/oc_environment in \[/),
      `${f}: sabit ortam beyaz listesi geri gelmis`
    );
    // Bicim kontrolu KALMALI — deger `oc` komut satirina gidiyor.
    assert.match(src, /oc_platform is match/, `${f}: platform bicim kontrolu kaybolmus`);
    assert.match(src, /oc_environment is match/, `${f}: ortam bicim kontrolu kaybolmus`);
  }
  // Katalog uyeligi gercekten dogrulaniyor mu?
  const sel = read(path.join(APP, 'tasks', '02_select_targets.yml'));
  assert.match(sel, /platform \| default\(''\) == oc_platform/, 'katalog platform kontrolu yok');
  assert.match(
    sel,
    /oc_environment in \(scalex_clusters\[item\]\.environments/,
    'katalog ortam kontrolu yok'
  );
});

test('S7 `integer` survey sorusuna portal STRING gondermemeli', () => {
  // AWX survey tipini DOGRULAR: `integer` bir soruya string gonderildiginde launch
  // `400: Value 2 for 'target_replicas' expected to be an integer.` ile reddedilir —
  // yani `Olcekle` islemi hic calismiyordu (2026-09-01 uretim tespiti).
  const intVars = survey('scalex_run.survey.json')
    .spec.filter((q) => q.type === 'integer')
    .map((q) => q.variable);
  assert.ok(
    intVars.includes('target_replicas'),
    'target_replicas artik integer degil — test kendi olctugu seyi kaybetti'
  );

  const i = LAUNCH.indexOf('return {', LAUNCH.indexOf('async function buildRunExtraVars'));
  const block = LAUNCH.slice(i, LAUNCH.indexOf('\n}', i));
  for (const v of intVars) {
    assert.doesNotMatch(
      block,
      new RegExp(`${v}:\\s*String\\(`),
      `${v} String() ile gonderiliyor ama survey tipi integer — AWX launch'i 400 ile duserir`
    );
    assert.match(block, new RegExp(`${v}:\\s*Number\\(`), `${v} sayi olarak gonderilmiyor`);
  }
});

test("S6 kesif survey'i portalin `/discover` anahtarlariyla uyumlu", () => {
  const vars = new Set(survey('scalex_discovery.survey.json').spec.map((q) => q.variable));
  const i = SCALEX_INDEX.indexOf('const extraVars = {');
  // YORUMLAR ELENIR. Desen `([a-z_]+):` bir anahtar ariyor ama yorum metnindeki
  // her "kelime:" de eslesiyordu — Turkce bir aciklama satirindaki "gecilmez:"
  // yuzunden bekci "survey'de eksik: gecilmez" diye KIRMIZI dondu. Ayni korluk
  // ters yonde de calisir: bir yorum, gercekten eksik bir anahtari MASKELEYEBILIR.
  // (bkz. bekci-korlugu-desenleri #1 — "bekci kendi aciklamasiyla eslesir")
  const block = SCALEX_INDEX.slice(i, SCALEX_INDEX.indexOf('};', i))
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');
  // DICT/LIST TASIYANLAR SURVEY'E KONULAMAZ (AWX survey tipleri skaler); onlar
  // "Prompt on launch > Variables" ile API govdesinden gelir. Emsal: S3'teki
  // ayni ayrim (`scalex_cluster_apps`).
  const YAPISAL = new Set([
    'scalex_clusters_override',
    'scalex_target_clusters',
    // Cluster basina yetenek onbellegi (dict). Elle calistirmada gonderilmez ve
    // playbook `scalex_extra_kinds`e duser — yani elle calistirma BOZULMAZ.
    'scalex_cluster_kinds',
    // Ek namespace'ler (LIST). Ayni gerekce: AWX survey tipleri SKALER.
    // Elle calistirmada gonderilmez ve playbook `target_namespace`e duser —
    // yani elle calistirma tek namespace tarar, BOZULMAZ.
    'scalex_target_namespaces'
  ]);
  // YALNIZ PORTALIN DOLDURDUGU SKALERLER. Ankete konmaz: deger kullanicidan degil portalin
  // kendi kaydindan gelir ve "Prompt on launch > Variables" ile gider (portal bu ayar
  // kapaliyken isi ZATEN baslatmiyor). Muafiyet KANITA bagli: playbook degiskeni
  // `default('')` ile okumali — elle calistirmada (degisken yok) is bozulmamali.
  //
  // `scalex_live_probe_apps` bu listeye 2026-10-14'te girdi. Anahtar yeni DEGIL; eskiden
  // bir ic fonksiyonun icinde uretiliyordu ve bu bekci onu HIC GORMUYORDU (sozluk
  // metninde gecmiyordu). `/discover` okumalari paralellesince sozluge tasindi.
  const YALNIZ_PORTAL = new Set(['scalex_live_probe_apps']);
  const kesifGorevleri = [
    '10_discover.yml',
    '10_discover_batch.yml',
    '10_discover_parallel.yml'
  ].map((f) => read(path.join(APP, 'tasks', 'discovery', f)));
  for (const k of YALNIZ_PORTAL) {
    assert.ok(block.includes(`${k}:`), `${k} artik gonderilmiyor — muafiyet listesinde olu satir`);
    for (const [n, metin] of kesifGorevleri.entries()) {
      assert.match(
        metin,
        new RegExp(`\\{\\{ ${k} \\| default\\(''\\) \\}\\}`),
        `${k}: kesif gorevi #${n} degiskeni varsayilansiz okuyor — elle calistirma duser`
      );
    }
  }
  for (const k of [...block.matchAll(/([a-z_]+):/g)].map((m) => m[1])) {
    if (
      YAPISAL.has(k) ||
      YALNIZ_PORTAL.has(k) ||
      k === 'hosts' ||
      k === 'meta' ||
      k === 'env' ||
      k === 'tenant' ||
      k === 'clusters'
    ) {
      continue;
    }
    assert.ok(vars.has(k), `kesif survey'inde eksik: ${k}`);
  }
});

// ── PLAYBOOK ↔ PORTAL ARTIFACT SOZLESMESI ───────────────────────────────────

test('P1 iki playbook da `set_stats` ile SOZLESMEDEKI anahtari yayinliyor', () => {
  const run = read(path.join(APP, 'tasks', '25_publish_result.yml'));
  const disc = read(path.join(APP, 'tasks', 'discovery', '25_publish_result.yml'));
  assert.match(run, /set_stats/, 'mutasyon sonucu set_stats ile yayinlanmiyor');
  assert.match(run, /scalex_result:/, 'anahtar `scalex_result` degil — portal sonucu OKUYAMAZ');
  assert.match(run, /per_host: false/, 'set_stats tek yazardan yayinlanmali');
  assert.match(disc, /scalex_discovery_result:/, 'kesif anahtari `scalex_discovery_result` degil');
  assert.match(disc, /per_host: false/, 'kesif set_stats tek yazardan yayinlanmali');
});

test('P2 portalin OKUDUGU her ust seviye alan yayinlaniyor', () => {
  // `result.cjs` bu alanlari okuyor; biri yayinlanmazsa ekranda sessizce bos/0
  // gorunur — is yesil donse bile kullanici yanlis bilgiye bakar.
  const run = read(path.join(APP, 'tasks', '25_publish_result.yml'));
  for (const f of [
    'overall_status',
    'stage',
    'mode',
    'action',
    'namespace',
    'platform',
    'environment',
    'catalog_source',
    'cluster_mode',
    'clusters',
    'apps',
    'target_replicas',
    'strict_blocked',
    'counts',
    'targets',
    'targets_truncated',
    'targets_total',
    'rows',
    'rows_truncated',
    'rows_total',
    'validation_error',
    'failed_task',
    'job_id'
  ]) {
    assert.match(run, new RegExp(`^\\s+${f}:`, 'm'), `scalex_result.${f} yayinlanmiyor`);
  }
  for (const c of [
    'planned',
    'ok',
    'warn',
    'fail',
    'precheck_fail',
    'verify_ok',
    'verify_fail',
    'blocked',
    'hpa_seen'
  ]) {
    assert.match(run, new RegExp(`^\\s+${c}:`, 'm'), `scalex_result.counts.${c} yayinlanmiyor`);
  }

  const disc = read(path.join(APP, 'tasks', 'discovery', '25_publish_result.yml'));
  for (const f of [
    'overall_status',
    'mode',
    'namespace',
    'platform',
    'environment',
    'catalog_source',
    'clusters',
    'failed_clusters',
    'counts',
    'items'
  ]) {
    assert.match(disc, new RegExp(`^\\s+${f}:`, 'm'), `scalex_discovery_result.${f} yayinlanmiyor`);
  }
});

test('P3 girdi dogrulamasi dustugunde de sonuc yayinlaniyor (rescue yolu)', () => {
  // Eskiden `01_prepare.yml`deki bir assert dustugunde playbook `set_stats`a HIC
  // ulasmiyordu ve portal "sonuc bulunamadi" diyordu — kullanici neyin yanlis
  // oldugunu yalnizca AWX arayuzunden ogrenebiliyordu.
  for (const [pb, tasks] of [
    ['main.yml', '26_publish_validation.yml'],
    ['discovery.yml', 'discovery/26_publish_validation.yml']
  ]) {
    const src = read(path.join(APP, pb));
    assert.match(src, /rescue:/, `${pb}: rescue dali yok`);
    assert.match(src, new RegExp(tasks.replace('/', '\\/')), `${pb}: dogrulama yayini cagrilmiyor`);
  }
  const v = read(path.join(APP, 'tasks', '26_publish_validation.yml'));
  assert.match(v, /stage: "validation"/, 'validation asamasi bildirilmiyor');
  assert.match(v, /validation_error:/, 'hata metni yayinlanmiyor');
  assert.match(v, /failed_task:/, 'dusen gorev adi yayinlanmiyor');
});

test('P4 katalogda PORTAL kazaniyor, dosya yedek — ve hangisi oldugu raporlaniyor', () => {
  for (const p of [
    path.join(APP, 'tasks', '01_prepare.yml'),
    path.join(APP, 'tasks', 'discovery', '01_prepare.yml')
  ]) {
    const src = read(p);
    assert.match(
      src,
      /scalex_clusters_override/,
      `${p}: portalin gonderdigi katalog HIC okunmuyor — is her zaman dosyaya duser`
    );
    assert.match(
      src,
      /catalog_source:/,
      `${p}: hangi katalogun kullanildigi raporlanmiyor (portal bunu uyari icin okuyor)`
    );
  }
});

test('P4c cluster tip haritasindaki KASITLI bos deger duz haritaya DUSMEZ', () => {
  // `buildClusterWorkloadKindMap`, bir cluster'da ayni ad iki farkli tipteyse o
  // cluster'i KASITLI olarak '' yapar: "bu cluster icin `auto` taramasina dus".
  // Jinja'nin BOOLEAN default'u (`default(x, true)`) falsy degerleri de x'e
  // dusurdugu icin bu kasitli '' tam da ezmek istedigi duz `workload_kinds`
  // haritasina geri duserdi ve belirsiz cluster YANLIS tiple islenirdi.
  // Yalnizca anahtar YOKSA (undefined) geriye dusulmeli.
  const phase = read(path.join(APP, 'tasks', '10_run_phase.yml'));
  const line = phase.split('\n').find((l) => /^\s*WORKLOAD_KINDS:/.test(l));
  assert.ok(line, 'WORKLOAD_KINDS satiri bulunamadi');
  assert.match(
    line,
    /cluster_workload_kinds_effective\[scalex_target\.cluster\]/,
    'cluster basina harita okunmuyor'
  );
  assert.ok(
    !/default\(\s*workload_kinds_effective\s*,\s*true\s*\)/.test(line),
    'BOOLEAN default kullanilmis — kasitli bos deger duz haritaya duser, ' +
      'belirsiz cluster yanlis tiple islenir'
  );
});

test('P4b HPA sabitleme TEK kaynaktan okunur ve varsayilani KAPALI', () => {
  // Ayni karar icin iki kaynak (ham `hpa_pin` + normalize `hpa_pin_effective`)
  // tutmak, birinin degisip digerinin sessizce eskimesi demekti.
  const phase = read(path.join(APP, 'tasks', '10_run_phase.yml'));
  assert.match(
    phase,
    /HPA_PIN: "\{\{ hpa_pin_effective/,
    "runner ham `hpa_pin` okuyor — 01_prepare.yml'in normalize ettigi deger kullanilmali"
  );
  const prep = read(path.join(APP, 'tasks', '01_prepare.yml'));
  assert.match(
    prep,
    /hpa_pin_effective: "\{\{ hpa_pin \| default\(false\)/,
    "hpa_pin varsayilani KAPALI olmali — HPA'ya dokunmak bu otomasyonun ilkesinin tersi"
  );

  // Betik tarafi da AYRICA uygular (AWX\'ten elle calistirmada portal yok).
  const runner = read(RUNNER);
  assert.match(runner, /HPA_PIN="\$\{HPA_PIN:-false\}"/, 'betikte varsayilan kapali degil');
  assert.match(
    runner,
    /\[ "\$ACTION" != "stop" \] \|\| return 1/,
    '`stop` isleminde HPA sabitleme engellenmiyor'
  );
});

test('P5 durum kaydi yeni onekle yazilir ama ESKI onek OKUNMAYA devam eder', () => {
  const src = read(RUNNER);
  assert.match(src, /STATE_CM_PREFIX="scalex-state-"/, 'yeni onek tanimli degil');
  assert.match(
    src,
    /STATE_CM_PREFIX_LEGACY="chaos-scale-state-"/,
    'eski onek okunmuyor — bugun durdurulmus uygulamalar GERI ALINAMAZ hale gelir'
  );
});

// ── DAVRANIS: GERCEK BETIK, SAHTE `oc`, GERCEK AYRISTIRICI ──────────────────

// Betigin kullandigi `oc` alt kumesini taklit eden sahte istemci. Kesif fazi
// hicbir mutasyon yapmadigi icin bu tumuyle guvenli.
//
// ── USTKUME SATIRI (14 ALAN) ────────────────────────────────────────────────
// Betik artik TEK bir jsonpath kullaniyor (cok tipli `oc get` ancak oyle
// yapilabilir) ve alanlarin USTKUMESINI basiyor. Satirlari BURADA, JS tarafinda
// kuruyoruz: elle yazilmis bir bos-alan dizisinde bir `|` eksigi ya da fazlasi
// testi sessizce yanlis yere yesile dondururdu.
const ALAN = [
  'kind',
  'name',
  'specReplicas',
  'statusReplicas',
  'readyReplicas',
  'suspend',
  'schedule',
  'desired',
  'current',
  'numberReady',
  'image',
  'cronImage',
  'argo',
  'managedBy'
];
function ustkumeSatiri(o) {
  return ALAN.map((a) => String(o[a] ?? '')).join('|');
}

// GERCEK `oc` DAVRANISI: `{.kind}` YALNIZCA cok tipli cagrida dolu gelir. Tek
// tipli `get` TypeMeta yazmaz. Stub bunu TAKLIT EDIYOR — aksi halde betik
// satirlari tek tipli cagrida da Kind'e gore suzse test bunu goremezdi.
const NESNELER = {
  'deployments.apps': [
    {
      kind: 'Deployment',
      name: 'odeme-api',
      specReplicas: 3,
      statusReplicas: 3,
      readyReplicas: 3,
      image: 'registry.gar/odeme:1.4.2',
      argo: 'odeme-prod-app'
    },
    {
      kind: 'Deployment',
      name: 'batch-worker',
      specReplicas: 0,
      statusReplicas: 0,
      readyReplicas: 0,
      image: 'registry.gar/batch:2.0',
      managedBy: 'argo cd'
    }
  ],
  // BU UC TIP UZUN SURE "exit 1" DONUYORDU: sahte oc yalnizca deploy cevapladigi
  // icin StatefulSet/DeploymentConfig/Rollout kesfi TAMAMEN silinse bile hicbir
  // test kizarmiyordu.
  'statefulsets.apps': [
    {
      kind: 'StatefulSet',
      name: 'kafka',
      specReplicas: 3,
      statusReplicas: 3,
      readyReplicas: 3,
      image: 'registry.gar/kafka:3.6'
    }
  ],
  // ENVANTERDE YOK ama OKUNABILIR. Bu celiski BILEREK: `oc api-resources` KISMI
  // donebiliyor ve o an envantere bakip tipi dusurmek, GERCEKTEN VAR OLAN is
  // yuklerini sessizce kaybetmek olurdu. Betik bu tipi atif kuramadigi icin
  // TEKIL cekmeli ve yine de listelemeli (D5 bunu kilitliyor).
  'deploymentconfigs.apps.openshift.io': [
    {
      kind: 'DeploymentConfig',
      name: 'eski-app',
      specReplicas: 2,
      statusReplicas: 2,
      readyReplicas: 2,
      image: 'registry.gar/eski:1.0'
    }
  ],
  'daemonsets.apps': [
    {
      kind: 'DaemonSet',
      name: 'log-agent',
      desired: 12,
      current: 12,
      numberReady: 11,
      image: 'registry.gar/agent:2.1'
    }
  ],
  'cronjobs.batch': [
    {
      kind: 'CronJob',
      name: 'gece-batch',
      suspend: 'true',
      schedule: '0 2 * * *',
      cronImage: 'registry.gar/batch:9'
    }
  ]
};

// `oc api-resources` VARSAYILAN CIKTISI — KIND sutunu burada. Betik cok tipli
// cagrinin satirlarini tipe bu tablodan yazabiliyor.
// deploymentconfigs BILEREK YOK: OpenShift 4.14+ o API'yi kaldirdi (api_absent).
const API_RESOURCES_TABLO = [
  'NAME           SHORTNAMES   APIVERSION             NAMESPACED   KIND',
  'deployments    deploy       apps/v1                true         Deployment',
  'statefulsets   sts          apps/v1                true         StatefulSet',
  'daemonsets     ds           apps/v1                true         DaemonSet',
  'cronjobs       cj           batch/v1               true         CronJob',
  'rollouts                    argoproj.io/v1alpha1   true         Rollout',
  'replicasets    rs           apps/v1                true         ReplicaSet'
];

/** Her satir icin AYRI bir `printf` — kabuk kacisi tek yerde ve gozle okunur. */
function printfSatirlari(satirlar, girinti) {
  return satirlar.map((l) => `${girinti}printf '%s\\n' ${JSON.stringify(l)}`).join('\n');
}

function stubGetDali() {
  return Object.entries(NESNELER)
    .map(([res, objeler]) => {
      const coklu = printfSatirlari(
        objeler.map((o) => ustkumeSatiri(o)),
        '              '
      );
      const tekil = printfSatirlari(
        objeler.map((o) => ustkumeSatiri({ ...o, kind: '' })),
        '              '
      );
      return [
        `            ${res})`,
        '              if [ "$COKLU" = "yes" ]; then',
        coklu,
        '              else',
        tekil,
        '              fi ;;'
      ].join('\n');
    })
    .join('\n');
}

const OC_STUB = `#!/bin/bash
case "$1 $2" in "version --client") echo "Client Version: 4.14.0"; exit 0 ;; esac
case "$1" in
  login|project) exit 0 ;;
  # CLUSTER'IN KAYNAK ENVANTERI. Bu dal uzun sure YOKTU: betik envanteri okuyamayinca
  # yedek yola dusuyor ve "API yok" ile "yetki yok" ayrimi HIC SINANMIYORDU -- yani
  # ayrimi tersine ceviren bir hata testlerden gecerdi (uretimde tam olarak bu oldu).
  # (Ters tirnak kullanilamaz -- bu blok bir JS sablon dizesinin ICINDE.)
  api-resources)
    _ONAME=no
    for a in "\$@"; do
      if [ "\$a" = "name" ] && [ "\${_PREV:-}" = "-o" ]; then _ONAME=yes; fi
      _PREV="\$a"
    done
    if [ "\$_ONAME" = "yes" ]; then
      printf 'deployments.apps\\nstatefulsets.apps\\ndaemonsets.apps\\ncronjobs.batch\\nrollouts.argoproj.io\\nreplicasets.apps\\n'
    else
${printfSatirlari(API_RESOURCES_TABLO, '      ')}
    fi
    exit 0 ;;
  auth)
    # "oc auth can-i list <kind>" -- rollout icin HAYIR. Betik bunu PDB ve
    # ConfigMap kapilarinda kullaniyor.
    #
    # NOT: bu blok bir JS sablon dizesinin ICINDE. Ters tirnak kullanilamaz ve
    # kabuk degisken genislemeleri MUTLAKA ters bolu ile kacirilmalidir --
    # kacirilmazsa JS onlari kendi interpolasyonu sanar ve dosya hic derlenmez.
    # (Bu yorumun kendisi de once o tuzaga dustu.)
    case "\${4:-}" in
      rollout|rollouts|rollouts.argoproj.io) echo no; exit 0 ;;
      *) echo yes; exit 0 ;;
    esac ;;
  get)
    case "$2" in
      --raw) exit 1 ;;
      hpa) printf 'odeme-api\\n'; exit 0 ;;
      pdb) printf 'odeme-pdb   1   N/A   0   3d\\n'; exit 0 ;;
      cm)
        if [ "$3" != "-n" ]; then
          if [ "$3" = "scalex-state-odeme-api" ]; then
            case "\${7:-}" in
              "jsonpath={.data.phase}") echo "scaled_down" ;;
              "jsonpath={.data.previous_replicas}") echo "3" ;;
            esac
            exit 0
          fi
          exit 1
        fi
        printf 'scalex-state-odeme-api|odeme-api|deploy|3|scaled_down|2026-09-01T08:00:00Z|Gokce Iscen|31337\\n'
        printf 'chaos-scale-state-batch-worker|||2|scaled_down|2026-08-20T10:00:00Z|deniz|29001\\n'
        printf 'alakasiz-cm|||||||\\n'
        exit 0 ;;
      *)
        # TEK TIP ya da VIRGULLU LISTE. Gercek 'oc' gibi davranir: bir tip duserse
        # rc=1 doner ama DIGER tiplerin satirlari YINE BASILIR.
        COKLU=no
        case "$2" in *,*) COKLU=yes ;; esac
        _RC=0
        _YOK=""
        _TMP="\$(mktemp)"
        for r in \$(printf '%s' "$2" | tr ',' ' '); do
          case "\$r" in
${stubGetDali()}
            # Rollout BILEREK okunamaz birakildi (RBAC reddi). GERCEK 'oc' gibi
            # STDERR'e kaynak adini yaziyor: betik "hangi tip dustu" sorusunu
            # ancak oradan cevaplayabilir (cok tipli cagrida rc TIP BAZINDA DEGIL).
            rollout|rollouts|rollouts.argoproj.io)
              printf 'Error from server (Forbidden): %s is forbidden\n' "\$r" >&2; _RC=1 ;;
            # API YOK. GERCEK kubectl bunu kaynak COZUMLEMESINDE yakalar: sunucuya
            # gitmeden durur, grup kismini atarak yazar ("rollouts.argoproj.io" ->
            # "rollouts") ve cok tipli cagrida DIGER tiplerin satirlarini da BASMAZ.
            # Stub uzun sure digerlerini basiyordu — betigin "yok tipi cikar, kalanla
            # tekrar dene" yolu hic sinanmiyordu.
            *)
              [ -z "\$_YOK" ] && _YOK="\${r%%.*}" ;;
          esac
        done > "\$_TMP"
        if [ -n "\$_YOK" ]; then
          rm -f "\$_TMP"
          printf 'error: the server doesn'"'"'t have a resource type "%s"\\n' "\$_YOK" >&2
          exit 1
        fi
        cat "\$_TMP"; rm -f "\$_TMP"
        exit \$_RC ;;
    esac ;;
esac
exit 1
`;

// Betikteki API erisilebilirlik kontrolu curl kullaniyor.
const CURL_STUB = '#!/bin/bash\nexit 0\n';

let _stubDir = null;
function stubDir() {
  if (_stubDir) {
    return _stubDir;
  }
  _stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-ocstub-'));
  fs.writeFileSync(path.join(_stubDir, 'oc'), OC_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(_stubDir, 'curl'), CURL_STUB, { mode: 0o755 });
  return _stubDir;
}

// Betigi calistirip, AWX'in yapacagi gibi satirlari toplar ve
// `discovery/25_publish_result.yml`in yaptigi ayristirmanin AYNISINI uygular.
function runDiscovery(mode, apps = '') {
  const dir = stubDir();
  const out = execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: mode,
      CLUSTER: 'orocplab2',
      JUMP_SERVER: 'orjump1',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'svcac',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'odeme-lab',
      APP_RAW: apps,
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '999'
    }
  });
  const items = out
    .split('\n')
    .filter((l) => /^[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;.*$/.test(l))
    .map((l) => {
      const p = l.split(';');
      return {
        cluster: p[0],
        app: p[2],
        kind: p[3],
        step: p[4],
        status: p[5],
        detail: p.slice(6).join(';')
      };
    });
  return items;
}

// ── D11: KESIF MALIYETI UYGULAMA SAYISIYLA OLCEKLENMEMELI ───────────────────
//
// OLCULEN DARBOGAZ (uretim, backend-architecture-test): `disc_read_state` uygulama
// BASINA 5'e kadar `oc` calistiriyordu — 132 satir x 5 = ~660 cagri, ~100 sn.
// Kullanicinin gordugu sure 1 dk 36 sn idi.
//
// Bu bekci sahte `oc`ye bir SAYAC takar ve namespace'teki uygulama sayisi ARTTIGINDA
// ConfigMap cagrisinin artmadigini dogrular. "Toplu okuma var mi" diye kaynak
// taramak yetmezdi: cagri yine uygulama basina yapilabilirdi.
function runDiscoveryCounting(appCount) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-occount-'));
  const log = path.join(dir, 'calls.log');
  // Uygulama sayisi parametrik: ayni stub, N tane deployment dondurur.
  const names = Array.from({ length: appCount }, (_, i) => `app-${i}`);
  const deployRows = names.map((n) => `${n}|1|1|1|registry/img:1||`).join('\\n');
  const stub = [
    '#!/bin/bash',
    `echo "$@" >> ${JSON.stringify(log)}`,
    'case "$1 $2" in "version --client") echo "Client Version: 4.14.0"; exit 0 ;; esac',
    'case "$1" in',
    '  login|project) exit 0 ;;',
    "  api-resources) printf 'deployments.apps\\n'; exit 0 ;;",
    '  auth) echo yes; exit 0 ;;',
    '  get)',
    '    case "$2" in',
    '      --raw) exit 1 ;;',
    '      hpa) exit 0 ;;',
    '      pdb) exit 0 ;;',
    `      deploy|deployment|deployments.apps) printf '${deployRows}\\n'; exit 0 ;;`,
    '      cm) exit 0 ;;',
    '      *) exit 1 ;;',
    '    esac ;;',
    'esac',
    'exit 0'
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'oc'), stub, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });
  execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'workloads',
      CLUSTER: 'c1',
      JUMP_SERVER: 'j1',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'ns1',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1'
    }
  });
  const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return {
    total: lines.length,
    cm: lines.filter((l) => /^get cm\b/.test(l)).length,
    apps: appCount
  };
}

test('D11 ConfigMap okumasi uygulama sayisiyla OLCEKLENMEZ (namespace basina sabit)', () => {
  const small = runDiscoveryCounting(2);
  const large = runDiscoveryCounting(20);

  // Uygulama sayisi 10 KATINA ciktiginda ConfigMap cagrisi ARTMAMALI.
  assert.equal(
    small.cm,
    large.cm,
    `ConfigMap cagrisi uygulama sayisiyla artiyor: 2 uygulama -> ${small.cm}, ` +
      `20 uygulama -> ${large.cm}. Durum kayitlari namespace basina TEK cagriyla okunmali.`
  );
  // Ve gercekten KUCUK olmali — "0" da gecerdi ama o zaman durum hic okunmuyor demektir.
  assert.ok(large.cm >= 1, 'durum kayitlari hic okunmuyor');
  assert.ok(large.cm <= 3, `namespace basina ${large.cm} ConfigMap cagrisi — toplu okuma yok`);

  // Toplam cagri sayisi da uygulama sayisiyla dogru orantili BUYUMEMELI.
  assert.ok(
    large.total < small.total + large.apps,
    `toplam cagri uygulama basina buyuyor: ${small.total} -> ${large.total}`
  );
});

// -- D12: API GRUBU BASINA IKI DEGIL BIR `--raw` -----------------------------
//
// OLCULEN DARBOGAZ: `load_extra_scalable_resources` her API grubu icin once
// `/apis/<group>` (tercih edilen surumu ogren), sonra `/apis/<gv>` (kaynaklari
// listele) cagiriyordu. Gercek bir OpenShift'te ~50 namespace'li API grubu var:
// 50 grup icin 100 `--raw`, CLUSTER BASINA, HER KESIFTE. Uc cluster'da 300.
//
// BU MALIYET D11'DE GORUNMUYORDU: oradaki sahte `oc` `--raw`a `exit 1` donuyor,
// yani dongu ilk cagrida kesiliyordu. Bu bekcinin sahte `oc`si `--raw`a GERCEKTEN
// CEVAP VERIR; olcum ancak oyle anlamli olur.
//
// `/apis` TEK cagrida tum gruplarin `preferredVersion`unu doner -> 2N yerine 1+N.
function runRawCounting(groupCount, mode = 'capabilities') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-rawcount-'));
  const log = path.join(dir, 'calls.log');
  const groups = Array.from({ length: groupCount }, (_, i) => `grp${i}.example.io`);
  // Her grupta bir namespace'li CRD; bilinen alti tip disinda oldugu icin hepsi
  // "ekstra olceklenebilir tip" adayi.
  const apiRes = ['deployments.apps', ...groups.map((g, i) => `widget${i}s.${g}`)].join('\\n');
  // Gercek apiserver ciktisi: kararli surum dizide ONCE, ayrica preferredVersion alani.
  const apisJson =
    '{"kind":"APIGroupList","groups":[' +
    groups
      .map(
        (g) =>
          `{"name":"${g}","versions":[{"groupVersion":"${g}/v1","version":"v1"},` +
          `{"groupVersion":"${g}/v1alpha1","version":"v1alpha1"}],` +
          `"preferredVersion":{"groupVersion":"${g}/v1","version":"v1"}}`
      )
      .join(',') +
    ']}';
  const stub = [
    '#!/bin/bash',
    `echo "$@" >> ${JSON.stringify(log)}`,
    'case "$1 $2" in "version --client") echo "Client Version: 4.14.0"; exit 0 ;; esac',
    'case "$1" in',
    '  login|project) exit 0 ;;',
    `  api-resources) printf '${apiRes}\\n'; exit 0 ;;`,
    '  auth) echo yes; exit 0 ;;',
    '  get)',
    '    case "$2" in',
    '      --raw)',
    '        case "$3" in',
    `          /apis) printf '%s' ${JSON.stringify(apisJson)}; exit 0 ;;`,
    // /apis/<group>/v1 -> kaynak listesi, `scale` alt kaynagi ILE.
    '          /apis/*/v1)',
    '            gv="${3#/apis/}"; g="${gv%/v1}"; n="${g#grp}"; n="${n%%.*}"',
    '            printf \'{"kind":"APIResourceList","groupVersion":"%s","resources":' +
      '[{"name":"widget%ss","namespaced":true},{"name":"widget%ss/scale","namespaced":true}]}\'' +
      ' "$gv" "$n" "$n"; exit 0 ;;',
    '          /apis/*/*) exit 1 ;;',
    '          /apis/*)',
    '            g="${3#/apis/}"',
    '            printf \'{"kind":"APIGroup","name":"%s","versions":[{"groupVersion":"%s/v1",' +
      '"version":"v1"}],"preferredVersion":{"groupVersion":"%s/v1","version":"v1"}}\'' +
      ' "$g" "$g" "$g"; exit 0 ;;',
    '        esac',
    '        exit 1 ;;',
    '      hpa) exit 0 ;;',
    '      pdb) exit 0 ;;',
    "      deploy|deployment|deployments.apps) printf 'app-0|1|1|1|registry/img:1||\\n'; exit 0 ;;",
    '      cm) exit 0 ;;',
    '      *) exit 1 ;;',
    '    esac ;;',
    'esac',
    'exit 0'
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'oc'), stub, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });
  const out = execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: mode,
      CLUSTER: 'c1',
      JUMP_SERVER: 'j1',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'ns1',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1'
    }
  });
  const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return {
    groups: groupCount,
    toplam: lines.length,
    apiResources: lines.filter((l) => /^api-resources\b/.test(l)).length,
    raw: lines.filter((l) => /^get --raw\b/.test(l)).length,
    // Ekstra tiplerin GERCEKTEN kesfedildiginin kaniti. Bu olmadan bekci,
    // ozelligi tamamen SILEREK de yesile donerdi.
    discovered: new Set(out.match(/widget\d+s\.grp\d+\.example\.io/g) || []).size
  };
}

// ENUMERASYON ARTIK YALNIZCA `capabilities` MODUNDA (arka plan / Admin). Olcum
// orada yapilir; kesifte `--raw` HIC olmamali (bkz. H1).
test('D12 API grubu basina IKI degil BIR `--raw` (tercih edilen surumler toplu okunur)', () => {
  const small = runRawCounting(6);
  const large = runRawCounting(30);

  // Once: ozellik hala calisiyor mu? Her grubun CRD'si kesfedilmis olmali.
  assert.equal(small.discovered, 6, `6 gruptan ${small.discovered} ekstra tip kesfedildi`);
  assert.equal(large.discovered, 30, `30 gruptan ${large.discovered} ekstra tip kesfedildi`);

  // Grup basina `--raw` maliyeti 2 degil ~1 olmali. Ust sinir 1.34: 1 + (1 toplu
  // /apis) + kesifin kendi birkac cagrisi kucuk N'de orani biraz yukari ceker.
  const perGroup = large.raw / large.groups;
  assert.ok(
    perGroup <= 1.34,
    `grup basina ${perGroup.toFixed(2)} adet "oc get --raw" — tercih edilen surumler ` +
      `toplu okunmuyor (30 grup -> ${large.raw} cagri). /apis TEK cagrida hepsini doner.`
  );

  // Ve gruplar 5 KATINA ciktiginda cagri 5 katindan az artmali (sabit bir toplu
  // cagri + grup basina bir tane). 2N olsaydi bu da tutardi; asil olcut yukaridaki.
  assert.ok(
    large.raw < small.raw * 5,
    `cagri sayisi grup sayisiyla tam orantili buyuyor: ${small.raw} -> ${large.raw}`
  );
});

test('D1 kesif `workloads` ciktisi portalin ayristiricisindan GECIYOR', () => {
  const items = runDiscovery('workloads');
  const parsed = result.extractDiscoveryResult({
    scalex_discovery_result: {
      overall_status: 'ok',
      mode: 'workloads',
      namespace: 'odeme-lab',
      platform: 'ark',
      environment: 'lab',
      catalog_source: 'portal',
      clusters: ['orocplab2'],
      failed_clusters: [],
      counts: { ok: items.length, warn: 0, fail: 0 },
      items
    }
  });

  const odeme = parsed.workloads.find((w) => w.name === 'odeme-api');
  assert.ok(odeme, 'odeme-api workload listesine girmedi');
  assert.equal(odeme.kind, 'Deployment');
  assert.equal(odeme.specReplicas, 3);
  assert.equal(odeme.readyReplicas, 3);
  assert.equal(odeme.hasHpa, true, 'HPA rozeti okunamadi');
  assert.equal(odeme.image, 'registry.gar/odeme:1.4.2', 'imaj `:` ve `/` yuzunden bozuldu');
  assert.equal(odeme.gitops, 'argocd:odeme-prod-app', 'ArgoCD rozeti okunamadi');
  assert.equal(odeme.previousReplicas, 3, 'durum kaydindan onceki replica okunamadi');
  assert.equal(odeme.restorable, true, 'geri alinabilirlik yanlis hesaplandi');

  const batch = parsed.workloads.find((w) => w.name === 'batch-worker');
  // Bosluk `_` ile degistirilir: `detail` ayraci bosluk oldugu icin sart.
  assert.equal(batch.gitops, 'managed_by:argo_cd', 'bosluklu etiket degeri temizlenmemis');
  // ESKI ONEKLI (`chaos-scale-state-`) KAYIT ARTIK KESIF LISTESINDE DE GORUNUR.
  //
  // Eskiden `false` bekleniyordu, ama bu SAHTE `oc`nin kendi tutarsizligiydi: toplu
  // listeleme (`oc get cm -n <ns>`) bu kaydi donduruyor, adli okuma
  // (`oc get cm chaos-scale-state-batch-worker`) ise reddediyordu. Gercek bir
  // cluster'da iki yol AYNI ConfigMap'leri gorur.
  //
  // Sonuc: durum kayitlari artik namespace basina TEK toplu cagriyla okundugu icin
  // `state` modunun coktan gordugu bu kayit `workloads` modunda da goruluyor. Bu bir
  // DUZELTMEDIR: eski chaos-scale araciyla durdurulmus bir uygulama, uygulama
  // listesinde "geri alinamaz" gorunuyordu.
  assert.equal(batch.restorable, true, 'eski onekli durum kaydi kesif listesinde gorunmuyor');
  assert.equal(batch.previousReplicas, 2, 'eski onekli kayittan onceki replica okunamadi');

  // GERCEKTEN durum kaydi OLMAYAN bir uygulama: `kafka` icin sahte `oc` hicbir
  // ConfigMap dondurmuyor. "Kayit yok" durumunun bekcisi artik BU.
  const kafka = parsed.workloads.find((w) => w.name === 'kafka');
  assert.ok(kafka, 'kafka workload listesine girmedi');
  assert.equal(kafka.restorable, false, 'durum kaydi olmayan uygulama geri alinabilir gorunuyor');

  // PDB namespace duzeyinde bir UYARI olarak gelmeli.
  assert.ok(parsed.pdbWarning, 'PDB uyarisi portalda gorunmuyor');
  assert.match(parsed.pdbWarning, /PDB_COUNT=1/);
});

test('D2 kesif `state` ciktisi ESKI ONEKLI kaydi da tasiyor', () => {
  const items = runDiscovery('state');
  const parsed = result.extractDiscoveryResult({
    scalex_discovery_result: {
      overall_status: 'ok',
      mode: 'state',
      namespace: 'odeme-lab',
      clusters: ['orocplab2'],
      failed_clusters: [],
      counts: {},
      items
    }
  });

  const yeni = parsed.states.find((s) => s.appName === 'odeme-api');
  assert.ok(yeni, 'yeni onekli durum kaydi okunamadi');
  assert.equal(yeni.legacy, false);
  assert.equal(yeni.previousReplicas, 3);
  assert.equal(
    yeni.createdBy,
    'Gokce_Iscen',
    'bosluklu `created_by` temizlenmemis — detail ayristirmasi bozulur'
  );
  assert.equal(yeni.jobId, '31337');

  // ESKI ONEK: bugun durdurulmus uygulamalar. Gorunmezse GERI ALINAMAZLAR.
  const eski = parsed.states.find((s) => s.appName === 'batch-worker');
  assert.ok(eski, 'eski onekli (chaos-scale-state-) kayit kayboldu — geri alma yolu kapanir');
  assert.equal(eski.legacy, true, 'eski kayit `legacy` rozeti tasimiyor');
  assert.equal(eski.previousReplicas, 2);

  // Onekle ilgisi olmayan ConfigMap'ler listeye SIZMAMALI.
  assert.ok(
    !parsed.states.some((s) => s.appName === 'alakasiz-cm'),
    "namespace'teki alakasiz ConfigMap durum kaydi sanildi"
  );
});

test('D3 `detail` degerlerinde BOSLUK yok (ayristirici bosluga gore boluyor)', () => {
  for (const mode of ['workloads', 'state']) {
    for (const it of runDiscovery(mode)) {
      if (!['WORKLOAD', 'STATE'].includes(it.step)) {
        continue;
      }
      for (const part of it.detail.split(' ')) {
        assert.ok(
          part.includes('='),
          `${mode}/${it.step}: "${part}" bir anahtar=deger cifti degil`
        );
        const [, ...rest] = part.split('=');
        assert.ok(rest.join('=').length > 0, `${mode}/${it.step}: bos deger — "-" yazilmali`);
      }
    }
  }
});

test('D4 keşif HICBIR MUTASYON komutu calistirmiyor', () => {
  // Sahte `oc` mutasyon fiillerini REDDEDIYOR olsaydi bile, betigin onlari HIC
  // denememesi gerekir. Kayit tutan bir sahte istemciyle dogruluyoruz.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-ocaudit-'));
  const logFile = path.join(dir, 'calls.log');
  // KABUGA WINDOWS YOLU GONDERILEMEZ: `C:\Users\...` icindeki her ters bolu bash'te
  // bir KACIS karakteridir. Tirnaksiz yazildiginda yonlendirme `CUsersdemir...calls.log`
  // adli bir dosyaya gidiyordu (depo kokune cop birakarak) ve `logFile` HIC olusmuyordu;
  // bekci de "sahte istemci hic cagrilmadi" diye kendi olcumunu kaybettigini saniyordu.
  // Git Bash `C:/...` bicimini sorunsuz kabul eder.
  const logForShell = logFile.split(path.sep).join('/');
  fs.writeFileSync(
    path.join(dir, 'oc'),
    OC_STUB.replace(
      'case "$1" in\n  login|project)',
      `printf '%s\\n' "$*" >> "${logForShell}"\ncase "$1" in\n  login|project)`
    ),
    { mode: 0o755 }
  );
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });

  execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'workloads',
      CLUSTER: 'c',
      JUMP_SERVER: 'j',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'odeme-lab',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1'
    }
  });

  const calls = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n') : [];
  assert.ok(calls.length > 1, 'sahte istemci hic cagrilmadi — test kendi olctugu seyi kaybetti');
  for (const c of calls) {
    assert.ok(
      !/^(patch|delete|create|apply|scale|replace|edit)\b/.test(c.trim()),
      `kesif MUTASYON komutu calistirdi: ${c}`
    );
  }
});

test('P6 HPA sayaci yalnizca GERCEKTEN HPA bulunan hedefleri sayar', () => {
  // Onceki hali `;HPA;INFO;` gecen HER satiri sayiyordu; "No HPA found" da INFO.
  // Sonuc: HPA'si OLMAYAN bir uygulamada ekran "1 hedefte HPA goruldu" yaziyordu
  // (2026-09-01 uretim tespiti) — ekran kullaniciya YALAN soyluyordu.
  const rep = read(path.join(APP, 'tasks', '20_build_report.yml'));
  assert.match(
    rep,
    /hpa_info_count:[^\n]*HPA_PRESENT/,
    'HPA sayaci ayirt edici belirteci kullanmiyor — "No HPA found" satiri da sayiliyor'
  );

  // Betik gercekten o belirteci basiyor mu? (Sozlesmenin iki ucu.)
  const runner = read(RUNNER);
  assert.match(runner, /"HPA" "INFO" "HPA_PRESENT/, 'betik HPA_PRESENT belirtecini basmiyor');
  assert.match(runner, /"HPA" "INFO" "No HPA found/, 'betikte "HPA yok" satiri kaybolmus');
});

test('P7 bos CC bir ALICI olarak gonderilmez', () => {
  // `cc: ""` verildiginde community.general.mail bos dizgiyi bir alici sanip SMTP'ye
  // yolluyor, sunucu `501 #5.1.1 bad address` donuyor ve modul bunu "en az bir aliciya
  // gonderilemedi" sayarak rescue'ya dusuyor: CC bos olan HER calistirmada RAPOR HIC
  // GITMIYORDU (2026-09-01 uretim tespiti).
  const mail = read(path.join(APP, 'tasks', '30_send_mail.yml'));
  assert.match(
    mail,
    /cc:[^\n]*else omit/,
    'bos CC `omit` ile kaldirilmiyor — rapor maili hic gitmez'
  );
});

test('P8 rapor ScaleX kimligini tasiyor (eski "Chaos Scale" kalmamis)', () => {
  for (const f of ['tasks/20_build_report.yml', 'tasks/30_send_mail.yml']) {
    const src = read(path.join(APP, f));
    assert.doesNotMatch(src, esnek(/Chaos Scale|CHAOS-SCALE/i), `${f}: eski urun adi duruyor`);
  }
});

// ── C2: kind_from_map KABUK FONKSIYONU ───────────────────────────────────────
//
// `kind_from_map` betigin icinde tanimli; disaridan cagrilamaz. Testler fonksiyonu
// ve bagimliligini (`normalize_lower`) GERCEK betikten cikarip bir alt kabukta
// calistirir. Boylece betigin tamami degil, yalnizca ilgili fonksiyon test edilir
// ve betik degistiginde test kendiliginden guncel kalir.

// Betikten yalnizca `normalize_lower` + `kind_from_map` fonksiyonlarini cikarir.
function extractKindFromMap() {
  const src = read(RUNNER);
  // normalize_lower fonksiyonunu cikar.
  const nlStart = src.indexOf('normalize_lower() {');
  const nlEnd = src.indexOf('\n}', nlStart) + 2;
  const normalizeLower = src.slice(nlStart, nlEnd);
  // kind_from_map fonksiyonunu cikar.
  const kfmStart = src.indexOf('kind_from_map() {');
  const kfmEnd = src.indexOf('\n}', kfmStart) + 2;
  const kindFromMap = src.slice(kfmStart, kfmEnd);
  return `${normalizeLower}\n${kindFromMap}`;
}

// `kind_from_map` fonksiyonunu belirli bir WORKLOAD_KINDS_MAP ve uygulama adiyla
// calistirip stdout ciktisini doner.
function runKindFromMap(mapValue, appName) {
  const preamble = extractKindFromMap();
  const script = `WORKLOAD_KINDS_MAP="${mapValue}"\n${preamble}\nkind_from_map "${appName}"`;
  return execFileSync('bash', ['-c', script], { encoding: 'utf8' });
}

test('C2a kind_from_map: bos harita bos doner', () => {
  const out = runKindFromMap('', 'kafka');
  assert.equal(out, '', 'bos haritada fonksiyon bir sey donmeli degil');
});

test('C2b kind_from_map: tek cift dogru cozumlenir', () => {
  const out = runKindFromMap('kafka=sts', 'kafka');
  assert.equal(out, 'sts', 'tek cift haritada kafka -> sts bekleniyordu');
});

test('C2c kind_from_map: birden fazla cift hepsi cozumlenir', () => {
  assert.equal(runKindFromMap('kafka=sts,odeme-api=deploy,batch=dc', 'kafka'), 'sts');
  assert.equal(runKindFromMap('kafka=sts,odeme-api=deploy,batch=dc', 'odeme-api'), 'deploy');
  assert.equal(runKindFromMap('kafka=sts,odeme-api=deploy,batch=dc', 'batch'), 'dc');
});

test('C2d kind_from_map: bilinmeyen uygulama bos doner', () => {
  const out = runKindFromMap('kafka=sts,odeme-api=deploy', 'bilinmeyen-app');
  assert.equal(out, '', 'haritada olmayan uygulama bos donmeli');
});

test('C2e kind_from_map: buyuk harf kucuk harfe donusur (normalize_lower)', () => {
  const out = runKindFromMap('kafka=StatefulSet', 'kafka');
  assert.equal(out, 'statefulset', 'buyuk harfli deger normalize edilmeli');
});

test('C2f kind_from_map: son satir sonundaki newline bozulma yaratmaz', () => {
  // Tek ciftlik harita `\n` ile biter; `read` son satiri atlamamali (betikteki
  // `printf '%s\\n'` duzeltmesi tam olarak bunu sagliyor).
  const out = runKindFromMap('kafka=sts\n', 'kafka');
  assert.equal(out, 'sts', 'son newline yuzunden son cift kayboldu');
});

// ── C3: VERSION / PACKAGE_VERSION / EXPECTED_PACKAGE_VERSION KILIT ───────────

test('C3 VERSION, PACKAGE_VERSION ve EXPECTED_PACKAGE_VERSION ayni surumde', () => {
  const version = read(path.join(APP, 'VERSION')).trim();
  const runnerSrc = read(RUNNER);
  const pkgMatch = runnerSrc.match(/^PACKAGE_VERSION="([^"]+)"/m);
  assert.ok(pkgMatch, 'scalex_runner.sh icinde PACKAGE_VERSION tanimli degil');
  const packageVersion = pkgMatch[1];
  const expectedVersion = String(result.EXPECTED_PACKAGE_VERSION);
  assert.equal(
    packageVersion,
    version,
    `PACKAGE_VERSION (${packageVersion}) != VERSION (${version})`
  );
  assert.equal(
    expectedVersion,
    version,
    `EXPECTED_PACKAGE_VERSION (${expectedVersion}) != VERSION (${version})`
  );
});

// ── D5..D9: HER TIP KESIFTE GORUNUYOR MU, GORUNMUYORSA NEDENI YAZILIYOR MU ───
//
// BU BOLUM O KOR NOKTANIN KENDISI ICIN VAR. Sahte `oc` uzun sure yalnizca `deploy`
// cevapliyordu; `sts`/`dc`/`rollout` icin `exit 1` donuyordu. Yani bu uc tipin
// kesfi TAMAMEN silinse hicbir test kizarmazdi — uretimde bildirilen "StatefulSet
// kesifte cikmiyor" sorununun bekcisi hic yoktu.

function discoveryWorkloads() {
  const items = runDiscovery('workloads');
  return result.extractDiscoveryResult({
    scalex_discovery_result: {
      overall_status: 'ok',
      mode: 'workloads',
      namespace: 'odeme-lab',
      platform: 'ark',
      environment: 'lab',
      catalog_source: 'portal',
      clusters: ['orocplab2'],
      failed_clusters: [],
      counts: { ok: items.length, warn: 0, fail: 0 },
      items
    }
  });
}

test('D5 dort OLCEKLENEBILIR tipin hepsi kesif listesine giriyor', () => {
  const parsed = discoveryWorkloads();
  const byName = new Map(parsed.workloads.map((w) => [w.name, w]));

  // Deployment zaten test ediliyordu; asil bosluk digerleriydi.
  assert.equal(byName.get('kafka')?.kind, 'StatefulSet', 'StatefulSet kesifte cikmadi');
  assert.equal(byName.get('kafka')?.specReplicas, 3);
  assert.equal(
    byName.get('eski-app')?.kind,
    'DeploymentConfig',
    'DeploymentConfig kesifte cikmadi'
  );
  assert.equal(byName.get('eski-app')?.specReplicas, 2);

  // Hepsi olceklenebilir isaretlenmeli — ekran bunlari SECTIRMELI.
  for (const n of ['odeme-api', 'kafka', 'eski-app']) {
    assert.equal(byName.get(n)?.scalable, true, `${n} olceklenemez isaretlendi`);
  }
});

test('D6 OLCEKLENEMEYEN tipler listede ama `scalable=no` ile', () => {
  const parsed = discoveryWorkloads();
  const byName = new Map(parsed.workloads.map((w) => [w.name, w]));

  const ds = byName.get('log-agent');
  assert.ok(
    ds,
    'DaemonSet listeye hic girmedi — kullanici "namespace\'imde var ama ScaleX gormuyor" der'
  );
  assert.equal(ds.kind, 'DaemonSet');
  assert.equal(ds.scalable, false, 'DaemonSet olceklenebilir sayildi — replica ile olceklenemez');
  assert.equal(ds.notScalableReason, 'node_scheduled');
  assert.equal(ds.desired, 12, 'dugum sayisi okunamadi');

  const cj = byName.get('gece-batch');
  assert.ok(cj, 'CronJob listeye hic girmedi');
  assert.equal(cj.kind, 'CronJob');
  assert.equal(cj.scalable, false);
  assert.equal(cj.notScalableReason, 'suspend_not_replicas');
  assert.equal(cj.suspended, true, 'suspend durumu okunamadi');
  // `disc_val` bosluklari alt cizgiye ceviriyor; portal cron ifadesini geri cevirmeli.
  assert.equal(cj.schedule, '0 2 * * *', 'cron ifadesi bosluklariyla geri gelmedi');
});

test('D7a BAKILAMAYAN tip sessizce atlanmaz — YETKI eksikligi', () => {
  const parsed = discoveryWorkloads();
  const rollout = parsed.kindReports.find((k) => k.kind === 'rollout');

  assert.ok(
    rollout,
    'okunamayan tip icin HIC satir yok — ekran "yok" ile "bakamadim"i ayirt edemez'
  );
  assert.equal(rollout.readable, false);
  // Rollout cluster'in kaynak envanterinde VAR ama `oc get` dusuyor -> YETKI.
  assert.equal(
    rollout.reason,
    'no_permission',
    'envanterde var ama okunamiyor: yetki eksikligi olmali'
  );
  assert.equal(rollout.verb, 'list');
});

// Bir tipin OKUNAMADIGI iki AYRI sebep var ve ayni kutukte kurulamazlar: ana kutukte
// `dc` OKUNABILIR olmali (D5 tam da onun gorunurlugunu kilitliyor). Bu yuzden "API yok"
// senaryosu VARYANT bir sahte istemciyle kurulur — D4'teki desenin aynisi.
function runDiscoveryWithStub(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-ocvar-'));
  fs.writeFileSync(path.join(dir, 'oc'), mutate(OC_STUB), { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });
  const out = execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'workloads',
      CLUSTER: 'c',
      JUMP_SERVER: 'j',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'odeme-lab',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1'
    }
  });
  return out
    .split('\n')
    .filter((l) => /^[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;.*$/.test(l))
    .map((l) => {
      const q = l.split(';');
      return {
        cluster: q[0],
        app: q[2],
        kind: q[3],
        step: q[4],
        status: q[5],
        detail: q.slice(6).join(';')
      };
    });
}

test('D7b API YOKLUGU yetki eksikligiyle KARISTIRILMAZ', () => {
  // ASIL REGRESYON. Karar eskiden `oc auth can-i`nin BASARISINA dayaniyordu ve
  // `can-i`nin KENDISI hata verdiginde (kaldirilmis DeploymentConfig API'si, kurulu
  // olmayan Rollout CRD'si) sonuc TERSINE doniyordu: ekran, API'si hic olmayan bir tip
  // icin "platform ekibinden yetki isteyin" diyordu ve kullanici asla cozulmeyecek bir
  // talep aciyordu.
  //
  // Bu varyantta `deploymentconfigs` cluster'in kaynak envanterinde YOK ve `oc get dc`
  // dusuyor; `oc auth can-i` ise HER SEYE "yes" diyor. Yani `can-i`ye bakan HERHANGI
  // bir mantik bu testi GECEMEZ.
  //
  // Dal SILINIR: tip, stub'in gercek kubectl gibi davranan "API yok" dalina duser
  // (cok tipli cagrida HICBIR satir basilmaz). Betik yok tipi cikarip kalanla
  // yeniden denemeli — asagida digerlerinin YINE listelendigi de dogrulanir.
  const items = runDiscoveryWithStub((stub) =>
    stub
      .replace(/^ {12}deploymentconfigs\.apps\.openshift\.io\)[\s\S]*?\n {14}fi ;;\n/m, '')
      .replace('  auth)', '  auth) echo yes; exit 0 ;;\n  _unused_auth)')
  );

  const dcRow = items.find((i) => i.step === 'WORKLOAD_KIND' && /kind=dc\b/.test(i.detail));
  assert.ok(dcRow, 'API`si olmayan tip icin de rapor satiri olmali');
  assert.equal(dcRow.status, 'WARN');
  assert.match(
    dcRow.detail,
    /reason=api_absent/,
    'API kaldirilmis tip "yetki yok" diye raporlaniyor — kullanici asla cozulmeyecek bir talep acar'
  );
  // YOK TIP DIGERLERINI GOTURMEZ: cok tipli cagri o tip yuzunden bos dondu;
  // betik tipi cikarip kalanla yeniden denemeli.
  const adlar = new Set(items.filter((i) => i.step === 'WORKLOAD').map((i) => i.app));
  for (const a of ['odeme-api', 'kafka', 'log-agent', 'gece-batch']) {
    assert.ok(adlar.has(a), `API'si olmayan tek tip ${a} satirini da goturmus`);
  }
});

test('D7c istenecek RBAC TAM KAYNAK ADIYLA yazilir', () => {
  // `oc auth can-i list sts` kisa adi guvenilir cozmez ve RBAC kurallari TAM adla
  // yazilir. Kullaniciya `sts` demek, platform ekibine yanlis metin goturmesi demek.
  const items = runDiscoveryWithStub((stub) =>
    stub.replace(
      /^ {12}statefulsets\.apps\)[\s\S]*?\n {14}fi ;;$/m,
      '            statefulsets.apps)\n              printf \'Error from server (Forbidden): %s is forbidden\\n\' "$r" >&2; _RC=1 ;;'
    )
  );
  const row = items.find((i) => i.step === 'WORKLOAD_KIND' && /kind=sts\b/.test(i.detail));
  assert.ok(row, 'sts icin rapor satiri yok');
  assert.match(
    row.detail,
    /resource=statefulsets\.apps/,
    'RBAC cumlesi kisa ad tasiyor — tam kaynak adi olmali'
  );
  assert.match(
    row.detail,
    /reason=no_permission/,
    'envanterde VAR ama okunamiyor: yetki eksikligi olmali'
  );
});

test('D10 cluster`da olup LISTEMIZDE OLMAYAN olceklenebilir tip de gorunur', () => {
  // KULLANICININ ASIL ISTEGI: "oc get deploy gibi on cesit varsa onunu da denesin."
  //
  // 2026-09-30'DAN BERI: tip listesi kesifte ENUMERE EDILMEZ (cluster basina ~50
  // `oc get --raw`, uretimde 11-15 sn). `capabilities` isi onu ARKA PLANDA bulur,
  // portal onbellege yazar ve kesif `SCALEX_EXTRA_KINDS` ile tarar. Bu test o
  // ikinci yarinin — onbellekten gelen tipin GERCEKTEN taranip listelendiginin —
  // bekcisi. KIND tablosunda YOK: tekil cekilip YINE DE listelenmeli.
  const { items } = kesifCagrilari({
    extraKinds: 'kafkas.kafka.strimzi.io',
    mutate: (stub) =>
      stub.replace(
        '            # Rollout BILEREK okunamaz birakildi (RBAC reddi).',
        [
          '            kafkas.kafka.strimzi.io)',
          `              if [ "$COKLU" = "yes" ]; then printf '%s\\n' ${JSON.stringify(ustkumeSatiri({ kind: 'Kafka', name: 'ana-kafka', specReplicas: 3, statusReplicas: 3, readyReplicas: 3, image: 'reg/kafka:3.6' }))}`,
          `              else printf '%s\\n' ${JSON.stringify(ustkumeSatiri({ name: 'ana-kafka', specReplicas: 3, statusReplicas: 3, readyReplicas: 3, image: 'reg/kafka:3.6' }))}; fi ;;`,
          '            # Rollout BILEREK okunamaz birakildi (RBAC reddi).'
        ].join('\n')
      )
  });

  const row = items.find((i) => i.step === 'WORKLOAD' && i.app === 'ana-kafka');
  assert.ok(
    row,
    'onbellekten gelen olceklenebilir CRD listede HIC gorunmedi — sabit tip listesi geri gelmis'
  );

  // GORUNUR AMA SECILEMEZ: islem yolu bu tip icin uctan uca denenmedi. `scalable=yes`
  // demek, calisacagini kanitlamadigimiz bir dugme sunmak olurdu.
  assert.match(row.detail, /scalable=no/, 'denenmemis bir tip olceklenebilir isaretlendi');
  assert.match(row.detail, /reason=unsupported_kind/, 'neden secilemedigi yazmiyor');

  const report = items.find((i) => i.step === 'WORKLOAD_KIND' && /kind=kafkas\./.test(i.detail));
  assert.ok(report, 'kesfedilen tip icin rapor satiri yok');
  assert.match(report.detail, /discovered=yes/, 'kesifle geldigi isaretlenmemis');
  // Tekil cekim BEKLENEN yol (KIND'i sabit tabloda yok): geri dusus UYARISI yok.
  assert.equal(
    items.filter((i) => i.step === 'SCAN').length,
    0,
    'onbellekten gelen CRD icin her kesifte geri dusus uyarisi basiliyor — ekran anlamsiz kirlenir'
  );
});

test('D8 OKUNABILEN her tip icin de rapor satiri var (kac tane bulundu)', () => {
  const parsed = discoveryWorkloads();
  const byKind = new Map(parsed.kindReports.map((k) => [k.kind, k]));

  for (const kind of ['deploy', 'sts', 'dc', 'ds', 'cronjob']) {
    const r = byKind.get(kind);
    assert.ok(r, `${kind} icin rapor satiri yok`);
    assert.equal(r.readable, true, `${kind} okunabildi ama okunamadi bildirildi`);
  }
  assert.equal(byKind.get('deploy').found, 2, 'deploy sayaci yanlis');
  assert.equal(byKind.get('sts').found, 1, 'sts sayaci yanlis');
  assert.equal(byKind.get('deploy').scalable, true);
  assert.equal(byKind.get('ds').scalable, false);
});

test("D9 kesif surumu yayinliyor — portal AWX'teki paketi TAHMIN etmiyor", () => {
  const items = runDiscovery('workloads');
  const runner = items.find((i) => i.step === 'RUNNER');
  assert.ok(runner, 'RUNNER satiri yok — portal kosan surumu goremez');
  assert.match(
    runner.detail,
    /package_version=\d+/,
    "surum damgasi yok; paket AWX'e ELLE kopyalaniyor ve tek kanit bu"
  );
});

// ── S8: yeni survey alani DOGRU TIPTE ───────────────────────────────────────
test("S8 `workload_kinds` survey'de SERBEST METIN ve opsiyonel", () => {
  const spec = survey('scalex_run.survey.json').spec;
  const q = spec.find((x) => x.variable === 'workload_kinds');
  assert.ok(q, "workload_kinds survey'de yok — playbook degiskeni AWX tarafindan yutulur");
  // `target_replicas` survey'de `integer` iken portal string gonderdigi icin AWX her
  // calistirmayi `400 ... expected to be an integer` ile reddediyordu (PR #40).
  assert.ok(
    ['text', 'textarea'].includes(q.type),
    `workload_kinds tipi "${q.type}" — serbest metin olmali, aksi halde AWX tip dogrulamasi 400 doner`
  );
  assert.equal(q.required, false, 'zorunlu olursa portalin GONDERMEDIGI her launch 400 alir');
  assert.equal(q.default, '', 'varsayilani olursa AWX gonderilmeyen alana deger enjekte eder');
});

// ── S9: PAKET DEGISTIYSE SURUM DE ARTAR ─────────────────────────────────────
//
// C3 uc sayinin BIRBIRIYLE esit oldugunu kilitliyordu ama hepsi ayni anda YANLIS
// olabilir: 2026-09-04'te runner'a dinamik tip kesfi eklendi (oc api-resources, WARN
// satirina `resource=` alani, api_absent/no_permission ayriminin yeniden tanimlanmasi)
// ve VERSION 3'te kaldi. Uc sayi da 3 oldugu icin C3 YESILDI — ama iki farkli paket
// ayni surumu tasiyordu ve AWX'te eski v3 kosarken portal uyusmazlik goremiyordu.
//
// Bu bekci runner'in ICERIGINI surume baglar: dosya degistiyse ozet tutmaz, test
// kizarir ve tek cikis yolu surumu artirip ozeti tazelemektir.
test('S9 runner degistiyse VERSION artmis ve manifest tazelenmis olmali', () => {
  const crypto = require('node:crypto');
  const manifestPath = path.join(APP, 'PACKAGE_MANIFEST');
  assert.ok(
    fs.existsSync(manifestPath),
    'PACKAGE_MANIFEST yok — surum ayrismasi yine sessiz kalir'
  );

  const manifest = read(manifestPath);
  const declaredVersion = /^version=(.+)$/m.exec(manifest)?.[1]?.trim();
  const declaredSha = /^runner_sha256=([0-9a-f]{64})$/m.exec(manifest)?.[1];
  assert.ok(declaredVersion, 'manifest`te version yok');
  assert.ok(declaredSha, 'manifest`te runner_sha256 yok');

  assert.equal(
    declaredVersion,
    read(path.join(APP, 'VERSION')).trim(),
    'manifest surumu VERSION dosyasiyla ayrismis'
  );

  const actualSha = crypto.createHash('sha256').update(fs.readFileSync(RUNNER)).digest('hex');
  assert.equal(
    actualSha,
    declaredSha,
    'scalex_runner.sh DEGISTI ama paket kimligi tazelenmedi. Yapilacak: ' +
      'VERSION / PACKAGE_VERSION / EXPECTED_PACKAGE_VERSION uclusunu ARTIR, ' +
      'sonra PACKAGE_MANIFEST icindeki runner_sha256`i yeni ozetle guncelle. ' +
      'Aksi halde AWX`teki bayat kopya ayni surumu bildirir ve uyusmazlik gorunmez.'
  );
});

// ── S10 — SURVEY SINIRLARI, PORTALIN URETEBILECEGI HER DEGERI KAPSAMALI ─────
//
// 2026-09-18 denetimi: survey `verify_fail_seconds` icin `max: 3600` diyordu ama
// portal `fail = butce × carpan` ile turetiyor. Butce 1800'u gecince turetilen
// deger tavani asiyor ve AWX launch'i 400 ile REDDEDIYOR — yani portalin ILAN
// ETTIGI araligin YARISI kullanilamazdi. Ariza `01_prepare.yml`deki sabit liste
// ile AYNI SINIF: bir katman, birlikte guncellenmemis bir dogrulama siniri.
//
// S7 yalnizca TIPE bakiyor (`Number(` zorunlu, `String(` yasak); min/max'a dokunan
// TEK BIR assert yoktu.
test('S10 survey min/max, config.cjs`in izin verdigi HER (butce x carpan) degerini kapsiyor', () => {
  const config = require('../../scalex/config.cjs');
  const spec = survey('scalex_run.survey.json').spec;
  const q = (name) => {
    const found = spec.find((x) => x.variable === name);
    assert.ok(found, `survey'de ${name} sorusu yok`);
    return found;
  };

  const T = config.TUNABLES;
  // Admin'in koyabilecegi EN GENIS is araligi = sert sinirlar.
  const enBuyukButce = T.SCALEX_VERIFY_TIMEOUT_MAX.hardMax;
  const enKucukButce = T.SCALEX_VERIFY_TIMEOUT_MIN.hardMin;
  const enBuyukCarpan = T.SCALEX_VERIFY_FAIL_MULTIPLIER.hardMax;

  for (const [name, altSinir, ustSinir] of [
    ['verification_timeout', enKucukButce, enBuyukButce],
    ['verify_warn_seconds', enKucukButce, enBuyukButce],
    // TURETILMIS DEGER: portal bunu carpanla uretiyor (launch.cjs).
    ['verify_fail_seconds', enKucukButce, enBuyukButce * enBuyukCarpan]
  ]) {
    const s = q(name);
    assert.ok(
      s.min <= altSinir,
      `${name}: survey min=${s.min}, portal ${altSinir} uretebiliyor — AWX 400 doner`
    );
    assert.ok(
      s.max >= Math.min(ustSinir, T.SCALEX_VERIFY_TIMEOUT_DEFAULT.hardMax),
      `${name}: survey max=${s.max}, portal ${ustSinir}'e kadar uretebiliyor — AWX 400 doner`
    );
  }

  // SOMUT SENARYO — soyut aritmetik degil, gercek arizanin kendisi.
  const butce = 1801;
  const fail = butce * T.SCALEX_VERIFY_FAIL_MULTIPLIER.fallback;
  assert.ok(
    q('verify_fail_seconds').max >= fail,
    `butce ${butce} sn -> verify_fail_seconds ${fail} sn, survey tavani ${q('verify_fail_seconds').max}`
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// PR-0 — OLCUM TABANI
//
// "ScaleX kesfi cok yavas" aylarca NEREDE yavas oldugu bilinmeden tartisildi.
// Asagidaki bekciler olcumun VAR ve ANLAMLI oldugunu kilitler; kaldiraclarin
// kendisi (probe kaldirma, birlesik `oc get`, cok-namespace) sonraki turlarda.
// ═══════════════════════════════════════════════════════════════════════════

// Sahte `oc` ile kesif kostur, ENV'i cagiran belirlesin. `runDiscovery` NS'i
// sabitliyor; T2 icin bos NS gerekiyor ve o testin var olus sebebi tam olarak
// "bos NS kabul ediliyor mu".
function runDiscoveryRaw(overrides) {
  const dir = stubDir();
  return execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'workloads',
      CLUSTER: 'orocplab2',
      JUMP_SERVER: 'orjump1',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'svcac',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'odeme-lab',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '999',
      ...overrides
    }
  });
}

// ── T1: KESIF KENDI SURESINI BILDIRIYOR ─────────────────────────────────────
//
// KORLUK PANZEHIRI: "TIMING gecen bir satir var mi" diye bakmak YETMEZ — satir
// basilip alanlari bos gelse de gecerdi. Burada portalin GERCEK ayristiricisi
// (`result.cjs`) kullanilir ve `elapsedMs`in SAYI oldugu dogrulanir. Ayrica
// `setup` + `discover` toplaminin `elapsed`i ASMADIGI sinanir: alanlar birbirine
// karisirsa (ya da hepsi ayni degeri tasirsa) bu tutmaz.
test('T1 kesif her modda kendi suresini bildiriyor (TIMING satiri)', () => {
  for (const mode of ['workloads', 'state', 'health']) {
    const items = runDiscovery(mode, mode === 'health' ? 'odeme-api' : '');
    const parsed = result.extractDiscoveryResult({
      scalex_discovery_result: { mode, items, clusters: ['orocplab2'] }
    });
    assert.ok(parsed, `${mode}: sonuc ayristirilamadi`);
    assert.equal(parsed.timing.length, 1, `${mode}: TIMING satiri sayisi`);

    const t = parsed.timing[0];
    assert.equal(t.cluster, 'orocplab2', `${mode}: cluster`);
    assert.equal(t.mode, mode, `${mode}: mod`);
    assert.equal(typeof t.elapsedMs, 'number', `${mode}: elapsed_ms sayi degil`);
    assert.equal(typeof t.setupMs, 'number', `${mode}: setup_ms sayi degil`);
    assert.equal(typeof t.discoverMs, 'number', `${mode}: discover_ms sayi degil`);
    assert.ok(
      t.setupMs + t.discoverMs <= t.elapsedMs + 1,
      `${mode}: setup(${t.setupMs}) + discover(${t.discoverMs}) > elapsed(${t.elapsedMs})`
    );
  }
});

// OLCUM BIR ARIZA DEGILDIR. `TIMING` satiri `INFO` statusunde olmali: `WARN`/`FAIL`
// olsaydi playbook'un sayaclarina girer, `overall_status`u `warning`e cevirir ve
// portalin `problems[]` listesinde "sorun" gibi gorunurdu.
test('T1b TIMING satiri INFO — sayaclara ve problems[]e karismaz', () => {
  const items = runDiscovery('workloads');
  const t = items.filter((i) => i.step === 'TIMING');
  assert.equal(t.length, 1);
  assert.equal(t[0].status, 'INFO', 'TIMING statusu INFO olmali');

  const parsed = result.extractDiscoveryResult({
    scalex_discovery_result: { mode: 'workloads', items, clusters: ['orocplab2'] }
  });
  assert.equal(
    parsed.problems.filter((p) => p.step === 'TIMING').length,
    0,
    'olcum satiri problems[] icine dusmemeli'
  );
});

// ── T1c: `workloads` MODU ONBELLEK ISABETINI BILDIRIYOR ─────────────────────
//
// Bu alan olmadan "kesif hizlandi" ile "bu sefer onbellek tuttu" ayirt edilemez;
// ikisini karistirmak, kazanci olmayan bir degisikligi basarili ilan ettirir.
// KORLUK PANZEHIRI: yalnizca `cached=yes` halini sinamak, alani SABIT `yes`
// yazarak da gecerdi — iki hal de sinanir.
test('T1c onbellek isabeti bildirilir (sicak/soguk AYIRT EDILEBILIR)', () => {
  const soguk = runDiscovery('workloads');
  const soguklar = soguk.filter((i) => i.step === 'TIMING');
  assert.match(soguklar[0].detail, /\bcached=no\b/, 'onbelleksiz kosuda cached=no bekleniyor');

  const sicakOut = runDiscoveryRaw({ SCALEX_EXTRA_KINDS: 'widgets.example.io' });
  const sicakSatir = sicakOut.split('\n').find((l) => l.includes(';TIMING;'));
  assert.ok(sicakSatir, 'sicak kosuda TIMING satiri yok');
  assert.match(sicakSatir, /\bcached=yes\b/, 'onbellek doluyken cached=yes bekleniyor');

  // Tip sayisi da GERCEKTEN degismeli: `kinds` sabit yazilsaydi bu tutmazdi.
  const sayi = (l) => Number(/\bkinds=(\d+)\b/.exec(l)[1]);
  assert.ok(
    sayi(sicakSatir) > sayi(soguklar[0].detail),
    `onbellekten gelen tip sayisi listeye eklenmeli (sicak=${sayi(sicakSatir)} soguk=${sayi(soguklar[0].detail)})`
  );
});

// ── T2: `capabilities` NAMESPACE'SIZ KOSAR ──────────────────────────────────
//
// URETIM ARIZASI: betigin girdi kurali `capabilities` modunda namespace'i
// BILEREK opsiyonel birakiyor ve `oc project` adimi da atlaniyordu; ama aradaki
// Kubernetes-adi dogrulamasi bos NS'i KOSULSUZ reddediyordu. Sonuc: yetenek
// onbellegini dolduran TEK mod hic calismadi, tablo bos kaldi ve her kesif soguk
// yolu kostu — yani "kesif yavas" sikayetinin dogrudan sebeplerinden biri.
test('T2 `capabilities` modu bos namespace ile INPUT hatasi vermez', () => {
  const out = runDiscoveryRaw({ DISCOVERY_MODE: 'capabilities', NS: '' });
  assert.ok(
    !/;INPUT;FAIL;/.test(out),
    `bos namespace ile capabilities INPUT hatasi verdi:\n${out}`
  );
  // Modun GERCEKTEN kostugunun kaniti: ozet satiri. Yalnizca "FAIL yok" demek,
  // betik hic bir sey yapmasa da gecerdi.
  assert.match(out, /;CAP_SUMMARY;/, 'capabilities modu ozet satirini basmadi');
});

// Dogrulamanin kendisi SILINMEDI: gecersiz bir namespace hala reddedilmeli.
// Bu ikinci assert olmadan T2, dogrulamayi tamamen kaldirarak da gecerdi.
test('T2b namespace dogrulamasi duruyor — gecersiz ad hala reddedilir', () => {
  const kotu = runDiscoveryRaw({ NS: 'Gecersiz_NS' });
  assert.match(kotu, /;INPUT;FAIL;.*Namespace failed/, 'gecersiz namespace reddedilmedi');
  // `capabilities` modunda da: istisna YALNIZCA bos degere ait.
  const kotuCap = runDiscoveryRaw({ DISCOVERY_MODE: 'capabilities', NS: 'Gecersiz_NS' });
  assert.match(
    kotuCap,
    /;INPUT;FAIL;.*Namespace failed/,
    'capabilities modunda gecersiz namespace de reddedilmeli'
  );
});

// ── T1d: ALANLAR GERCEKTEN OLCULUYOR (SABIT DEGIL) ──────────────────────────
//
// KORLUK PANZEHIRI — bu bekci bir mutasyon turunda dogdu: `setup_ms=0` diye
// SABITLEMEK T1'i kizartmiyordu (0 da bir sayidir ve `setup + discover <=
// elapsed` invaryanti hala tutuyordu). Burada sahte `oc` BILEREK yavaslatilir:
// once oturum acmada, sonra namespace taramasinda birer saniye. Iki alan da
// gecen sureyi GORMEK zorunda.
//
// 1 SANIYELIK gecikme sart: GNU olmayan bir `date`te betigin saati 1 saniye
// cozunurluklu calisir (bkz. `now_ms`) ve daha kisa bir gecikme 0 olarak
// olculebilirdi. `floor(t+1) >= floor(t)+1` her zaman dogru oldugu icin bu
// esik her iki saat kaynaginda da guvenli.
test('T1d setup ve kesif sureleri GERCEK gecen sureyi olcuyor', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-slow-'));
  const stub = [
    '#!/bin/bash',
    'case "$1" in',
    '  login) sleep 1; exit 0 ;;',
    '  project) exit 0 ;;',
    "  api-resources) printf 'deployments.apps\\n'; exit 0 ;;",
    '  auth) echo yes; exit 0 ;;',
    '  get)',
    '    case "$2" in',
    '      --raw) exit 1 ;;',
    // Namespace basina TEK kez cagrilir (disc_load_hpa): kesif tarafindaki
    // gecikmeyi tek noktadan verir.
    '      hpa) sleep 1; exit 0 ;;',
    "      deploy|deployment|deployments.apps) printf 'a|1|1|1|i||\\n'; exit 0 ;;",
    '      *) exit 0 ;;',
    '    esac ;;',
    'esac',
    'exit 0'
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'oc'), stub, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });
  const out = execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'workloads',
      CLUSTER: 'c1',
      JUMP_SERVER: 'j1',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'ns1',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1'
    }
  });
  const satir = out.split('\n').find((l) => l.includes(';TIMING;'));
  assert.ok(satir, 'TIMING satiri yok');
  const al = (ad) => Number(new RegExp(`\\b${ad}=(\\d+)\\b`).exec(satir)[1]);
  assert.ok(al('setup_ms') >= 900, `setup_ms gecen sureyi olcmuyor: ${satir}`);
  assert.ok(al('discover_ms') >= 900, `discover_ms gecen sureyi olcmuyor: ${satir}`);
  assert.ok(al('elapsed_ms') >= al('setup_ms'), `elapsed_ms setup'tan kucuk: ${satir}`);
});

// ═══════════════════════════════════════════════════════════════════════════
// PR-B — PROBE KALKTI, TEK COK-TIPLI `oc get`
//
// OLCULEN DARBOGAZ: tip basina ONCE probe (3'e kadar `oc get`), SONRA fetch.
// Probe'un tek isi "bu tipi listeleyebiliyor muyum"du ve cevabi fetch'in KENDI
// rc'si zaten veriyordu — eski kod onu `2>/dev/null || true` ile atiyordu.
// ═══════════════════════════════════════════════════════════════════════════

/** Sahte `oc`ye sayac takar; `oc` cagrilarinin TAMAMINI dondurur. */
function kesifCagrilari({ extraKinds = '', scanned = 'no', nsList = '', mutate = (x) => x } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-butce-'));
  const log = path.join(dir, 'calls.log');
  const stub = mutate(OC_STUB).replace(
    '#!/bin/bash\n',
    `#!/bin/bash\necho "$@" >> ${JSON.stringify(log)}\n`
  );
  fs.writeFileSync(path.join(dir, 'oc'), stub, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });
  const out = execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'workloads',
      CLUSTER: 'c',
      JUMP_SERVER: 'j',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: 'odeme-lab',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1',
      SCALEX_EXTRA_KINDS: extraKinds,
      SCALEX_EXTRA_KINDS_SCANNED: scanned,
      NS_LIST: nsList
    }
  });
  const cagrilar = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const izDosyasi = path.join(dir, 'iz.log');
  const iz = fs.existsSync(izDosyasi)
    ? fs.readFileSync(izDosyasi, 'utf8').split('\n').filter(Boolean)
    : [];
  const items = out
    .split('\n')
    .filter((l) => /^[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;[^;]*;.*$/.test(l))
    .map((l) => {
      const q = l.split(';');
      return { app: q[2], kind: q[3], step: q[4], status: q[5], detail: q.slice(6).join(';') };
    });
  return { cagrilar, items, out, iz };
}

// ── B1: CAGRI BUTCESI ───────────────────────────────────────────────────────
//
// OLCULDU (bu kutuk, alti bilinen tip + uc ekstra CRD):
//   once  -> soguk 23, sicak 25 cagri
//   sonra -> soguk 13, sicak 15
// Bastion uzerinden cagri basina ~150 ms; yani cluster+namespace basina ~1,5 sn.
//
// KORLUK PANZEHIRI: cagri sayisini dusurmenin EN KOLAY yolu ozelligi silmektir.
// Bu yuzden butce ile birlikte "alti tipin ALTISI da raporlandi" assert'i var.
test('B1 kesif cagri butcesi (probe kalkti, tek cok-tipli `oc get`)', () => {
  const soguk = kesifCagrilari();
  const sicak = kesifCagrilari({ extraKinds: 'kafkas.kafka.strimzi.io,widgets.a.io,gizmos.b.io' });

  const bicim = (r) => `${r.cagrilar.length} cagri:\n  ${r.cagrilar.join('\n  ')}`;
  assert.ok(soguk.cagrilar.length <= 15, `SOGUK butce asildi — ${bicim(soguk)}`);
  assert.ok(sicak.cagrilar.length <= 16, `SICAK butce asildi — ${bicim(sicak)}`);

  // Ozellik HALA CALISIYOR mu: alti tipin her biri icin rapor satiri.
  const kinds = new Set(
    soguk.items
      .filter((i) => i.step === 'WORKLOAD_KIND')
      .map((i) => /kind=([^\s]+)/.exec(i.detail)?.[1])
  );
  for (const k of ['deploy', 'sts', 'dc', 'rollout', 'ds', 'cronjob']) {
    assert.ok(kinds.has(k), `${k} icin rapor satiri yok — butce ozelligi silerek dusurulmus`);
  }
  // Ve gercek nesneler de listelenmis olmali.
  const adlar = new Set(soguk.items.filter((i) => i.step === 'WORKLOAD').map((i) => i.app));
  for (const a of ['odeme-api', 'kafka', 'eski-app', 'log-agent', 'gece-batch']) {
    assert.ok(adlar.has(a), `${a} listede yok — tarama gercekten calismiyor`);
  }
});

// ── B2: PROBE DONGUSU GERI GELMESIN ─────────────────────────────────────────
//
// Probe, AYNI tip icin birden fazla `oc get` demekti (aday adlari sirayla
// denenirdi). Artik kaynak adi envanterden cozulur ve tip basina EN FAZLA BIR
// cekim yapilir.
test('B2 ayni tip icin birden fazla `oc get` YAPILMIYOR (probe yok)', () => {
  const { cagrilar } = kesifCagrilari();
  const hedefler = cagrilar
    .filter((c) => /^get /.test(c) && !/^get --raw/.test(c))
    .map((c) => c.split(/\s+/)[1])
    .filter((t) => !['hpa', 'pdb', 'cm'].includes(t));
  const sayac = new Map();
  for (const h of hedefler) {
    for (const tek of h.split(',')) {
      sayac.set(tek, (sayac.get(tek) || 0) + 1);
    }
  }
  for (const [tip, n] of sayac) {
    assert.equal(n, 1, `${tip} icin ${n} kez \`oc get\` yapildi — probe dongusu geri gelmis`);
  }
});

// ── B3: HER TIP ICIN TAM OLARAK BIR RAPOR SATIRI ────────────────────────────
//
// DEGISMEZ KURAL. Cok tipli cagriya gecerken en kolay kaybedilecek sey buydu:
// bir tip hic satir uretmezse ya da geri dusus iki kez calisirsa, ekran
// "StatefulSet yok" ile "StatefulSet'e bakamadim"i ayirt edemez — ya da ayni
// tipi iki kez gosterir.
test('B3 taranan her tip icin TAM OLARAK BIR `WORKLOAD_KIND` satiri', () => {
  for (const extraKinds of ['', 'kafkas.kafka.strimzi.io,widgets.a.io']) {
    const { items } = kesifCagrilari({ extraKinds });
    const sayac = new Map();
    for (const i of items.filter((x) => x.step === 'WORKLOAD_KIND')) {
      const k = /kind=([^\s]+)/.exec(i.detail)?.[1];
      sayac.set(k, (sayac.get(k) || 0) + 1);
    }
    const beklenen = ['deploy', 'sts', 'dc', 'rollout', 'ds', 'cronjob'].concat(
      extraKinds ? extraKinds.split(',') : []
    );
    for (const k of beklenen) {
      assert.equal(sayac.get(k), 1, `kind=${k} icin ${sayac.get(k) ?? 0} rapor satiri (1 olmali)`);
    }
    // Fazlasi da olmamali: beklenmeyen bir tip satiri, atifin kaydigini gosterir.
    assert.deepEqual(
      [...sayac.keys()].filter((k) => !beklenen.includes(k)),
      [],
      'beklenmeyen tip icin rapor satiri var'
    );
  }
});

// ── B4: RBAC REDDI KISMI SONUCU OLDURMEZ ────────────────────────────────────
//
// Cok tipli `oc get` TEK bir tipte reddedilse bile rc=1 doner. Olcut RC olsaydi
// BASARIYLA listelenmis tiplerin ciktisi da atilirdi — bu depoda tam olarak bu
// hata yasandi ("tek tip patlayinca hepsi gitti").
test('B4 bir tipte RBAC reddi DIGER tiplerin sonucunu OLDURMUYOR', () => {
  const { items } = kesifCagrilari();
  const rollout = items.find((i) => i.step === 'WORKLOAD_KIND' && /kind=rollout\b/.test(i.detail));
  assert.ok(rollout, 'reddedilen tip icin rapor satiri yok');
  assert.equal(rollout.status, 'WARN');
  assert.match(rollout.detail, /reason=no_permission/);
  // ...ve ayni cagridaki digerleri YINE geldi.
  const adlar = new Set(items.filter((i) => i.step === 'WORKLOAD').map((i) => i.app));
  assert.ok(adlar.has('odeme-api'), 'reddedilen tip digerlerini de dusurmus');
  assert.ok(adlar.has('kafka'), 'reddedilen tip digerlerini de dusurmus');
});

// ── B5: ATIF KENDINI DOGRULUYOR ─────────────────────────────────────────────
//
// Cok tipli bir cagrida satirin tipini yalnizca `{.kind}` soyler. Bir `oc`
// surumu TypeMeta yazmazsa alan BOS gelir; naif bir kod satirlari SESSIZCE
// yanlis tipe yazardi. Burada `{.kind}` BILEREK bosaltilir ve betigin tekil
// cagrilara DUSTUGU, hem de bunu SOYLEDIGI dogrulanir.
test('B5 `{.kind}` bos gelirse tekil cagrilara DUSULUR ve SOYLENIR', () => {
  const { items, cagrilar } = kesifCagrilari({
    mutate: (stub) => stub.replace(/if \[ "\$COKLU" = "yes" \]; then/g, 'if false; then')
  });
  const uyari = items.find((i) => i.step === 'SCAN' && /reason=unattributed_rows/.test(i.detail));
  assert.ok(
    uyari,
    `atif kayinca geri dusus SESSIZ — portal \`problems[]\` ile gosteremez. SCAN satirlari: ${JSON.stringify(items.filter((i) => i.step === 'SCAN').map((i) => i.detail))}`
  );
  assert.equal(uyari.status, 'WARN', 'geri dusus WARN degil — problems[] listesine girmez');
  assert.match(uyari.detail, /combined_fallback=yes/, 'geri dususun kendisi yazilmamis');

  // Sonuc YINE DOGRU: tipler ve nesneler kaybolmadi.
  const adlar = new Set(items.filter((i) => i.step === 'WORKLOAD').map((i) => i.app));
  for (const a of ['odeme-api', 'kafka', 'log-agent', 'gece-batch']) {
    assert.ok(adlar.has(a), `geri dususte ${a} kayboldu`);
  }
  // Ve geri dusus GERCEKTEN tekil cagri yapti (yalnizca metin basmadi).
  assert.ok(
    cagrilar.some((c) => /^get statefulsets\.apps -n/.test(c)),
    'geri dusus duyuruldu ama tekil cagri YAPILMADI'
  );
});

// ── B6: `-o json` YASAK ─────────────────────────────────────────────────────
// AWX artifact tavani 4 MB, stdout esigi 1 MB. `-o json` bir namespace'in tum
// nesnelerini tasirdi; jsonpath satirlari TEK cikis yolu.
test('B6 kesif `-o json` kullanmiyor (AWX artifact tavani)', () => {
  const { cagrilar } = kesifCagrilari();
  for (const c of cagrilar) {
    assert.ok(!/-o\s+json\b/.test(c), `\`-o json\` kullanilmis: ${c}`);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// PR-C — ONBELLEK KENDI KENDINI DOLDURUR
//
// Tabloyu dolduran TEK yol Admin'deki elle "Tara" dugmesiydi; cogu kapsamda
// tablo BOS kaliyordu ve her kesif soguk yolu kosuyordu. Oysa `workloads`
// kesfi CRD listesini ZATEN hesapliyor — yalnizca kendi taramasinda kullanip
// atiyordu.
// ═══════════════════════════════════════════════════════════════════════════

/** D10'un CRD'li varyanti: envanterde `kafkas`, grup belgesinde `kafkas/scale`. */
function crdliStub(stub) {
  return stub
    .replace(
      /^ {6}printf 'deployments\.apps.*$/m,
      "      printf 'deployments.apps\\nstatefulsets.apps\\ndaemonsets.apps\\ncronjobs.batch\\nrollouts.argoproj.io\\nreplicasets.apps\\nkafkas.kafka.strimzi.io\\n'"
    )
    .replace(
      '      --raw) exit 1 ;;',
      [
        '      --raw)',
        '        case "$3" in',
        '          /apis/kafka.strimzi.io) echo \'{"groupVersion":"kafka.strimzi.io/v1beta2"}\'; exit 0 ;;',
        '          /apis/kafka.strimzi.io/v1beta2) echo \'{"resources":[{"name":"kafkas"},{"name":"kafkas/scale"}]}\'; exit 0 ;;',
        '          *) exit 1 ;;',
        '        esac ;;'
      ].join('\n')
    );
}

// ── SD1: KESIF YETENEK YAYINLAMAZ — ONU ARKA PLAN ISI DOLDURUR ───────────────
//
// PR-C'de soguk kesif, kendi hesapladigi CRD listesini `CAP_*` satirlariyla
// yayinliyordu. Enumerasyon kesiften CIKTI (uretimde 11-15 sn/cluster); artik
// kesifin yayinlayacagi bir liste YOK. Bos bir `CAP_SUMMARY` basmak ise
// TEHLIKELI olurdu: portal onu "tarandi, CRD yok" diye onbellege yazar ve
// gercek operator tiplerini SESSIZCE siler.
test('SD1 `workloads` kesfi yetenek satiri BASMAZ (bos liste onbellegi ezmesin)', () => {
  const { items } = kesifCagrilari({ mutate: crdliStub });
  assert.equal(
    items.filter((i) => i.step === 'CAP_KIND' || i.step === 'CAP_SUMMARY').length,
    0,
    'kesif yetenek satiri basiyor — enumerasyon yapmadigi icin liste BOS olur ve onbellegi ezer'
  );
  // IKINCI ASSERT SART: satir basmamanin en kolay yolu taramayi silmek.
  assert.ok(
    items.some((i) => i.step === 'WORKLOAD' && i.app === 'odeme-api'),
    'tarama kosmamis'
  );
});

// ── SD2: SICAK YOLDA DA YAYINLAMAZ ───────────────────────────────────────────
test('SD2 onbellek DOLUYKEN yetenek satiri yayinlanmaz (bayat liste kendini dogrulamasin)', () => {
  const { items } = kesifCagrilari({
    mutate: crdliStub,
    extraKinds: 'kafkas.kafka.strimzi.io'
  });
  assert.equal(
    items.filter((i) => i.step === 'CAP_KIND' || i.step === 'CAP_SUMMARY').length,
    0,
    'sicak yolda yetenek yeniden yayinlaniyor — bayat liste kendini dogrular'
  );
  // IKINCI ASSERT SART: yalnizca "CAP_KIND yok" demek, ozelligi tamamen
  // silerek de gecerdi. Tarama GERCEKTEN kosmus olmali.
  assert.ok(
    items.some((i) => i.step === 'WORKLOAD_KIND' && /kind=kafkas\./.test(i.detail)),
    'onbellekten gelen tip hic taranmamis'
  );
});

// ── SD3: "TARANDI AMA BOS" OLCUMDE SICAK SAYILIR ─────────────────────────────
//
// Enumerasyon kalktigi icin iki hal artik AYNI hizda; ama Admin paneli soguk/
// sicak kovalarini `cached` alanindan ayiriyor ve "arka plan taramasi bu
// cluster'i gordu mu" sorusunun cevabi o alan.
test('SD3 "tarandi ama BOS" olcumde onbellekli sayilir', () => {
  const soguk = kesifCagrilari({ mutate: crdliStub });
  const taranmisBos = kesifCagrilari({ mutate: crdliStub, scanned: 'yes' });
  const t = (r) => r.items.find((i) => i.step === 'TIMING');
  assert.match(t(soguk).detail, /cached=no/, 'onbelleksiz kosu SICAK sayilmis');
  assert.match(t(taranmisBos).detail, /cached=yes/, '"tarandi ama bos" olcumde SOGUK sayilmis');
  // Ve davranis GERILEMEDI: bilinen tipler yine raporlanmis olmali.
  const kinds = new Set(
    taranmisBos.items
      .filter((i) => i.step === 'WORKLOAD_KIND')
      .map((i) => /kind=([^\s]+)/.exec(i.detail)?.[1])
  );
  for (const k of ['deploy', 'sts', 'ds', 'cronjob']) {
    assert.ok(kinds.has(k), `${k} kaybolmus`);
  }
});

// ── SD4: ESKI PAKET KIRILMAZ ─────────────────────────────────────────────────
// Isaret AYRI bir ortam degiskeni; ortak degere konan bir isaret (`'-'`) eski
// bir pakette GERCEK bir tip adi sanilirdi.
test('SD4 "tarandi ama bos" isareti ORTAK degere konmamis', () => {
  const src = read(path.join(APP, 'tasks', 'discovery', '10_discover.yml'));
  const m = /^\s*SCALEX_EXTRA_KINDS:\s*"(.+)"\s*$/m.exec(src);
  assert.ok(m, 'SCALEX_EXTRA_KINDS satiri yok');
  assert.ok(
    !/['"]-['"]/.test(m[1]),
    'isaret degeri ORTAK degiskene konmus — eski paket onu tip adi sanar'
  );
  assert.match(src, /SCALEX_EXTRA_KINDS_SCANNED:/, 'ayri isaret degiskeni yok');
});

// ═══════════════════════════════════════════════════════════════════════════
// PR-H — KESIF KRITIK YOLUNDA ENUMERASYON YOK
//
// URETIMDE OLCULDU (2026-09-30, iki AWX isi): her kesif soguk yolu kosuyordu
// (`cached=no`), soguk yol API grubu basina bir `oc get --raw` (~50) + iki
// `oc api-resources` demekti ve cluster basina 11-15 sn tutuyordu. Bulunan
// "ekstra" tiplerin HEPSI ya `apps` tekrari ya platform altyapisiydi.
// ═══════════════════════════════════════════════════════════════════════════

// ── H1: KESIF CAGRI BUTCESI — SOGUK = SICAK ─────────────────────────────────
//
// KORLUK PANZEHIRI: cagri dusurmenin en kolay yolu ozelligi silmek. Butceyle
// birlikte alti tipin raporu ve gercek nesnelerin listesi de dogrulanir (B1).
// Stub `--raw` ve `api-resources`a CEVAP VERIR (crdliStub) — cevap vermeyen
// stub, enumerasyonun maliyetini gizliyordu (D12'nin dersi).
test('H1 kesif `--raw` ve `api-resources` CAGIRMIYOR; soguk yol sicak kadar ucuz', () => {
  // `oc version --client` YEREL (ikili secimi, `resolve_oc_binary`): aga cikmaz,
  // butceye sayilmaz.
  const agda = (r) => ({
    ...r,
    cagrilar: r.cagrilar.filter((c) => !/^version --client\b/.test(c))
  });
  const soguk = agda(kesifCagrilari({ mutate: crdliStub }));
  const sicak = agda(kesifCagrilari({ mutate: crdliStub, extraKinds: 'kafkas.kafka.strimzi.io' }));
  const bicim = (r) => `${r.cagrilar.length} cagri:\n  ${r.cagrilar.join('\n  ')}`;

  for (const [ad, r] of [
    ['soguk', soguk],
    ['sicak', sicak]
  ]) {
    assert.equal(
      r.cagrilar.filter((c) => /^get --raw\b/.test(c)).length,
      0,
      `${ad} kesifte \`oc get --raw\` var — enumerasyon kritik yola geri donmus. ${bicim(r)}`
    );
    assert.equal(
      r.cagrilar.filter((c) => /^api-resources\b/.test(c)).length,
      0,
      `${ad} kesifte \`oc api-resources\` var (istemci tarafi 1-3 sn). ${bicim(r)}`
    );
  }
  // login + project + (hpa, pdb, cm, birlesik get) = 6. Precheck'e ozgu
  // `version` ve kesifte artik yapilmayan `can-i`ler YOK.
  assert.ok(soguk.cagrilar.length <= 6, `SOGUK butce asildi — ${bicim(soguk)}`);
  // Onbellekten gelen her ekstra tip TEK cagri (KIND'i bilinmedigi icin tekil).
  assert.ok(sicak.cagrilar.length <= 7, `SICAK butce asildi — ${bicim(sicak)}`);
  assert.equal(
    soguk.cagrilar.filter((c) => /^auth can-i\b/.test(c)).length,
    0,
    `kesifte \`oc auth can-i\` on kontrolu geri gelmis — \`get\`in kendisi ayni cevabi veriyor. ${bicim(soguk)}`
  );
});

// ── H2: API YOKLUGU TEK CAGRIYLA COZULUR, TEKIL CAGRILARA DUSMEZ ─────────────
//
// Argo Rollouts kurulu olmayan bir cluster'da birlesik cagri HIC satir basmaz.
// Naif geri dusus alti tekil cagri yapardi; betik yok tipi hata metninden
// ayiklayip kalanla BIR kez daha dener.
test('H2 API`si olmayan tip birlesik cagriyi tekil cagrilara DUSURMEZ', () => {
  const { cagrilar, items } = kesifCagrilari({
    mutate: (stub) =>
      stub.replace(/^ {12}rollout\|rollouts\|rollouts\.argoproj\.io\)\n[\s\S]*?_RC=1 ;;\n/m, '')
  });
  const getler = cagrilar.filter((c) => /^get /.test(c) && !/^get (hpa|pdb|cm)\b/.test(c));
  assert.equal(
    getler.length,
    2,
    `yok tip icin ${getler.length} is yuku cagrisi (2 olmali):\n  ${getler.join('\n  ')}`
  );
  assert.ok(!getler[1].includes('rollouts'), `ikinci deneme yok tipi hala istiyor: ${getler[1]}`);
  const r = items.find((i) => i.step === 'WORKLOAD_KIND' && /kind=rollout\b/.test(i.detail));
  assert.ok(r, 'yok tip icin rapor satiri yok');
  assert.match(r.detail, /reason=api_absent/, 'yok tip "yetki yok" diye raporlandi');
  // Bu bir GERI DUSUS degil: uyari basilmaz.
  assert.equal(
    items.filter((i) => i.step === 'SCAN').length,
    0,
    'API yoklugu geri dusus diye raporlanmis'
  );
});

// ── H3: TEKRAR EDEN VE ALTYAPI TIPLERI SUZULUR ──────────────────────────────
//
// URETIMDE GORULDU: `statefulsets.apps`, `replicasets.apps` ekstra tip diye
// yeniden taraniyor, `alertmanagers.monitoring.coreos.com` gibi altyapi
// CRD'leri her kesifte `no_permission` basiyordu. Onbellek BAYAT olabilir —
// suzgec onbellekten gelen listeye de uygulanmali.
//
// KORLUK PANZEHIRI: hepsini atan bir suzgec de "tekrar yok" der. Gercek bir
// operator tipi (kafkas) KORUNMALI.
test('H3 onbellekteki tekrar/altyapi tipleri taranmaz, gercek operator tipi korunur', () => {
  const { items } = kesifCagrilari({
    extraKinds:
      'statefulsets.apps,replicasets.apps,alertmanagers.monitoring.coreos.com,' +
      'controlplanemachinesets.machine.openshift.io,kafkas.kafka.strimzi.io'
  });
  const raporlar = items
    .filter((i) => i.step === 'WORKLOAD_KIND')
    .map((i) => /kind=([^\s]+)/.exec(i.detail)?.[1]);
  for (const yasak of [
    'statefulsets.apps',
    'replicasets.apps',
    'alertmanagers.monitoring.coreos.com',
    'controlplanemachinesets.machine.openshift.io'
  ]) {
    assert.ok(!raporlar.includes(yasak), `${yasak} hala ekstra tip diye taraniyor`);
  }
  assert.ok(raporlar.includes('kafkas.kafka.strimzi.io'), 'gercek operator tipi de suzulmus');
  // Bilinen sts TEK kez raporlanir (tekrar yok).
  assert.equal(raporlar.filter((k) => k === 'sts').length, 1);
});

// ── H3b: ENUMERASYON (capabilities) DA AYNI SUZGECTEN GECER ──────────────────
//
// ASIL HATA: `controllerrevisions.apps` gibi atlanmayan tek bir kaynak `apps`
// grubunu taratiyor ve grubun BUTUN `*/scale` kaynaklari yayiliyordu.
test('H3b `capabilities` `apps` grubunun tiplerini ekstra diye YAYINLAMAZ', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-caps-'));
  const stub = [
    '#!/bin/bash',
    'case "$1" in',
    '  login|project) exit 0 ;;',
    "  api-resources) printf 'deployments.apps\\ncontrollerrevisions.apps\\nkafkas.kafka.strimzi.io\\nalertmanagers.monitoring.coreos.com\\n'; exit 0 ;;",
    '  auth) echo yes; exit 0 ;;',
    '  get)',
    '    case "$3" in',
    '      /apis) exit 1 ;;',
    '      /apis/apps) echo \'{"groupVersion":"apps/v1"}\'; exit 0 ;;',
    '      /apis/apps/v1) echo \'{"resources":[{"name":"deployments/scale"},{"name":"statefulsets/scale"},{"name":"replicasets/scale"}]}\'; exit 0 ;;',
    '      /apis/kafka.strimzi.io) echo \'{"groupVersion":"kafka.strimzi.io/v1beta2"}\'; exit 0 ;;',
    '      /apis/kafka.strimzi.io/v1beta2) echo \'{"resources":[{"name":"kafkas/scale"}]}\'; exit 0 ;;',
    '      /apis/monitoring.coreos.com) echo \'{"groupVersion":"monitoring.coreos.com/v1"}\'; exit 0 ;;',
    '      /apis/monitoring.coreos.com/v1) echo \'{"resources":[{"name":"alertmanagers/scale"}]}\'; exit 0 ;;',
    '    esac',
    '    exit 1 ;;',
    'esac',
    'exit 0'
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'oc'), stub, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'curl'), CURL_STUB, { mode: 0o755 });
  const out = execFileSync('bash', [RUNNER], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      SCALEX_PHASE: 'discover',
      DISCOVERY_MODE: 'capabilities',
      CLUSTER: 'c1',
      JUMP_SERVER: 'j1',
      API_URL: 'https://api.lab:6443',
      OCP_USERNAME: 'u',
      ...sirAyari('OCP_PASSWORD'),
      OCP_OC_PATHS: path.join(dir, 'oc'),
      NS: '',
      APP_RAW: '',
      ACTION: '',
      TLS_VERIFY: 'false',
      JOB_ID: '1'
    }
  });
  const kinds = out
    .split('\n')
    .filter((l) => l.includes(';CAP_KIND;'))
    .map((l) => /kind=([^\s;]+)/.exec(l)?.[1]);
  assert.deepEqual(
    kinds,
    ['kafkas.kafka.strimzi.io'],
    `yayinlanan ekstra tipler: ${JSON.stringify(kinds)}`
  );
});

// ── H4: NAMESPACE OKUMALARI VE ILK TARAMA AYNI ANDA ─────────────────────────
//
// SURE OLCULMUYOR (bkz. eski PD1'in dersi: duvar saati esigi makine yukunu
// olcer). IC ICE GECME olculur: HPA okumasi bir saniye uyur ve giris/cikis izi
// birakir; birlesik is yuku cagrisi da iz birakir. Paralelse is yuku cagrisi
// HPA'nin BASLAMASI ile BITISI ARASINDA gorunur; seri kosuda gorunemez.
test('H4 hpa/pdb/cm okumalari ve birlesik tarama CAKISTIRILIYOR', () => {
  const izSatiri = (ad) => `printf '${ad}\\n' >> "$(dirname "$0")/iz.log"`;
  const yavas = (stub) =>
    stub
      .replace(
        "      hpa) printf 'odeme-api\\n'; exit 0 ;;",
        `      hpa) ${izSatiri('HPA_START')}; sleep 1; ${izSatiri('HPA_END')}; printf 'odeme-api\\n'; exit 0 ;;`
      )
      .replace(
        '        COKLU=no\n',
        `        case "$2" in *,*) ${izSatiri('WL')} ;; esac\n        COKLU=no\n`
      );
  const { iz, items } = kesifCagrilari({ mutate: yavas });
  const bas = iz.indexOf('HPA_START');
  const son = iz.indexOf('HPA_END');
  const wl = iz.indexOf('WL');
  assert.ok(bas >= 0, `iz eksik: ${JSON.stringify(iz)}`);
  assert.ok(son > bas, `iz eksik: ${JSON.stringify(iz)}`);
  assert.ok(wl >= 0, `iz eksik: ${JSON.stringify(iz)}`);
  assert.ok(
    wl < son,
    `birlesik tarama HPA okumasi bittikten SONRA kosmus (seri): ${JSON.stringify(iz)}`
  );
  // KORLUK PANZEHIRI: paralellik sonucu BOZMAMALI — HPA bilgisi satira islenmis.
  const odeme = items.find((i) => i.step === 'WORKLOAD' && i.app === 'odeme-api');
  assert.match(odeme.detail, /\bhpa=yes\b/, 'paralel okumada HPA bilgisi kaybolmus');
});

// ── H5: COK NAMESPACE'TE DURUM KAYITLARI NAMESPACE'E OZGU ────────────────────
//
// PR-E'DEN KALAN HATA (2026-09-30'da bulundu): `disc_load_states` bir kez
// yuklenip bayrakla korunuyordu ve bayrak namespace degisince SIFIRLANMIYORDU.
// Ikinci namespace, ILKININ durum kayitlarini kullaniyordu: ns-b'deki bir
// uygulama ns-a'daki kayit yuzunden "durdurulmus, onceki replica 3" gorunurdu.
test('H5 ikinci namespace ilkinin durum kayitlarini KULLANMAZ', () => {
  const { items } = kesifCagrilari({
    nsList: 'ns-a,ns-b',
    mutate: (stub) =>
      stub.replace(
        "        printf 'scalex-state-odeme-api|odeme-api|deploy|3|scaled_down|2026-09-01T08:00:00Z|Gokce Iscen|31337\\n'",
        '        [ "$4" = ns-a ] && printf \'scalex-state-odeme-api|odeme-api|deploy|3|scaled_down|2026-09-01T08:00:00Z|Gokce Iscen|31337\\n\''
      )
  });
  const odeme = (ns) =>
    items.find(
      (i) =>
        i.step === 'WORKLOAD' &&
        i.app === 'odeme-api' &&
        new RegExp(`namespace=${ns}\\b`).test(i.detail)
    );
  assert.match(odeme('ns-a').detail, /state_phase=scaled_down/, 'ns-a kendi kaydini okuyamamis');
  assert.match(
    odeme('ns-b').detail,
    /state_phase=-/,
    `ns-b, ns-a'nin durum kaydini tasiyor: ${odeme('ns-b').detail}`
  );
});

// ── H6: KURULUMDA DOGRULANAN NAMESPACE IKINCI KEZ SORULMAZ ──────────────────
test('H6 ilk namespace icin `oc project` bir kez; digerleri icin yine sorulur', () => {
  const { cagrilar } = kesifCagrilari({ nsList: 'odeme-lab,ns-b' });
  const proj = (ns) => cagrilar.filter((c) => c === `project ${ns}`).length;
  assert.equal(proj('odeme-lab'), 1, 'kurulumda dogrulanan namespace ikinci kez soruluyor');
  // KORLUK PANZEHIRI: dogrulamayi tamamen silmek de "bir kez"i saglar.
  assert.equal(proj('ns-b'), 1, 'diger namespace erisim kontrolunden gecmiyor');
});

// ── H7: KESIF API'YE AYRICA CURL ATMAZ; LOGIN DUSERSE TESHIS EDER ────────────
test('H7 kesifte curl yalnizca login dusunce kosar (teshis korunur)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scalex-curl-'));
  const izCurl = path.join(dir, 'curl.log');
  const calistir = (loginRc, curlRc) => {
    fs.writeFileSync(
      path.join(dir, 'oc'),
      OC_STUB.replace(
        '  login|project) exit 0 ;;',
        `  login) exit ${loginRc} ;;\n  project) exit 0 ;;`
      ),
      { mode: 0o755 }
    );
    fs.writeFileSync(
      path.join(dir, 'curl'),
      `#!/bin/bash\necho x >> ${JSON.stringify(izCurl)}\nexit ${curlRc}\n`,
      { mode: 0o755 }
    );
    fs.rmSync(izCurl, { force: true });
    const out = execFileSync('bash', [RUNNER], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        SCALEX_PHASE: 'discover',
        DISCOVERY_MODE: 'workloads',
        CLUSTER: 'c',
        JUMP_SERVER: 'j',
        API_URL: 'https://api.lab:6443',
        OCP_USERNAME: 'u',
        ...sirAyari('OCP_PASSWORD'),
        OCP_OC_PATHS: path.join(dir, 'oc'),
        NS: 'odeme-lab',
        APP_RAW: '',
        ACTION: '',
        TLS_VERIFY: 'false',
        JOB_ID: '1'
      }
    });
    return {
      out,
      curl: fs.existsSync(izCurl)
        ? fs.readFileSync(izCurl, 'utf8').split('\n').filter(Boolean).length
        : 0
    };
  };
  const basarili = calistir(0, 0);
  assert.equal(
    basarili.curl,
    0,
    'basarili kesifte curl kosuyor — login zaten erisilebilirligi kanitliyor'
  );
  const ulasilamaz = calistir(1, 7);
  assert.match(ulasilamaz.out, /;API;FAIL;/, 'login dustugunde API teshisi yapilmiyor');
  const kimlik = calistir(1, 0);
  assert.match(
    kimlik.out,
    /;LOGIN;FAIL;/,
    'API erisilebilirken login hatasi LOGIN diye raporlanmiyor'
  );
  assert.doesNotMatch(kimlik.out, /;API;FAIL;/);
});

// ═══════════════════════════════════════════════════════════════════════════
// PR-E — TEK ISTE COK NAMESPACE
//
// OLCULEN TABAN: `namespace` TEKILDI, yani "3 namespace" = 3 AYRI AWX isi = AWX
// sabit maliyeti (kuyruk + SSH + `oc login`) UC KEZ. `oc` cagrilarini sifira
// indirsen bile 3 x ~6 sn = ~18 sn taban kaliyordu; kullanicinin ≤20 sn hedefi
// bu olmadan TUTMUYOR.
//
// EN BUYUK RISK HIZ DEGIL SESSIZ VERI KAYBI: `putApps` gorulmeyen uygulamalari
// `is_deleted=1` yapiyor. B namespace'inin is yuklerini A altina yazmak, B'nin
// katalogunu KOMPLE silerdi.
// ═══════════════════════════════════════════════════════════════════════════

// ── E1: TEK LOGIN, UC NAMESPACE ─────────────────────────────────────────────
test('E1 uc namespace TEK oturumda taranir (login bir kez)', () => {
  const { cagrilar, items } = kesifCagrilari({ nsList: 'ns-a,ns-b,ns-c' });

  // ASIL KAZANC: oturum acma IS BASINA, namespace basina DEGIL.
  assert.equal(
    cagrilar.filter((c) => /^login /.test(c)).length,
    1,
    'namespace basina yeniden login yapiliyor — cok namespace`in tum kazanci buydu'
  );
  // Envanter kesifte HIC okunmaz (bkz. H1) — namespace sayisiyla da carpilamaz.
  assert.equal(
    cagrilar.filter((c) => /^api-resources/.test(c)).length,
    0,
    'kesifte envanter okunuyor — en pahali adim kritik yola geri donmus'
  );
  // Her namespace GERCEKTEN taranmis olmali.
  for (const ns of ['ns-a', 'ns-b', 'ns-c']) {
    assert.ok(
      cagrilar.some((c) => new RegExp(`^project ${ns}$`).test(c)),
      `${ns} icin \`oc project\` yapilmamis — namespace atlanmis`
    );
    assert.ok(
      items.some((i) => i.step === 'TIMING' && new RegExp(`namespace=${ns}\\b`).test(i.detail)),
      `${ns} icin olcum satiri yok`
    );
  }
});

// ── E2: SATIRLAR NAMESPACE TASIYOR ──────────────────────────────────────────
//
// BU BEKCININ VAR OLUS SEBEBI: satirda namespace olmadan portal tek bir kapsam
// degeri kullanmak zorunda kalir ve `putApps` B'nin katalogunu siler.
test('E2 her is yuku satiri KENDI namespace`ini tasiyor', () => {
  const { items } = kesifCagrilari({ nsList: 'ns-a,ns-b' });
  const yukler = items.filter((i) => i.step === 'WORKLOAD' && i.status === 'OK');
  assert.ok(yukler.length >= 2, 'is yuku satiri gelmedi');
  for (const w of yukler) {
    assert.match(w.detail, /\bnamespace=(ns-a|ns-b)\b/, `satir namespace tasimiyor: ${w.detail}`);
  }
  // Ve IKI namespace'in de satiri var — biri sessizce kaybolmamis.
  const nsler = new Set(yukler.map((w) => /\bnamespace=([^\s]+)/.exec(w.detail)[1]));
  assert.deepEqual([...nsler].sort(), ['ns-a', 'ns-b']);

  // TIP RAPORLARI da namespace tasimali: `scalex_rbac_findings` tablosu
  // UNIQUE(env,tenant,cluster,namespace,kind) — namespace olmadan B'nin eksigi
  // A'nin satirina yazilirdi.
  for (const k of items.filter((i) => i.step === 'WORKLOAD_KIND')) {
    assert.match(
      k.detail,
      /\bnamespace=(ns-a|ns-b)\b/,
      `tip raporu namespace tasimiyor: ${k.detail}`
    );
  }
});

// ── E3: AYNI AD IKI NAMESPACE'TE TEK SATIRA COKMEZ ──────────────────────────
//
// PLANIN ACIKCA UYARDIGI RISK. `odeme-api` iki namespace'te de var; portalin
// ayristiricisi onlari AYRI satir olarak tutmali.
test('E3 iki namespace`teki AYNI ad tek satira COKMEZ', () => {
  const { items } = kesifCagrilari({ nsList: 'ns-a,ns-b' });
  const parsed = result.extractDiscoveryResult({
    scalex_discovery_result: {
      mode: 'workloads',
      namespace: 'ns-a',
      namespaces: ['ns-a', 'ns-b'],
      items,
      clusters: ['c']
    }
  });
  const odeme = (parsed.workloads || []).filter((w) => w.name === 'odeme-api');
  assert.equal(odeme.length, 2, `ayni ad ${odeme.length} satira dusmus (2 olmali)`);
  assert.deepEqual(odeme.map((w) => w.namespace).sort(), ['ns-a', 'ns-b']);
  // Ve taranan namespace listesi de dogru gelmeli — katalog supurmesi buna bakar.
  assert.deepEqual(parsed.namespaces, ['ns-a', 'ns-b']);
});

// ── E4: BIR NAMESPACE DUSERSE DIGERLERI DUSMEZ ──────────────────────────────
//
// "Tek tip patlayinca hepsi gitti" hatasinin namespace surumu. Erisilemez tek
// bir namespace, ayni isteki digerlerinin sonucunu da goturmemeli.
test('E4 erisilemez bir namespace DIGERLERINI dusurmez', () => {
  const { items } = kesifCagrilari({
    nsList: 'ns-a,yok-ns,ns-b',
    mutate: (stub) =>
      stub.replace(
        '  login|project) exit 0 ;;',
        '  login) exit 0 ;;\n  project) case "$2" in yok-ns) exit 1 ;; *) exit 0 ;; esac ;;'
      )
  });
  const fail = items.find((i) => i.step === 'NAMESPACE' && i.status === 'FAIL');
  assert.ok(fail, 'erisilemez namespace icin FAIL satiri yok — sessizce atlanmis');
  assert.match(
    fail.detail,
    /namespace=yok-ns\b/,
    'FAIL satiri hangi namespace oldugunu soylemiyor'
  );

  const nsler = new Set(
    items
      .filter((i) => i.step === 'WORKLOAD' && i.status === 'OK')
      .map((w) => /\bnamespace=([^\s]+)/.exec(w.detail)[1])
  );
  assert.deepEqual([...nsler].sort(), ['ns-a', 'ns-b'], 'saglam namespace`ler de dusmus');
});

// ── E5: GERIYE UYUM — `NS_LIST` GELMEZSE ────────────────────────────────────
test('E5 `NS_LIST` bos gelirse davranis BIREBIR eskisi gibi', () => {
  const tek = kesifCagrilari();
  const acik = kesifCagrilari({ nsList: 'odeme-lab' });
  const sadelestir = (r) =>
    r.items
      .filter((i) => i.step === 'WORKLOAD' || i.step === 'WORKLOAD_KIND')
      .map((i) => `${i.step}|${i.app}|${i.kind}|${i.status}`)
      .sort();
  assert.deepEqual(sadelestir(tek), sadelestir(acik), '`NS_LIST` yoksa davranis degismis');
  assert.equal(
    tek.items.filter((i) => i.step === 'TIMING').length,
    1,
    'tek namespace`te birden fazla olcum satiri var'
  );
});
