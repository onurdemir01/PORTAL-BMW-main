// server/ansible/__tests__/logx-ocp-arsiv.test.js - LogX OCP arsivleme Python 3.6'da ve kimlik bilgisi cikista yok.
//
// Uretim (2026-12-09): bastion'in platform-python 3.6'sinda community.general.archive "SyntaxError: future feature
// annotations is not defined" ile dustu; log alindi, zip olusmadi. `failed_when: false` hatayi basari gosterdi:
// fallback denenmedi, mesaj "arsiv gorevi hata bildirmedi" dedi. Ayrica birimler OCP parolasini tasiyordu ve no_log'suz
// dongu gorevleri her ogeyi AWX cikisina PAROLASIYLA basti.
//
// Bu dosya GERCEK playbook'tan gorevleri ve play degiskenlerini OLDUGU GIBI cikarir (Python + PyYAML; kopya yok) ve
// GERCEK ansible-playbook ile kosturur:
//   AR1 staging yazilabilir: her birimin zip'i staging'de, icinde .log'lar (temel ad), kip 0775, `.part` kalmaz
//   AR2 staging yazilamaz: rc != 0 basari SAYILMAZ, birim fallback'e gider, hata metni (PermissionError) kaydedilir
//   AR3 staging dizini yok: arsiv gorevi atlanir, hepsi fallback'e; sebep "Staging dizini kullanilamiyor"
//   AR4 birimler kimlik bilgisi tasimaz (url / username / password yok; anahtar kumesi tam)
//   AR5 parola gecen her gorev no_log tasir; uzak hostta community.* modulu yok
//   AR6 zip betigi Python 2.7 / 3.6 sozdizimiyle yazilmis (f-string, := , __future__ yok; yalniz standart modul)
// Ansible yoksa yerelde gerekceli atlar; CI'da (CI=true) atlamak HATADIR (AR0, VT0 deseni).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ansiblePythonu } = require('./fixtures/python-bul.cjs');

const PLAYBOOK = path.join(
  __dirname,
  '..',
  'playbooks',
  'bmw_portal',
  'logx',
  'ocp',
  'logx_ocp_discover_fetch.yml'
);
const HAS_ANSIBLE = spawnSync('ansible-playbook', ['--version'], { stdio: 'ignore' }).status === 0;
const PY = ansiblePythonu() || 'python3';

// Gercek playbook'tan istenen gorevleri ve play degiskenlerini cikarip kucuk bir playbook kuran Python.
const URET = String.raw`
import sys, json, yaml
kaynak, hedef, senaryo = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
pb = yaml.safe_load(open(kaynak, encoding='utf-8'))
def gez(liste):
    for g in liste or []:
        if isinstance(g, dict):
            yield g
            for k in ('block', 'rescue', 'always', 'tasks'):
                yield from gez(g.get(k))
gorevler = [g for p in pb for g in gez(p.get('tasks'))]
def bul(ad):
    g = dict(next(g for g in gorevler if g.get('name') == ad))
    g.pop('no_log', None)
    return g
oyun = next(p for p in pb if 'logx_zip_betigi' in (p.get('vars') or {}))
degisken = {k: oyun['vars'][k] for k in ('logx_arsiv_python', 'logx_zip_betigi', 'staging_archive_mode')}
degisken.update(senaryo['vars'])
gorev = [bul(ad) for ad in senaryo['gorevler']]
gorev.append({'copy': {'content': '{{ ' + senaryo['cikti_ifadesi'] + ' | to_json }}', 'dest': senaryo['cikti']}})
yaml.safe_dump([{'hosts': 'localhost', 'gather_facts': False, 'connection': 'local',
                 'vars': degisken, 'tasks': gorev}],
               open(hedef, 'w', encoding='utf-8'), allow_unicode=True)
`;

const ARSIV_GOREVLERI = [
  'Create each unit archive directly in the staging directory',
  'Select units that still need a fallback archive',
  'Record why staging was unusable',
  'Ensure fallback directory exists on terminal host',
  'Create fallback archives for units staging could not take'
];
const ARSIV_CIKTISI =
  "{'fallback': fallback_units | map(attribute='slug') | list, 'hata': staging_error | default('')}";

function kostur(t, gorevler, vars, ciktiIfadesi) {
  if (!HAS_ANSIBLE) {
    t.skip('ansible-playbook yok (CI=true iken AR0 zorlar)');
    return null;
  }
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'logx-arsiv-pb-'));
  try {
    const cikti = path.join(dizin, 'cikti.json');
    const mini = path.join(dizin, 'mini.yml');
    const senaryo = {
      gorevler,
      vars: { ansible_python_interpreter: PY, ...vars },
      cikti_ifadesi: ciktiIfadesi,
      cikti
    };
    const u = spawnSync(PY, ['-c', URET, PLAYBOOK, mini, JSON.stringify(senaryo)], {
      encoding: 'utf8'
    });
    assert.equal(u.status, 0, `uretim: ${u.stderr}`);
    const r = spawnSync('ansible-playbook', ['-i', 'localhost,', mini], {
      encoding: 'utf8',
      env: { ...process.env, ANSIBLE_NOCOLOR: '1', ANSIBLE_LOCALHOST_WARNING: 'false' }
    });
    assert.equal(r.status, 0, `ansible: ${r.stdout.slice(-1500)}\n${r.stderr.slice(-800)}`);
    return JSON.parse(fs.readFileSync(cikti, 'utf8'));
  } finally {
    fs.rmSync(dizin, { recursive: true, force: true });
  }
}

/** Iki birimlik calisma alani: her birimin dizininde iki .log ve bir log olmayan dosya. */
function alan(t) {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'logx-arsiv-'));
  t.after(() => {
    fs.chmodSync(kok, 0o755);
    for (const d of fs.readdirSync(kok)) {
      fs.chmodSync(path.join(kok, d), 0o755);
    }
    fs.rmSync(kok, { recursive: true, force: true });
  });
  const staging = path.join(kok, 'staging');
  const fallback = path.join(kok, 'fallback');
  const birimler = ['c1__ns1__payment__a1', 'c1__ns1__fx-engine__a1'].map((slug) => {
    const work = path.join(kok, 'is', slug);
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(work, `${slug}-pod-1.log`), 'satir 1\n');
    fs.writeFileSync(path.join(work, `${slug}-pod-2.log`), 'satir 2\n');
    fs.writeFileSync(path.join(work, 'kubeconfig.tmp'), 'arsive girmez\n');
    return {
      slug,
      work_dir: work,
      archive_name: `${slug}.zip`,
      staging_archive_path: path.join(staging, `${slug}.zip`),
      fallback_archive_path: path.join(fallback, `${slug}.zip`)
    };
  });
  return { kok, staging, fallback, birimler };
}

function zipIcerigi(zip) {
  const r = spawnSync(
    PY,
    [
      '-c',
      'import sys, zipfile; print("\\n".join(sorted(zipfile.ZipFile(sys.argv[1]).namelist())))',
      zip
    ],
    { encoding: 'utf8' }
  );
  assert.equal(r.status, 0, `zip okunamadi: ${r.stderr}`);
  return r.stdout.trim().split('\n');
}

const parcaYok = (d) => !fs.existsSync(d) || fs.readdirSync(d).every((f) => !f.endsWith('.part'));

test('AR0 CI`da ansible KURULU (AR ailesi sessizce atlanmasin)', (t) => {
  if (process.env.CI !== 'true') {
    t.skip("yerelde bilgi amacli: CI=true degil (kapi CI'da)");
    return;
  }
  assert.ok(HAS_ANSIBLE, 'CI=true ama `ansible-playbook` yok — AR ailesi kosmuyor.');
});

test('AR1 staging yazilabilir: zip staging de, icinde yalniz .log lar, kip 0775, .part kalmaz', (t) => {
  const a = alan(t);
  fs.mkdirSync(a.staging);
  const r = kostur(
    t,
    ARSIV_GOREVLERI,
    {
      archivable_units: a.birimler,
      staging_dir: a.staging,
      fallback_dir: a.fallback,
      staging_dir_stat: { stat: { exists: true, isdir: true } }
    },
    ARSIV_CIKTISI
  );
  if (!r) {
    return;
  }
  assert.deepEqual(r.fallback, [], 'basarili staging birimi fallback e gitti');
  for (const b of a.birimler) {
    assert.deepEqual(zipIcerigi(b.staging_archive_path), [
      `${b.slug}-pod-1.log`,
      `${b.slug}-pod-2.log`
    ]);
    assert.equal(fs.statSync(b.staging_archive_path).mode & 0o777, 0o775);
    assert.ok(
      !fs.existsSync(b.fallback_archive_path),
      'staging basarili iken fallback zip yazildi'
    );
  }
  assert.ok(parcaYok(a.staging), 'staging de yarim .part dosyasi kaldi');
});

test('AR2 staging yazilamaz: hata basari sayilmaz, fallback e gider, gercek hata metni kaydedilir', (t) => {
  if (process.getuid?.() === 0) {
    t.skip('root olarak yazma izni kisitlanamaz');
    return;
  }
  const a = alan(t);
  fs.mkdirSync(a.staging);
  fs.chmodSync(a.staging, 0o555);
  const r = kostur(
    t,
    ARSIV_GOREVLERI,
    {
      archivable_units: a.birimler,
      staging_dir: a.staging,
      fallback_dir: a.fallback,
      staging_dir_stat: { stat: { exists: true, isdir: true } }
    },
    ARSIV_CIKTISI
  );
  if (!r) {
    return;
  }
  assert.deepEqual(
    r.fallback,
    a.birimler.map((b) => b.slug)
  );
  assert.match(r.hata, /PermissionError/, `hata metni bos ya da genel: ${r.hata}`);
  assert.doesNotMatch(r.hata, /MODULE FAILURE/);
  for (const b of a.birimler) {
    assert.equal(zipIcerigi(b.fallback_archive_path).length, 2);
  }
  assert.ok(parcaYok(a.staging), 'staging de yarim .part dosyasi kaldi');
  assert.ok(parcaYok(a.fallback), 'fallback te yarim .part dosyasi kaldi');
});

test('AR3 staging dizini yok: arsiv gorevi atlanir, hepsi fallback e, sebep yazilir', (t) => {
  const a = alan(t);
  const r = kostur(
    t,
    ARSIV_GOREVLERI,
    {
      archivable_units: a.birimler,
      staging_dir: a.staging,
      fallback_dir: a.fallback,
      staging_dir_stat: { stat: { exists: false } }
    },
    ARSIV_CIKTISI
  );
  if (!r) {
    return;
  }
  assert.deepEqual(
    r.fallback,
    a.birimler.map((b) => b.slug)
  );
  assert.equal(r.hata.trim(), `Staging dizini kullanilamiyor: ${a.staging}`);
  for (const b of a.birimler) {
    assert.equal(zipIcerigi(b.fallback_archive_path).length, 2);
  }
});

test('AR4 birimler kimlik bilgisi tasimaz: anahtar kumesi tam, url / username / password yok', (t) => {
  // Kume kaydi parola alani TASIMAZ (test parola yazmaz): gorev parolaya basvurursa Jinja tanimsiz hatasiyla duser.
  const r = kostur(
    t,
    ['Build fetch units (cluster x target)'],
    {
      fetch_units: [],
      resolved_clusters: [
        {
          cluster_name: 'c1',
          env: 'test',
          tenant: 'hosting',
          inventory_key: 'hosting_test',
          url: 'https://api.c1.ornek.invalid:6443',
          username: 'svc-ornek'
        }
      ],
      logx_targets: [{ namespace: 'ns1', app_name: 'payment' }],
      remote_work_dir: '/tmp/logx_v2_ocp_fetch_1_b1',
      staging_dir: '/sw/BMW_PORTAL/logs/ocp',
      fallback_dir: '/tmp/logx-v2-fallback',
      archive_id: 'a1'
    },
    'fetch_units'
  );
  if (!r) {
    return;
  }
  assert.equal(r.length, 1);
  assert.deepEqual(Object.keys(r[0]).sort(), [
    'app_name',
    'archive_name',
    'cluster_name',
    'fallback_archive_path',
    'namespace',
    'slug',
    'staging_archive_path',
    'work_dir'
  ]);
  assert.doesNotMatch(JSON.stringify(r), /svc-ornek|ornek\.invalid/);
});

// Playbook'u Python ile gezen ortak denetim; sonuc JSON.
function denetle(t, betik) {
  const r = spawnSync(PY, ['-c', betik, PLAYBOOK], { encoding: 'utf8' });
  if (r.status !== 0 && /No module named 'yaml'/.test(r.stderr)) {
    if (process.env.CI === 'true') {
      assert.fail('CI=true ama PyYAML yok');
    }
    t.skip('PyYAML yok');
    return null;
  }
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('AR5 parola gecen her gorev no_log tasir; uzak hostta community.* modulu yok', (t) => {
  const r = denetle(
    t,
    String.raw`
import sys, json, yaml
pb = yaml.safe_load(open(sys.argv[1], encoding='utf-8'))
def gez(liste):
    for g in liste or []:
        if isinstance(g, dict):
            yield g
            for k in ('block', 'rescue', 'always', 'tasks'):
                yield from gez(g.get(k))
acik, topluluk, parolali = [], [], 0
for p in pb:
    for g in gez(p.get('tasks')):
        if 'block' in g:
            continue
        if 'password' in json.dumps(g):
            parolali += 1
            if g.get('no_log') is not True:
                acik.append(g.get('name'))
        if p.get('hosts') != 'localhost':
            topluluk += [g.get('name') + ' -> ' + k for k in g if k.startswith('community.')]
print(json.dumps({'acik': acik, 'topluluk': topluluk, 'parolali': parolali}))
`
  );
  if (!r) {
    return;
  }
  assert.deepEqual(r.acik, [], 'no_log tasimayan gorev parolaya basvuruyor (AWX cikisina sizar)');
  assert.ok(r.parolali >= 4, `parola gecen gorev sayisi ${r.parolali}: denetim kor`);
  assert.deepEqual(
    r.topluluk,
    [],
    'uzak hostta koleksiyon modulu: bastion Python surumune baglanir'
  );
});

test('AR6 zip betigi Python 2.7 / 3.6 sozdizimiyle: f-string, := , __future__ yok; yalniz standart modul', (t) => {
  const r = denetle(
    t,
    String.raw`
import sys, json, ast, yaml
pb = yaml.safe_load(open(sys.argv[1], encoding='utf-8'))
betik = next(p['vars']['logx_zip_betigi'] for p in pb if 'logx_zip_betigi' in (p.get('vars') or {}))
agac = ast.parse(betik)
yasak = []
moduller = set()
for d in ast.walk(agac):
    if isinstance(d, ast.JoinedStr):
        yasak.append('f-string')
    if type(d).__name__ == 'NamedExpr':
        yasak.append(':=')
    if isinstance(d, ast.ImportFrom):
        yasak.append('from ' + str(d.module))
    if isinstance(d, ast.Import):
        moduller.update(a.name for a in d.names)
print(json.dumps({'yasak': yasak, 'moduller': sorted(moduller)}))
`
  );
  if (!r) {
    return;
  }
  assert.deepEqual(r.yasak, []);
  assert.deepEqual(r.moduller, ['glob', 'os', 'sys', 'zipfile']);
});
