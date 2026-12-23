// server/app-hub/__tests__/app-hub.test.js - AH1..AH10 (2026-11-08).
//
// Kilitler:
//   * Oturum acan herkes (Admin disi dahil) tum uclara ulasir (2026-12-16 kullanici karari); oturumsuz 401.
//   * JVM env degerleri betikte maskelenir; secretKeyRef / configMapKeyRef degeri okunmaz;
//     JVM disi env (DB_PASSWORD gibi) hic yazilmaz. Portal ikinci kez maskeler.
//   * Betik SALT OKUNUR: oc login + oc get disinda oc alt komutu yok.
//   * Playbook: '#' yorum yok, kimlik gorevleri no_log, set_stats fail'den once.
//   * OLCULEMEDI != YOK: okunamayan kaynak hata alaniyla doner, bos liste gibi degil.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { spawnSync } = require('node:child_process');
const express = require('express');
const { sahteSir, adDeger } = require('../../__tests__/fixtures/sahte-sir.cjs');
// Sizinti nobetcisi sahte sirlar her kosuda uretilir (repoda sabit sir yok).
const SS = {
  g1: sahteSir('gizli1'),
  tok: sahteSir('abc'),
  cok: sahteSir('cokgizli'),
  cm: sahteSir('havuz'),
  ocp: sahteSir()
};

const ROOT = path.join(__dirname, '..', '..', '..');
const BETIK = path.join(
  ROOT,
  'server',
  'ansible',
  'playbooks',
  'bmw_portal',
  'app_hub',
  'files',
  'app_hub_ocp.sh'
);
const PLAYBOOK =
  process.env.APP_HUB_PLAYBOOK ||
  path.join(ROOT, 'server', 'ansible', 'playbooks', 'bmw_portal', 'app_hub', 'app_hub_ocp.yml');

function sahte(yol, exp) {
  const m = new Module(yol, null);
  m.loaded = true;
  m.exports = exp;
  require.cache[yol] = m;
}

const bashVar =
  spawnSync('bash', ['-c', 'command -v awk timeout cut >/dev/null && echo ok'], {
    encoding: 'utf8'
  }).stdout.trim() === 'ok';
const ansibleVar = spawnSync('ansible-playbook', ['--version'], { encoding: 'utf8' }).status === 0;

function sahteOcKur() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apphub-oc-'));
  const oc = path.join(dir, 'oc');
  const T = '\t';
  const dep = [
    [
      'OBJ',
      'Deployment',
      'musteri-api',
      '3',
      '2',
      '3',
      '2',
      'RollingUpdate',
      'musteri-api',
      '2026-01-01T00:00:00Z'
    ].join(T),
    ['CONT', '-', '-', 'app', 'registry/x:1.2', '500m', '1Gi', '1', '2Gi'].join(T),
    [
      'ENVRAW',
      'app',
      'JAVA_OPTS',
      'deger',
      `-Xmx1g -XX:+UseG1GC -Dspring.profiles.active=prod -Ddb.password=${SS.g1} -Dfoo=bar --token=${SS.tok} -Duser.timezone=Europe/Istanbul`
    ].join(T),
    ['ENVRAW', 'app', 'DB_PASSWORD', 'deger', SS.cok].join(T),
    ['ENVRAW', 'app', 'JAVA_TOOL_OPTIONS', 'ref', 'secret:jto-secret'].join(T),
    ['ENVRAW', 'app', 'OTHER', 'deger', 'x'].join(T),
    'VOL\tmusteri-api-cfg',
    'VOL\tmusteri-api-cfg',
    'SEL\tapp=musteri-api,',
    ''
  ].join('\n');
  const pods = [
    ['POD', 'musteri-api-1', 'Running', 'worker-01', 'RCRC', '1,2,', '2026-11-08T08:00:00Z'].join(
      T
    ),
    ['POD', 'musteri-api-2', 'Pending', '-', 'C', '0,', '-'].join(T),
    ''
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'dep.txt'), dep);
  fs.writeFileSync(path.join(dir, 'pods.txt'), pods);
  const uygulamaAyari = JSON.stringify({
    'veri.primary.url': SS.cm,
    'veri.primary.hikari.maximum-pool-size': 15,
    'veri.primary.hikari.password': SS.cm
  });
  fs.writeFileSync(
    path.join(dir, 'cm.txt'),
    `${['CMRAW', 'application.json', JSON.stringify(uygulamaAyari)].join(T)}\n`
  );
  fs.writeFileSync(path.join(dir, 'calls.txt'), '');
  fs.writeFileSync(
    oc,
    [
      '#!/bin/bash',
      `D="${dir.replace(/\\/g, '/')}"`,
      'echo "$1 $2" >> "$D/calls.txt"',
      'case "$1" in',
      '  login) : > "$KUBECONFIG"; [ -n "${APP_HUB_FAKE_SLEEP:-}" ] && sleep "$APP_HUB_FAKE_SLEEP"; exit 0 ;;',
      '  get)',
      '    if [ "${APP_HUB_FAKE_TIMEOUT_KIND:-}" = "$2" ]; then echo "command timed out" >&2; exit 124; fi',
      '    if [ "${APP_HUB_FAKE_FAIL_KIND:-}" = "$2" ]; then echo "Error from server (Forbidden): $2 is forbidden" >&2; exit 1; fi',
      '    case "$2" in',
      '      deployment) cat "$D/dep.txt" ;;',
      '      rollouts.argoproj.io) echo "error: the server doesn\'t have a resource type \\"rollouts\\"" >&2; exit 1 ;;',
      '      pods) cat "$D/pods.txt" ;;',
      '      configmap) cat "$D/cm.txt" ;;',
      '      *) : ;;',
      '    esac ;;',
      '  *) echo "beklenmeyen: $*" >&2; exit 9 ;;',
      'esac',
      ''
    ].join('\n')
  );
  fs.chmodSync(oc, 0o700);
  return { dir, oc };
}

function betikKos(env, sureSiniri = false) {
  const { dir, oc } = sahteOcKur();
  const oturumDizini = fs.mkdtempSync('/tmp/app-hub-test-');
  const kubeconfig = path.join(oturumDizini, 'c1-musteri.kubeconfig');
  try {
    const betik = BETIK.replace(/\\/g, '/');
    const r = spawnSync(
      sureSiniri ? 'timeout' : 'bash',
      sureSiniri ? ['-k', '5', '1', 'bash', betik] : [betik],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          OC_BIN: oc.replace(/\\/g, '/'),
          OCP_URL: 'https://api.x:6443',
          OCP_USER: 'u',
          ...adDeger('OCP_PASS', SS.ocp),
          NS: 'musteri',
          APP: 'musteri-api',
          KUBECONFIG: kubeconfig,
          ...env
        }
      }
    );
    assert.deepEqual(fs.readdirSync(oturumDizini), [], 'betik oturum dizininde dosya birakti');
    return { ...r, calls: fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8') };
  } finally {
    fs.rmSync(oturumDizini, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test(
  'AH1 betik: JVM env maskelenir, JVM disi env ve referans degeri yazilmaz',
  { skip: !bashVar && 'bash/awk yok' },
  () => {
    const r = betikKos({});
    assert.equal(r.status, 0, r.stderr);
    const satir = r.stdout.split('\n');
    const env = satir.filter((l) => l.startsWith('ENV\t'));
    assert.equal(env.length, 2, `ENV satirlari: ${env.join(' | ')}`);
    const jo = env.find((l) => l.split('\t')[4] === 'JAVA_OPTS');
    assert.ok(jo, 'JAVA_OPTS yok');
    const deger = jo.split('\t').slice(6).join('\t');
    assert.ok(deger.includes('-Xmx1g'), deger);
    assert.ok(deger.includes('-XX:+UseG1GC'), deger);
    assert.ok(deger.includes('-Dspring.profiles.active=prod'), 'beyaz listedeki deger kapandi');
    assert.ok(deger.includes('-Duser.timezone=Europe/Istanbul'), deger);
    assert.ok(deger.includes('-Ddb.password=***'), 'parola maskelenmedi');
    assert.ok(deger.includes('-Dfoo=***'), 'beyaz liste disi -D acik kaldi');
    for (const sir of [SS.g1, SS.tok, SS.cok, 'bar']) {
      assert.ok(!r.stdout.includes(sir), `sir sizdi: ${sir}`);
    }
    const jto = env.find((l) => l.split('\t')[4] === 'JAVA_TOOL_OPTIONS');
    assert.equal(jto.split('\t')[5], 'ref');
    assert.ok(!satir.some((l) => l.includes('DB_PASSWORD')), 'JVM disi env yazildi');
  }
);

test(
  'AH2 betik: tur, pod -> node, rollout CRD yoksa NOTE (hata degil), yalniz login + get',
  { skip: !bashVar && 'bash/awk yok' },
  () => {
    const r = betikKos({});
    assert.match(r.stdout, /^OBJ\tDeployment\tmusteri-api\t3\t2/m);
    assert.match(r.stdout, /^POD\tmusteri-api-1\tRunning\tworker-01\t2\/2\t3\t/m);
    assert.match(r.stdout, /^POD\tmusteri-api-2\tPending\t-\t0\/1\t0\t/m);
    assert.match(r.stdout, /^NOTE\trollouts\.argoproj\.io bu cluster'da tanimli degil/m);
    assert.ok(!/^ERR\t/m.test(r.stdout), r.stdout);
    assert.match(r.stdout, /^END\t1\t2$/m);
    const altKomutlar = new Set(
      r.calls
        .trim()
        .split('\n')
        .map((l) => l.split(' ')[0])
    );
    assert.deepEqual(
      [...altKomutlar].sort(),
      ['get', 'login'],
      `salt okunur degil: ${[...altKomutlar]}`
    );
    assert.ok(!/OCP_PASS/.test(r.stdout));
    assert.ok(!r.stdout.includes(SS.ocp));
  }
);

test(
  'AH2b betik: HikariCP ayari bagli ConfigMap basina tek okumayla gelir, icerik yazilmaz; okunamazsa hedef dusmez',
  { skip: !bashVar && 'bash/awk yok' },
  () => {
    const r = betikKos({});
    assert.match(r.stdout, /^CAP\thikari$/m);
    assert.match(
      r.stdout,
      /^HKR\tmusteri-api-cfg\tapplication\.json\tvar\tveri\.primary:url=var,maximumpoolsize=15$/m
    );
    assert.ok(!r.stdout.includes(SS.cm), 'ConfigMap icerigi sizdi');
    assert.equal(r.calls.split('\n').filter((l) => l === 'get configmap').length, 1);

    const y = betikKos({ APP_HUB_FAKE_FAIL_KIND: 'configmap' });
    assert.equal(y.status, 0, y.stdout);
    assert.match(y.stdout, /^HKR\tmusteri-api-cfg\t-\tokunamadi\t-$/m);
    assert.match(y.stdout, /^END\t1\t2$/m);
    assert.ok(!/^ERR\t/m.test(y.stdout), y.stdout);
  }
);

test(
  'AH3 betik: gecersiz namespace / ad / kubeconfig -> ERR, oc HIC cagrilmaz',
  { skip: !bashVar && 'bash/awk yok' },
  () => {
    for (const env of [
      { NS: 'Kotu NS' },
      { APP: 'a;rm -rf /' },
      { KUBECONFIG: '/etc/passwd' },
      { KUBECONFIG: '/tmp/app-hub-1-c1-musteri.kubeconfig' },
      { OCP_URL: '' }
    ]) {
      const r = betikKos(env);
      assert.notEqual(r.status, 0);
      assert.match(r.stdout, /^ERR\t/m);
      assert.equal(r.calls.trim(), '', `oc cagrildi: ${r.calls}`);
    }
  }
);

test(
  'AH3b betik: graceful TERM yolunda kosuya ozel kubeconfig temizlenir',
  { skip: !bashVar && 'bash/timeout yok' },
  () => {
    const r = betikKos({ APP_HUB_FAKE_SLEEP: '2' }, true);
    assert.notEqual(r.status, 0, 'sure siniri betigi durdurmadi');
  }
);

test(
  'AH3c betik: reddedilen okuma hedefi dusurmez; ek okuma nottur, uygulamanin kendisi ya da podlari okunamadiysa ekran okunamadi der',
  { skip: !bashVar && 'bash/awk yok' },
  () => {
    const RED = 'Error from server \\(Forbidden\\)';
    for (const [env, satir, okundu] of [
      [{ APP_HUB_FAKE_FAIL_KIND: 'hpa' }, `NOTE\thpa okunamadi: ${RED}`, true],
      [{ APP_HUB_FAKE_FAIL_KIND: 'statefulset' }, `NOTE\tstatefulset okunamadi: ${RED}`, true],
      [{ APP_HUB_FAKE_FAIL_KIND: 'deployment' }, `ERR\tdeployment okunamadi: ${RED}`, false],
      [{ APP_HUB_FAKE_FAIL_KIND: 'pods' }, `ERR\tpod listesi okunamadi: ${RED}`, false],
      [
        { APP_HUB_FAKE_TIMEOUT_KIND: 'pods' },
        'ERR\tpod listesi okunamadi: command timed out',
        false
      ]
    ]) {
      const r = betikKos(env);
      assert.equal(r.status, 0, r.stdout);
      assert.match(r.stdout, new RegExp(`^${satir}`, 'm'));
      assert.doesNotMatch(r.stdout, /adli deployment/, 'okunamayan tur varken "yok" denmez');
      const { hedefler } = C.sonucuCoz({
        results: [{ cluster: 'c1', namespace: 'musteri', ok: true, lines: r.stdout.split('\n') }]
      });
      assert.equal(hedefler[0].ok, okundu, r.stdout);
    }
  }
);

test('AH4 betik kaynagi: oc yalniz login ve get ile cagrilir (metin bekcisi)', () => {
  const s = fs.readFileSync(BETIK, 'utf8');
  const cagrilar = [...s.matchAll(/\bOC\s+([a-z-]+)/g)].map((m) => m[1]);
  assert.ok(cagrilar.length >= 4);
  for (const c of cagrilar) {
    assert.ok(['login', 'get'].includes(c), `yazan oc alt komutu: ${c}`);
  }
  // oc ikilisi YALNIZ OC() sarmalayicisinda calisir; dogrudan "$OC_BIN" cagrisi alt komut bekcisini atlatirdi.
  const dogrudan = s.split('\n').filter((l) => !/^\s*#/.test(l) && l.includes('"$OC_BIN"'));
  assert.equal(dogrudan.length, 1, `OC() disinda oc cagrisi: ${dogrudan.join(' | ')}`);
  assert.match(dogrudan[0], /^OC\(\) \{ timeout /);
});

test('AH5 playbook: # yorum yok, kimlik gorevleri no_log, set_stats fail oncesi, hedef tavani', () => {
  const s = fs.readFileSync(PLAYBOOK, 'utf8');
  assert.ok(!s.split('\n').some((l) => /^\s*#/.test(l)), "playbook'ta # yorum satiri var");
  assert.ok(!s.includes('\\"'), 'Jinja icinde kacisli tirnak');
  const bloklar = s.split(/\n\s*- name: /);
  for (const b of bloklar) {
    if (
      /resolved_password|OCP_PASS/.test(b) &&
      !/^"Gecici|^"Betik|^"Bastion sonuclari|^"Her hedefin/.test(b)
    ) {
      if (/resolved_password:|OCP_PASS:/.test(b)) {
        assert.match(b, /no_log: true/, `no_log eksik: ${b.slice(0, 60)}`);
      }
    }
  }
  const iStats = s.indexOf('ansible.builtin.set_stats');
  const iFail = s.indexOf('ansible.builtin.fail');
  assert.ok(iStats > 0, 'set_stats fail oncesinde degil');
  assert.ok(iFail > iStats, 'set_stats fail oncesinde degil');
  assert.match(s, /app_hub_targets \| length <= 20/);
  assert.match(s, /checksum/);
});

test('AH5b playbook: gecici kimlik ve betik normal/rescue yolunda temizlenir, kalinti fail-closed', () => {
  const s = fs.readFileSync(PLAYBOOK, 'utf8');
  const okuma =
    s
      .split('- name: "Okuma"')[1]
      ?.split('- name: "Application Hub OCP - sonuclari topla ve yayinla"')[0] || '';
  const always = okuma.split('\n      always:\n');
  assert.equal(always.length, 2, 'temizlik block always sinirinda degil');
  const normal = always[0];
  const temizlik = always[1];
  assert.ok(
    !normal.includes('Oturum dizini silinir'),
    'oturum dizini temizligi normal block icinde kaldi'
  );
  assert.match(temizlik, /Oturum dizini silinir/);
  assert.match(temizlik, /Betik silinir/);
  assert.match(
    s,
    /app_hub_oturum_dizini: "\{\{ app_hub_oturum\.path \| default\(''\) \}\}"/,
    'erken hata yolunda tanimsiz dizin korunmuyor'
  );
  assert.match(temizlik, /Oturum dizini temizligi dogrulanir/);
  assert.match(temizlik, /Gecici betik temizligi dogrulanir/);
  assert.match(temizlik, /Gecici dosyalar kaldiysa host basarisiz/);
  assert.match(
    temizlik,
    /\(app_hub_oturum_after\.stat\.exists \| default\(true\)\) == false/,
    'kalinti fail-closed exact denetlenmiyor'
  );
});

test(
  'AH5c playbook: hedef okumasi sonrasi sentetik hata oturum dizinini ve betigi birakmaz',
  { skip: !ansibleVar && 'ansible-playbook yok' },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apphub-cleanup-'));
    const appDir = path.join(tmp, 'bmw_portal', 'app_hub');
    const varsDir = path.join(tmp, 'bmw_portal', 'bmw_openshift_jobs', 'global_variables');
    const fixturePlaybook = path.join(appDir, 'app_hub_ocp.yml');
    const fakeOc = path.join(tmp, 'oc');
    const jobId = (process.pid % 100000) * 10000 + (Date.now() % 10000);
    const oturumOnEki = `app-hub-${jobId}-`;
    const oturumDizinleri = () => fs.readdirSync('/tmp').filter((x) => x.startsWith(oturumOnEki));
    const scriptPrefix = `.app_hub_ocp.${jobId}.`;
    try {
      fs.mkdirSync(path.join(appDir, 'files'), { recursive: true });
      fs.mkdirSync(varsDir, { recursive: true });
      fs.copyFileSync(BETIK, path.join(appDir, 'files', 'app_hub_ocp.sh'));
      fs.writeFileSync(path.join(varsDir, 'credentials.yaml'), '---\n');
      fs.writeFileSync(
        fakeOc,
        [
          '#!/bin/bash',
          'if [ "$1" = login ]; then : > "$KUBECONFIG"; exit 0; fi',
          'if [ "$1" = get ]; then exit 0; fi',
          'exit 9',
          ''
        ].join('\n'),
        { mode: 0o755 }
      );
      const marker = '        - name: "Bastion sonuclari"';
      const kaynak = fs.readFileSync(PLAYBOOK, 'utf8');
      assert.ok(kaynak.includes(marker), 'sentetik hata noktasi bulunamadi');
      fs.writeFileSync(
        fixturePlaybook,
        kaynak
          .replace('            prefix: .app_hub_ocp.', `            prefix: ${scriptPrefix}`)
          .replace('            prefix: app-hub-', `            prefix: ${oturumOnEki}`)
          .replace(
            marker,
            '        - name: "Sentetik kubeconfig kalintisi"\n          ansible.builtin.copy:\n' +
              '            dest: "{{ app_hub_oturum_dizini }}/c1-demo.kubeconfig"\n' +
              '            content: "fixture"\n            mode: "0600"\n\n' +
              '        - name: "Sentetik okuma sonrasi hata"\n          ansible.builtin.fail:\n            msg: "fixture failure"\n\n' +
              marker
          )
      );
      const extra = JSON.stringify({
        terminal_hosts: ['localhost'],
        ocp_clusters: [
          {
            cluster_name: 'c1',
            terminal_host: 'localhost',
            api_url: 'https://api.example',
            username: 'u'
          }
        ],
        app_hub_targets: [{ cluster: 'c1', namespace: 'demo' }],
        app_hub_app: 'demo',
        oc_binary: fakeOc,
        tower_job_id: jobId
      });
      const r = spawnSync(
        'ansible-playbook',
        [fixturePlaybook, '-i', 'localhost,', '--connection=local', '-e', extra],
        { encoding: 'utf8' }
      );
      assert.notEqual(r.status, 0, `sentetik hata job'u dusurmedi:\n${r.stdout}\n${r.stderr}`);
      assert.match(r.stdout, /TASK \[Oturum dizini silinir\]/);
      assert.match(r.stdout, /TASK \[Betik silinir\]/);
      assert.deepEqual(oturumDizinleri(), [], 'oturum dizini sentetik hata sonrasi kaldi');
      const sonrakiBetikler = fs.readdirSync('/var/tmp').filter((x) => x.startsWith(scriptPrefix));
      assert.deepEqual(sonrakiBetikler, [], 'bu fixture gecici betigi sentetik hata sonrasi kaldi');

      const cleanupMarker = '        - name: "Oturum dizini silinir"';
      const cleanupStart = fs.readFileSync(fixturePlaybook, 'utf8').split(cleanupMarker);
      assert.equal(cleanupStart.length, 2, 'oturum dizini cleanup mutation noktasi tek degil');
      const cleanupMutation = path.join(appDir, 'app_hub_ocp_cleanup_mutation.yml');
      fs.writeFileSync(
        cleanupMutation,
        cleanupStart[0] +
          cleanupMarker +
          cleanupStart[1].replace('            state: absent', '            state: touch')
      );
      const m = spawnSync(
        'ansible-playbook',
        [cleanupMutation, '-i', 'localhost,', '--connection=local', '-e', extra],
        { encoding: 'utf8' }
      );
      assert.notEqual(m.status, 0, 'cleanup no-op mutasyonu job basarisi olmamali');
      assert.match(m.stdout, /Application Hub gecici kimlik veya betik dosyasi temizlenemedi/);
      assert.equal(
        oturumDizinleri().length,
        1,
        `cleanup mutasyonu gercek kalinti uretmedi:\n${m.stdout}\n${m.stderr}`
      );
    } finally {
      for (const ad of oturumDizinleri()) {
        fs.rmSync(path.join('/tmp', ad), { recursive: true, force: true });
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);

const C = require('../canli.cjs');

test('AH6 ayristirici: nesne, container, maskeli env, pod, node, hata ve not', () => {
  const T = '\t';
  const c = C.satirlariCoz([
    ['OBJ', 'Rollout', 'app', '4', '4', '4', '4', '', 'argo-app', '2026-01-01T00:00:00Z'].join(T),
    ['CONT', 'Rollout', 'app', 'main', 'img:1', '1', '2Gi', '<no value>', ''].join(T),
    [
      'ENV',
      'Rollout',
      'app',
      'main',
      'JAVA_OPTS',
      'deger',
      '-Xmx2g -Dsecret.key=sizdi -Dfile.encoding=UTF-8'
    ].join(T),
    ['ENV', 'Rollout', 'app', 'main', 'JAVA_TOOL_OPTIONS', 'ref', 'configmap:jvm'].join(T),
    ['POD', 'app-1', 'Running', 'node-a', '1/1', '0', '2026-11-08T00:00:00Z'].join(T),
    ['POD', 'app-2', 'Running', 'node-a', '1/1', '7', '-'].join(T),
    ['POD', 'app-3', 'Running', 'node-b', '1/1', '0', '-'].join(T),
    ['HPA', 'app-hpa', 'Rollout', '2', '8', '4'].join(T),
    'NOTE\tbir not',
    'ERR\tbir hata',
    'END\t1\t3'
  ]);
  assert.equal(c.nesneler.length, 1);
  const n = c.nesneler[0];
  assert.equal(n.tur, 'Argo Rollout');
  assert.equal(n.istenen, 4);
  assert.equal(n.gitops, 'argo-app');
  assert.equal(n.containerlar[0].limit.cpu, null, '<no value> bos sayilmadi');
  const e = n.containerlar[0].jvmEnv;
  assert.equal(
    e[0].deger,
    '-Xmx2g -Dsecret.key=*** -Dfile.encoding=UTF-8',
    'Portal ikinci maske katmani calismadi'
  );
  assert.equal(e[1].kaynak, 'referans');
  assert.deepEqual(c.nodelar, [
    { ad: 'node-a', pod: 2 },
    { ad: 'node-b', pod: 1 }
  ]);
  assert.equal(c.podlar[1].restart, 7);
  assert.equal(c.podlar[1].baslama, null);
  assert.equal(c.hpa[0].max, 8);
  assert.deepEqual(c.notlar, ['bir not']);
  assert.deepEqual(c.hatalar, ['bir hata']);
  assert.equal(c.bitti, true);
  const s = C.sonucuCoz({
    overall_status: 'partial',
    results: [
      { cluster: 'c1', namespace: 'n', ok: true, lines: ['END\t0\t0'] },
      {
        cluster: 'c2',
        namespace: 'n',
        ok: false,
        error: 'login dustu',
        lines: ['ERR\toc login basarisiz']
      }
    ]
  });
  assert.equal(s.hedefler[0].ok, true);
  assert.equal(s.hedefler[1].ok, false);
  assert.match(s.hedefler[1].hata, /login dustu · oc login basarisiz/);
  const yarim = C.sonucuCoz({
    results: [{ cluster: 'c', namespace: 'n', ok: true, lines: ['OBJ\tDeployment\tx\t1\t1\t1\t1'] }]
  });
  assert.equal(yarim.hedefler[0].ok, false, 'END gelmeyen (kesilen) cikti tamam sayildi');
  const errYutma = C.sonucuCoz({
    overall_status: 'ok',
    results: [{ cluster: 'c', namespace: 'n', ok: true, lines: ['ERR\tforbidden', 'END\t0\t0'] }]
  });
  assert.equal(errYutma.hedefler[0].ok, false, 'ERR satiri basarili hedef sayildi');
  assert.equal(errYutma.genel, 'failed', 'ERR satiri genel basari arkasinda gizlendi');
  assert.equal(C.statsOku({ ansible_stats: { data: { app_hub_ocp_result: { a: 1 } } } }).a, 1);
});

// ── Router ve veri birlestirme: sahte TBMWANS / Portal DB / Server Hub ─────────────
const SQL = { NVarChar: () => 'nvarchar' };
const sorgu = { yanit: /** @type {(t?: any, p?: any) => any} */ (() => ({ recordset: [] })) };
sahte(require.resolve('../../inventory/mssql.cjs'), {
  sql: SQL,
  query: async (t, p) => sorgu.yanit(t, p)
});
const portalDb = {
  yanit: /** @type {(t?: any, p?: any) => any} */ (async () => ({ rows: [] })),
  transaction: /** @type {(work: any) => any} */ (
    async (work) => work({ query: async () => ({ rows: [], rowCount: 0 }) })
  )
};
sahte(require.resolve('../../db/index.cjs'), {
  query: (t, p) => portalDb.yanit(t, p),
  transaction: (work) => portalDb.transaction(work)
});
sahte(require.resolve('../../config/apps-table.cjs'), {
  getAppsTable: () => 'MWAppsInventory',
  getWasAppsTable: () => 'WASAppsInventory'
});
const hub = { hosts: [], agir: new Map() };
sahte(require.resolve('../../server-hub/index.cjs'), {
  getAssessment: async () => ({ hosts: hub.hosts, latestScan: '2026-11-08' }),
  loadJvmAgir: async () => hub.agir,
  hostDetail: (h, agir) => ({
    jvms: h.jvms.map((j) => ({
      ...j,
      jvmArgs: (agir.get(`${j.gen}|${j.name.toLowerCase()}`) || {}).jvm_args || null
    }))
  })
});
sahte(require.resolve('../../retirement/discover.cjs'), {
  parseAppName: (a) => {
    const m = /^(.*)-([DTQ])$/i.exec(String(a));
    return m ? { base: m[1], env: 'X' } : { base: String(a), env: 'PROD' };
  },
  discover: async () => ({
    targets: [
      {
        host: 'OPJBAP01',
        appName: 'MUSTERI',
        env: 'PROD',
        site: 'Pendik',
        gen: 8,
        tier: '3-tier',
        web: [
          {
            host: 'OPJBWP01',
            serverName: 'musteri.bank',
            product: 'RHA',
            kaynak: 'ajp',
            trafik: { durum: 'var', req7: 1200 }
          }
        ]
      }
    ],
    summary: {
      trafik: {
        vhost: 1,
        var: 1,
        yok: 0,
        olculemedi: 0,
        req7Toplam: 1200,
        altSinir: false,
        okunamadi: null
      }
    }
  })
});
sahte(require.resolve('../../auth/index.cjs'), {
  getRequestUser: (req) => (req.session && req.session.user) || null,
  requireAuth: (req, res, next) =>
    req.session && req.session.user
      ? next()
      : res.status(401).json({ ok: false, error: 'oturum yok' }),
  requireAdmin: (req, res, next) => {
    const u = req.session && req.session.user;
    if (!u) {
      return res.status(401).json({ ok: false, error: 'oturum yok' });
    }
    if (u.role !== 'Admin') {
      return res.status(403).json({ ok: false, error: 'admin gerekli' });
    }
    next();
  }
});
sahte(require.resolve('../../auth/visibility.cjs'), {
  requireVisiblePrefix: () => (_q, _s, n) => n()
});
sahte(require.resolve('../../audit/index.cjs'), { auditMutations: () => (_q, _s, n) => n() });

const awx = { durum: { status: 'running', artifacts: {} }, okumalar: 0 };
sahte(require.resolve('../../ansible/runner.cjs'), {
  getJobStatusOnServer: async () => {
    awx.okumalar += 1;
    return awx.durum;
  },
  launchJobOnServer: async () => ({ jobId: 1, status: 'pending' })
});

const V = require('../veri.cjs');
const { createRouter, _ic } = require('../index.cjs');

let kimlik = { username: 'deniz', role: 'Admin' };
async function istek(method, yol) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, _r, n) => {
    req.session = kimlik ? { user: kimlik } : {};
    n();
  });
  app.use('/api/app-hub', createRouter());
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/app-hub${yol}`, { method });
    return { status: r.status, body: await r.json() };
  } finally {
    srv.close();
  }
}

test('AH7 herkese acik (2026-12-16): User arama, ayrinti ve OCP canli okumaya ulasir; oturumsuz 401', async () => {
  kimlik = { username: 'ayse', role: 'User' };
  for (const y of ['/ara?q=musteri', '/uygulama/jboss/MUSTERI']) {
    const r = await istek('GET', y);
    const kod = r.body.upstreamStatus || r.status;
    assert.ok(![401, 403].includes(kod), `${y}: User yetki kapisinda kaldi (${kod})`);
  }
  const ocp = await istek('POST', '/ocp/x/canli');
  assert.notEqual(ocp.body.upstreamStatus, 403, 'OCP canli okuma User icin hala kapali');
  assert.notEqual(ocp.status, 403);
  kimlik = null;
  for (const y of ['/ara?q=musteri', '/uygulama/jboss/MUSTERI']) {
    const r = await istek('GET', y);
    assert.equal(r.body.upstreamStatus || r.status, 401, `${y}: oturumsuz acik`);
  }
  kimlik = { username: 'deniz', role: 'Admin' };
  assert.equal((await istek('GET', '/uygulama/xyz/A')).status, 400);
  assert.equal((await istek('GET', '/uygulama/jboss/a%3Bdrop')).status, 400);
});

test('AH8 arama: JBoss -D/-T/-Q taban ada toplanir, okunamayan tip ayri soylenir', async () => {
  sorgu.yanit = (t) => {
    if (t.includes('MWAppsInventory')) {
      return {
        recordset: [
          { app: 'MUSTERI', host: 'H1' },
          { app: 'MUSTERI-T', host: 'H2' },
          { app: 'MUSTERIX', host: 'H3' }
        ]
      };
    }
    if (t.includes('WASAppsInventory')) {
      throw new Error('WAS tablosu yok');
    }
    return { recordset: [{ app: 'musteri-api', ns: 2, cl: 3 }] };
  };
  const r = await V.ara('musteri');
  const jb = r.sonuclar.filter((s) => s.tip === 'jboss');
  assert.deepEqual(
    jb.map((s) => s.ad),
    ['MUSTERI', 'MUSTERIX']
  );
  assert.deepEqual(jb[0].varyantlar, ['MUSTERI', 'MUSTERI-T']);
  assert.equal(jb[0].ozet, '2 sunucu');
  assert.equal(r.okunamayan.length, 1);
  assert.equal(r.okunamayan[0].tip, 'was');
  assert.ok(r.sonuclar.some((s) => s.tip === 'ocp' && s.ozet.includes('2 namespace')));
});

test("AH8b arama harf duyarsiz: kucuk / karisik harf ayni sonucu verir; LIKE tablonun (Turkce / CS) collation'ina birakilmaz", async () => {
  // Sahte DB, Turkce / CS collation gibi davranir: sorgu ad kolonunu Latin1_General_CI_AI ile karsilastirmiyorsa
  // eslesme BUYUK/kucuk harfe duyarlidir (gercekte 'orinternet' ORINTERNET'i bulmuyordu).
  const metinler = [];
  const tablo = {
    MWAppsInventory: [
      { app: 'ORINTERNETBRANCH-T', host: 'OGJBOT03' },
      { app: 'ORINTERNETBRANCH-D', host: 'OGJBOT03' }
    ],
    WASAppsInventory: [{ app: 'ORINTERNETWAS', n: 1 }],
    Openshift_Inventory: [{ app: 'orinternet-api', ns: 1, cl: 1 }]
  };
  sorgu.yanit = (t, p) => {
    metinler.push(t);
    const q = String((p || []).find((x) => x.name === 'q')?.value ?? '');
    const ci = /(app|application) COLLATE Latin1_General_CI_AI LIKE/.test(t);
    const es = (ad) => (ci ? ad.toUpperCase().includes(q.toUpperCase()) : ad.includes(q));
    const ad = Object.keys(tablo).find((k) => t.includes(k));
    return { recordset: tablo[ad].filter((r) => es(r.app)) };
  };
  for (const q of ['orinternet', 'OrInternet', 'ORINTERNET']) {
    const r = await V.ara(q);
    assert.deepEqual(
      r.sonuclar.map((s) => `${s.tip}:${s.ad}`).sort(),
      ['jboss:ORINTERNETBRANCH', 'ocp:orinternet-api', 'was:ORINTERNETWAS'],
      q
    );
    assert.deepEqual(
      r.sonuclar.find((s) => s.tip === 'jboss').varyantlar,
      ['ORINTERNETBRANCH-D', 'ORINTERNETBRANCH-T'],
      q
    );
  }
  assert.equal(metinler.length, 9);
  for (const t of metinler) {
    assert.match(t, /(app|application) COLLATE Latin1_General_CI_AI LIKE '%' \+ @q \+ '%'/);
  }
});

test('AH9 JBoss birlesik gorunum: surum, heap, JVM (maskeli), web, kapasite MB -> GB', async () => {
  sorgu.yanit = (t) => {
    if (t.includes('FROM dbo.MWAppsInventory')) {
      return {
        recordset: [
          {
            app: 'MUSTERI',
            host: 'opjbap01',
            env: 'Production',
            jboss_version: 'EAP 8.0',
            jdk_type: 'OpenJDK',
            jre_version: '17',
            min_heap: '1024',
            max_heap: '4096',
            app_path: '/vhosting8/x'
          }
        ]
      };
    }
    if (t.includes('FROM dbo.Inventory')) {
      return {
        recordset: [{ host: 'OPJBAP01', cpu: 8, memory: 32768, os: 'RHEL', os_version: '8.10' }]
      };
    }
    return { recordset: [] };
  };
  hub.hosts = [
    {
      host: 'OPJBAP01',
      fresh: true,
      scanDate: '2026-11-08',
      jvms: [
        {
          name: 'MUSTERI',
          gen: 8,
          running: true,
          runningKnown: true,
          autoStart: 'true',
          ports: [8080]
        },
        { name: 'BASKA', gen: 8, running: true }
      ]
    }
  ];
  hub.agir = new Map([['8|musteri', { jvm_args: '-Xmx4g -Dsifre=*** -Dfile.encoding=UTF-8' }]]);
  const d = await V.jbossDetay('MUSTERI');
  assert.equal(d.sunucular.length, 1);
  const s = d.sunucular[0];
  assert.equal(s.host, 'OPJBAP01');
  assert.equal(s.ortam, 'PROD');
  assert.equal(s.minHeap, '1024 MB');
  assert.equal(s.kapasite.bellekGb, 32);
  assert.equal(s.kapasite.cpu, 8);
  assert.equal(s.jvmler.length, 1, 'baska uygulamanin JVM i karisti');
  assert.equal(s.jvmler[0].jvmArgs, '-Xmx4g -Dsifre=*** -Dfile.encoding=UTF-8');
  assert.equal(d.webSunuculari[0].host, 'OPJBWP01');
  assert.equal(d.webSunuculari[0].istek7g, 1200);
  assert.equal(d.ozet.calisanJvm, 1);
  assert.equal(d.kaynaklar.envanter.hata, null);
  sorgu.yanit = () => ({ recordset: [] });
  assert.equal(await V.jbossDetay('YOKBOYLE'), null, 'olmayan uygulama null donmeli (404)');
  sorgu.yanit = () => {
    throw new Error('TBMWANS ulasilamiyor');
  };
  const okunamadi = await V.jbossDetay('MUSTERI');
  assert.ok(
    okunamadi && okunamadi.kaynaklar.envanter.hata,
    'envanter okunamadi ama "yok" (null) dondu'
  );
});

test('AH10 onbellek: ayni anahtar tek ucus, hata onbellege yazilmaz', async () => {
  let n = 0;
  const uret = () => new Promise((r) => setTimeout(() => r(++n), 20));
  const [a, b] = await Promise.all([
    _ic.onbellekli('k1', false, uret),
    _ic.onbellekli('k1', false, uret)
  ]);
  assert.equal(a, 1);
  assert.equal(b, 1);
  assert.equal(await _ic.onbellekli('k1', false, uret), 1);
  assert.equal(await _ic.onbellekli('k1', true, uret), 2, 'fresh onbellegi atlamadi');
  await assert.rejects(_ic.onbellekli('k2', false, () => Promise.reject(new Error('x'))));
  assert.equal(await _ic.onbellekli('k2', false, () => Promise.resolve('tamam')), 'tamam');
});

test('AH11 WAS: was_ozeti sunucular[].jvm okunur; okunamayan durum "parametre yok" sayilmaz; eski tarayici null', () => {
  const oz = {
    sunucular: [
      {
        profil: 'AppSrv01',
        dugum: 'n1',
        ad: 'srv1',
        jvm: {
          yol: '/x/server.xml',
          durum: 'OKUNDU',
          ilk_heap_mb: 512,
          en_cok_heap_mb: 2048,
          jvm_argumanlari: '-Xquickstart -Dapp.ortam=***',
          sistem_ozellikleri: [{ ad: 'java.security.policy', deger: '/opt/p' }],
          ozellik_kesildi: false
        }
      },
      { ad: 'srv2', jvm: { yol: '/y/server.xml', durum: 'IZIN' } },
      { ad: 'srv3' }
    ]
  };
  const a = V.wasSunucuBilgisi(oz, 'SRV1');
  assert.equal(a.jvmDurumu, 'OKUNDU');
  assert.equal(a.maxHeap, '2048');
  assert.equal(a.jvmArgs, '-Xquickstart -Dapp.ortam=***');
  assert.equal(a.sistemOzellikleri.length, 1);
  const b = V.wasSunucuBilgisi(oz, 'srv2');
  assert.equal(b.jvmDurumu, 'IZIN');
  assert.equal(b.jvmArgs, null);
  assert.equal(b.maxHeap, null);
  assert.equal(V.wasSunucuBilgisi(oz, 'srv3').jvmDurumu, null, 'eski tarayici olculmedi olmali');
  assert.equal(V.wasSunucuBilgisi(oz, 'yok'), null);
});

// AH12 (kullanici, 2026-11-12): "sunucu sekmeleri ya acilmiyor ya kapanmiyor" + "1 calisiyor 1 kapali
// dogru mu nasil anlarim". MWAppsInventory'de ayni host + uygulama icin domain basina satir: TEK
// sunucu satiri, domain'ler listelenir; JVM durumunun kaynagi ve envanterle celiskisi tasinir.
test('AH12 ayni host + uygulama tek satir; JVM durum kaniti tasinir', async () => {
  sorgu.yanit = (t) => {
    if (t.includes('FROM dbo.MWAppsInventory')) {
      return {
        recordset: [
          {
            app: 'MUSTERI',
            host: 'opjbap01',
            env: 'Production',
            domain: 'dom-a',
            jboss_version: 'EAP 8.0'
          },
          {
            app: 'MUSTERI',
            host: 'opjbap01',
            env: 'Production',
            domain: 'dom-b',
            jboss_version: 'EAP 8.0'
          }
        ]
      };
    }
    return { recordset: [] };
  };
  hub.hosts = [
    {
      host: 'OPJBAP01',
      fresh: true,
      scanDate: '2026-11-11',
      jvms: [
        {
          name: 'MUSTERI',
          gen: 8,
          running: true,
          runningKnown: true,
          runningSrc: 'PS',
          invStatus: 'running',
          mismatch: [],
          domain: 'dom-a'
        },
        {
          name: 'MUSTERI',
          gen: 0,
          running: false,
          runningKnown: true,
          invStatus: 'stopped',
          mismatch: [],
          domain: 'dom-b'
        }
      ]
    }
  ];
  hub.agir = new Map();
  const d = await V.jbossDetay('MUSTERI');
  assert.equal(d.sunucular.length, 1, 'ayni host + uygulama iki satir oldu (ekranda ayni anahtar)');
  assert.deepEqual(d.sunucular[0].domainler, ['dom-a', 'dom-b']);
  const [a, b] = d.sunucular[0].jvmler;
  assert.equal(a.durumKaynagi, 'PS');
  assert.equal(a.envanterDurumu, 'running');
  assert.equal(
    b.durumKaynagi,
    'ENVANTER',
    'taramada gorulmeyen JVM envanterden geldigini soylemiyor'
  );
  assert.equal(b.calisiyor, false);
});

// AH13 (kullanici, 2026-11-16): Dynatrace istek kolonu her OCP satirinda "olculemedi". Uretim
// bicimi: toplayici BMW_Application_Usage.cluster'i BOS ('') yazar, envanter cluster'i doludur;
// req_total BIGINT (mssql surucusu string dondurur), measured bit (true), scan_date Date.
test('AH13 OCP istek: cluster bos kullanim satiri dolu cluster envanter satirina eslesir; ayni cluster satiri onceliklidir', async () => {
  const usage = [];
  sorgu.yanit = (t) => {
    if (t.includes('FROM dbo.Openshift_Inventory')) {
      return {
        recordset: [
          {
            cluster: 'orocp4prod1',
            namespace: 'account-management-ch-prod',
            application: 'account-mngt-app-v0'
          },
          {
            cluster: 'orocp4prod2',
            namespace: 'baska-ns-prod',
            application: 'account-mngt-app-v0'
          },
          {
            cluster: 'orocp4dev1',
            namespace: 'account-management-ch-dev',
            application: 'account-mngt-app-v0'
          }
        ]
      };
    }
    if (t.includes('FROM dbo.BMW_Application_Usage')) {
      return { recordset: usage };
    }
    return { recordset: [] };
  };
  usage.push(
    {
      cluster: '',
      namespace: 'account-management-ch-prod',
      req_total: '1040346',
      window_days: 7,
      measured: true,
      scan_date: new Date('2026-11-16T00:00:00Z')
    },
    {
      cluster: '',
      namespace: 'baska-ns-prod',
      req_total: '5',
      window_days: 7,
      measured: true,
      scan_date: new Date('2026-11-16T00:00:00Z')
    },
    {
      cluster: 'orocp4prod2',
      namespace: 'baska-ns-prod',
      req_total: '42',
      window_days: 7,
      measured: true,
      scan_date: new Date('2026-11-16T00:00:00Z')
    }
  );
  const d = await V.ocpDetay('account-mngt-app-v0');
  const y = (ns) => d.yerler.find((x) => x.namespace === ns);
  assert.deepEqual(
    y('account-management-ch-prod').istek,
    { toplam: 1040346, gun: 7, olculdu: true, tarih: '2026-11-16', tumCluster: true },
    "cluster '' kullanim satiri envanter satirina eslesmedi (ekranda 'olculemedi')"
  );
  assert.equal(
    typeof y('account-management-ch-prod').istek.toplam,
    'number',
    'BIGINT string sayiya cevrilmedi'
  );
  assert.equal(
    y('baska-ns-prod').istek.toplam,
    42,
    'ayni cluster satiri varken bos cluster satiri secildi'
  );
  assert.equal(y('baska-ns-prod').istek.tumCluster, false);
  assert.equal(
    y('account-management-ch-dev').istek,
    null,
    'olcumu olmayan namespace olculmus gorundu'
  );
});

test('AH14 canli sonuc: controller-local history, template, app ve hedefler exact olmadan okunmaz ya da kaydedilmez', async () => {
  const hedefler = [
    { cluster: 'c1', namespace: 'ns-a' },
    { cluster: 'c2', namespace: 'ns-b' }
  ];
  const history = (ek = {}) => ({
    template_id: 77,
    template_name: C.TEMPLATE_NAME,
    params: JSON.stringify({
      platform: 'app-hub-ocp',
      app_hub_app: 'demo',
      app_hub_targets: hedefler,
      ...ek
    })
  });
  let historyRows = [history()];
  let kayitHatasi = false;
  let eksikYazim = false;
  const insertler = [];
  const kayitlar = new Map();
  portalDb.yanit = async (t, p) => {
    if (/FROM ansible_job_history/.test(t)) {
      assert.match(
        t,
        /awx_server_id = \$1 AND job_id = \$2/,
        'controller-local history sorgusu gevsetildi'
      );
      return { rows: Number(p[0]) === 2 ? historyRows : [] };
    }
    if (/FROM app_hub_ocp_canli WHERE uygulama/.test(t)) {
      return { rows: [] };
    }
    return { rows: [] };
  };
  portalDb.transaction = async (work) => {
    const onceKayitlar = new Map(
      [...kayitlar].map(([k, v]) => [k, { app: v.app, targets: v.targets.map((x) => ({ ...x })) }])
    );
    const onceInsert = insertler.length;
    try {
      return await work({
        query: async (t, p) => {
          const key = `${p[0]}|${p[1]}`;
          if (/SELECT uygulama, cluster, namespace/.test(t)) {
            assert.match(t, /WITH \(UPDLOCK, HOLDLOCK\)/);
            const eski = kayitlar.get(key);
            return {
              rows: eski
                ? eski.targets.map((x) => ({
                    uygulama: eski.app,
                    cluster: x.cluster,
                    namespace: x.namespace
                  }))
                : [],
              rowCount: eski ? eski.targets.length : 0
            };
          }
          if (/INSERT INTO app_hub_ocp_canli/.test(t)) {
            assert.match(t, /FROM OPENJSON\(\$3\)/);
            const yeni = JSON.parse(p[2]);
            if (eksikYazim) {
              // Surucu hata atmadan eksik satir yazdi: yazilan sayi beklenenden azsa is geri alinmali.
              kayitlar.set(key, { app: p[3], targets: yeni.slice(0, 1) });
              insertler.push(...yeni.slice(0, 1));
              return { rows: [], rowCount: 1 };
            }
            if (kayitHatasi) {
              kayitlar.set(key, { app: p[3], targets: yeni.slice(0, 1) });
              insertler.push(...yeni.slice(0, 1));
              throw new Error('fixture persistence failure');
            }
            kayitlar.set(key, { app: p[3], targets: yeni });
            insertler.push(...yeni);
            return { rows: [], rowCount: yeni.length };
          }
          throw new Error(`beklenmeyen transaction sorgusu: ${t}`);
        }
      });
    } catch (e) {
      kayitlar.clear();
      for (const [k, v] of onceKayitlar) {
        kayitlar.set(k, v);
      }
      insertler.length = onceInsert;
      throw e;
    }
  };
  const artifact = (ek = {}) => ({
    app_hub_ocp_result: {
      app: 'demo',
      overall_status: 'ok',
      results: hedefler.map((h) => ({ ...h, ok: true, lines: ['END\t0\t0'] })),
      ...ek
    }
  });
  const durum = (artifacts = artifact(), templateId = 77) => ({
    status: 'successful',
    artifacts,
    templateId
  });
  awx.durum = durum();
  awx.okumalar = 0;

  let r = await istek('GET', '/ocp/canli/2/900?ad=demo');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(insertler.length, 2, 'exact sahipli sonuc kalici envantere yazilmadi');

  for (const rows of [
    [],
    [history({ platform: 'baska' })],
    [{ ...history(), template_name: 'Baska template' }],
    [{ ...history(), template_id: 0 }],
    [history({ app_hub_app: 'baska' })],
    [{ ...history(), params: '{bozuk' }],
    [history(), history()]
  ]) {
    historyRows = rows;
    const once = awx.okumalar;
    r = await istek('GET', '/ocp/canli/2/900?ad=demo');
    assert.equal(r.body.upstreamStatus || r.status, 404, JSON.stringify(rows));
    assert.equal(awx.okumalar, once, 'history sahipligi kurulmadan AWX isi okundu');
  }
  historyRows = [history()];
  const once = awx.okumalar;
  r = await istek('GET', '/ocp/canli/3/900?ad=demo');
  assert.equal(
    r.body.upstreamStatus || r.status,
    404,
    'baska controller ayni job id ile kabul edildi'
  );
  assert.equal(awx.okumalar, once, 'yanlis controller isi AWX tarafindan okundu');

  historyRows = [history()];
  for (const raw of [
    artifact({ app: '' }),
    artifact({ app: 'baska' }),
    artifact({ results: [{ cluster: 'c1', namespace: 'ns-a', ok: true, lines: ['END\t0\t0'] }] }),
    artifact({
      results: [...hedefler, { cluster: 'c3', namespace: 'ns-c' }].map((h) => ({
        ...h,
        ok: true,
        lines: ['END\t0\t0']
      }))
    }),
    artifact({
      results: [hedefler[0], hedefler[0]].map((h) => ({ ...h, ok: true, lines: ['END\t0\t0'] }))
    }),
    // Ayni sayida hedef ama biri farkli: yalniz sayiyi degil hedeflerin kendisini de karsilastir.
    artifact({
      results: [hedefler[0], { cluster: 'c2', namespace: 'ns-z' }].map((h) => ({
        ...h,
        ok: true,
        lines: ['END\t0\t0']
      }))
    })
  ]) {
    awx.durum = durum(raw);
    const once = insertler.length;
    r = await istek('GET', '/ocp/canli/2/900?ad=demo');
    assert.equal(r.body.upstreamStatus || r.status, 409, JSON.stringify(raw));
    assert.equal(insertler.length, once, 'mismatch artifact kalici envantere yazildi');
  }

  historyRows = [{ ...history(), template_id: 999 }];
  awx.durum = durum(artifact(), 77);
  r = await istek('GET', '/ocp/canli/2/900?ad=demo');
  assert.equal(
    r.body.upstreamStatus || r.status,
    409,
    'farkli pozitif history/live template ID kabul edildi'
  );
  historyRows = [history()];
  awx.durum = durum(artifact(), null);
  r = await istek('GET', '/ocp/canli/2/900?ad=demo');
  assert.equal(
    r.body.upstreamStatus || r.status,
    409,
    'AWX template kimligi olculemeden is kabul edildi'
  );

  historyRows = [history({ app_hub_targets: [{ cluster: 'c1', namespace: 'ns-a' }] })];
  awx.durum = durum();
  r = await istek('GET', '/ocp/canli/2/900?ad=demo');
  assert.equal(
    r.body.upstreamStatus || r.status,
    409,
    'history ile artifact hedefleri farkli ama kabul edildi'
  );

  historyRows = [history()];
  awx.durum = durum();
  kayitHatasi = true;
  r = await istek('GET', '/ocp/canli/2/901?ad=demo');
  assert.equal(r.body.upstreamStatus || r.status, 502, JSON.stringify(r.body));
  assert.equal(r.body.ok, false, 'kalicilik hatasi basari gibi dondu');
  assert.equal(kayitlar.has('2|901'), false, 'hata atomik rollback yerine kismi satir birakti');
  kayitHatasi = false;
  r = await istek('GET', '/ocp/canli/2/901?ad=demo');
  assert.equal(r.status, 200, 'rollback sonrasi retry sonucu tamamlayamadi');
  assert.equal(kayitlar.get('2|901').targets.length, 2, 'retry tum hedefleri atomik yazmadi');

  eksikYazim = true;
  r = await istek('GET', '/ocp/canli/2/904?ad=demo');
  assert.equal(r.body.upstreamStatus || r.status, 502, 'eksik yazim basari sayildi');
  assert.equal(kayitlar.has('2|904'), false, 'eksik yazim geri alinmadi');
  eksikYazim = false;

  const onceParalel = insertler.length;
  const paralel = await Promise.all([
    istek('GET', '/ocp/canli/2/903?ad=demo'),
    istek('GET', '/ocp/canli/2/903?ad=demo')
  ]);
  assert.deepEqual(
    paralel.map((x) => x.status),
    [200, 200]
  );
  assert.equal(
    insertler.length,
    onceParalel + 2,
    'paralel poll ayni job hedeflerini iki kez yazdi'
  );

  portalDb.yanit = async (t) => {
    if (/FROM ansible_job_history/.test(t)) {
      throw new Error('history unavailable');
    }
    return { rows: [] };
  };
  const historyHatasiOnce = awx.okumalar;
  r = await istek('GET', '/ocp/canli/2/902?ad=demo');
  assert.equal(r.body.upstreamStatus || r.status, 502, 'history DB hatasi fail-open oldu');
  assert.equal(awx.okumalar, historyHatasiOnce, 'history DB hatasinda AWX isi okundu');
});
