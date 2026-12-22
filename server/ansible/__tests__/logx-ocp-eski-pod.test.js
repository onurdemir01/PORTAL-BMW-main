// server/ansible/__tests__/logx-ocp-eski-pod.test.js - LogX OCP: eski pod adi ve genel sonuc (2026-12-09).
//
// Uretim: sihirbazda secilen POD (fx-engine-middleware-6d8bcf9bd7-qgw9k) yeniden baslamis, adi degismisti; alt dize
// eslesmesi hicbir pod bulmadi ve sonuc no_match oldu. Ayrica log alinan bir hedef varken arsiv olusmadiginda genel
// sonuc 'failed' yerine 'no_match' diyordu ("Ayrinti" de bos geliyordu).
//
// Bu dosya GERCEK playbook'tan iki parcayi OLDUGU GIBI cikarir (Python + PyYAML; kopya yok) ve GERCEK ansible-playbook
// ile kosturur: "Filter pod names in memory" gorevi (sahte `oc get pods` sonucuyla) ve "Publish final LogX result"
// gorevinin overall_status ifadesi.
//   EP1 eski Deployment pod adi: ayni is yukunun GUNCEL pod'lari alinir, pod_yedek { istenen, kullanilan }
//   EP2 var olan pod / uygulama adi: dogrudan eslesme aynen, pod_yedek bos; baska is yukunun pod'u alinmaz
//   EP3 hicbir sey eslesmez (pod bicimi de degil) -> bos; DeploymentConfig (-<n>-<5>) bicimi de taban adla bulunur
//   EP4 overall_status: log alinan hedef varken arsiv yoksa 'failed'; hic pod yoksa 'no_match'; arsiv varsa success
//   EP5 "Hicbir arsiv" mesaji AYRINTI tasir: staging_error bos olsa da beklenen yollar, stat ve arsiv modulu mesaji
// Ansible yoksa yerelde gerekceli atlar; CI'da (CI=true) atlamak HATADIR (VT0 deseni).
'use strict';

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

// Gercek playbook'tan iki gorevi cikarip kucuk bir playbook kuran Python (ansible'in kendi PyYAML'i).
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
bul = lambda ad: next(g for g in gorevler if g.get('name') == ad)
filtre = dict(bul('Filter pod names in memory'))
filtre.pop('no_log', None)
ozet = bul('Publish final LogX result')['ansible.builtin.set_stats']['data']['logx_result']['overall_status']
mesaj = bul('Fail when no archive could be produced')['ansible.builtin.fail']['msg']
gorev = [
    {'set_fact': {'cluster_pod_matches': []}},
    filtre,
    {'set_fact': {'genel_sonuc': ozet}, 'vars': senaryo['ozet']},
    {'set_fact': {'hata_mesaji': mesaj}, 'vars': senaryo.get('mesaj', {})},
    {'copy': {'content': '{{ {"eslesme": cluster_pod_matches, "genel": genel_sonuc | trim, "mesaj": hata_mesaji} | to_json }}',
              'dest': senaryo['cikti']}},
]
yaml.safe_dump([{'hosts': 'localhost', 'gather_facts': False, 'connection': 'local',
                 'vars': {'pod_list_wait': {'results': senaryo['sonuclar']}}, 'tasks': gorev}],
               open(hedef, 'w', encoding='utf-8'), allow_unicode=True)
`;

const birim = (app) => ({
  cluster_name: 'c1',
  namespace: 'ns1',
  app_name: app,
  slug: `c1__ns1__${app}`
});
const sonuc = (app, podlar) => ({
  item: { unit: birim(app) },
  rc: 0,
  failed: false,
  stdout_lines: podlar.map((p) => `pod/${p}`)
});
const MESAJ_BOS = {
  staging_dir: '/s',
  fallback_dir: '/f',
  staging_dir_stat: { stat: { isdir: true } },
  staging_error: '',
  remote_work_dir: '/tmp/logx_v2_ocp_fetch_x'
};
const OZET_BOS = {
  merged_clusters: [],
  staged_files: [],
  bastion_summaries: []
};

function kostur(t, sonuclar, ozet = OZET_BOS, mesaj = MESAJ_BOS) {
  if (!HAS_ANSIBLE) {
    t.skip('ansible-playbook yok (CI=true iken EP0 zorlar)');
    return null;
  }
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'logx-eski-pod-'));
  try {
    const cikti = path.join(dizin, 'cikti.json');
    const mini = path.join(dizin, 'mini.yml');
    const py = ansiblePythonu() || 'python3';
    const u = spawnSync(
      py,
      ['-c', URET, PLAYBOOK, mini, JSON.stringify({ sonuclar, ozet, mesaj, cikti })],
      { encoding: 'utf8' }
    );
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

const GUNCEL = ['fx-engine-middleware-7c9f6b8d4b-x2kq8', 'fx-engine-middleware-7c9f6b8d4b-m4zpt'];
const DIGER = ['fx-engine-middleware-api-5d7f9c6b8-abcde', 'payment-7f8b9c6d5-zzzzz'];

test('EP0 CI`da ansible KURULU (EP ailesi sessizce atlanmasin)', (t) => {
  if (process.env.CI !== 'true') {
    t.skip("yerelde bilgi amacli: CI=true degil (kapi CI'da)");
    return;
  }
  assert.ok(HAS_ANSIBLE, 'CI=true ama `ansible-playbook` yok — EP ailesi kosmuyor.');
});

test('EP1 eski Deployment pod adi: ayni is yukunun guncel podlari + pod_yedek', (t) => {
  const r = kostur(t, [sonuc('fx-engine-middleware-6d8bcf9bd7-qgw9k', [...GUNCEL, ...DIGER])]);
  if (!r) {
    return;
  }
  const [u] = r.eslesme;
  assert.deepEqual([...u.pods].sort(), [...GUNCEL].sort());
  assert.deepEqual(u.pod_yedek, {
    istenen: 'fx-engine-middleware-6d8bcf9bd7-qgw9k',
    kullanilan: 'fx-engine-middleware'
  });
  assert.equal(u.list_status, 'ok');
});

test('EP2 var olan pod ve uygulama adi: dogrudan eslesme aynen, pod_yedek bos', (t) => {
  const r = kostur(t, [
    sonuc('fx-engine-middleware-7c9f6b8d4b-x2kq8', [...GUNCEL, ...DIGER]),
    sonuc('payment', [...GUNCEL, ...DIGER])
  ]);
  if (!r) {
    return;
  }
  const [pod, uyg] = r.eslesme;
  assert.deepEqual(pod.pods, ['fx-engine-middleware-7c9f6b8d4b-x2kq8']);
  assert.deepEqual(pod.pod_yedek, {});
  assert.deepEqual(uyg.pods, ['payment-7f8b9c6d5-zzzzz']);
  assert.deepEqual(uyg.pod_yedek, {});
});

test('EP3 eslesme yok -> bos; DeploymentConfig bicimi taban adla bulunur', (t) => {
  const r = kostur(t, [
    sonuc('olmayan-uygulama', [...GUNCEL, ...DIGER]),
    sonuc('legacy-dc-12-ab1cd', ['legacy-dc-14-zz9yy', 'legacy-dc-14-deploy', 'legacy-dc-other-1'])
  ]);
  if (!r) {
    return;
  }
  const [yok, dc] = r.eslesme;
  assert.deepEqual(yok.pods, []);
  assert.deepEqual(yok.pod_yedek, {});
  assert.deepEqual(dc.pods, ['legacy-dc-14-zz9yy']);
  assert.equal(dc.pod_yedek.kullanilan, 'legacy-dc');
});

test('EP4 genel sonuc: log alinan hedef varken arsiv yoksa failed; hic pod yoksa no_match', (t) => {
  const kume = (...durumlar) => durumlar.map((status) => ({ status }));
  const arsivYok = kostur(t, [sonuc('payment', DIGER)], {
    merged_clusters: kume('ok', 'no_match'),
    staged_files: [],
    bastion_summaries: []
  });
  if (!arsivYok) {
    return;
  }
  assert.equal(arsivYok.genel, 'failed');
  const hicPod = kostur(t, [sonuc('payment', DIGER)], {
    merged_clusters: kume('no_match', 'no_match'),
    staged_files: [],
    bastion_summaries: []
  });
  assert.equal(hicPod.genel, 'no_match');
  const tamam = kostur(t, [sonuc('payment', DIGER)], {
    merged_clusters: kume('ok', 'no_match'),
    staged_files: [{ filename: 'a.zip' }],
    bastion_summaries: [{ staged_ok: true }]
  });
  // no_match hedefi basariyi bozmaz (mevcut kural): ok + arsiv -> success.
  assert.equal(tamam.genel, 'success');
});

test('EP5 "Hicbir arsiv" mesaji bos ayrinti birakmaz: yol, stat ve arsiv mesaji yazilir', (t) => {
  const r = kostur(t, [sonuc('payment', DIGER)], OZET_BOS, {
    staging_dir: '/sw/BMW_PORTAL/logs/ocp',
    fallback_dir: '/tmp/logx-v2-fallback',
    staging_dir_stat: { stat: { isdir: true } },
    staging_error: '',
    remote_work_dir: '/tmp/logx_v2_ocp_fetch_x',
    staging_stats: {
      results: [
        {
          item: {
            archive_name: 'c1__ns1__payment__a1.zip',
            staging_archive_path: '/sw/BMW_PORTAL/logs/ocp/c1__ns1__payment__a1.zip'
          },
          stat: { exists: false }
        }
      ]
    },
    fallback_stats: {
      results: [
        {
          item: { fallback_archive_path: '/tmp/logx-v2-fallback/c1__ns1__payment__a1.zip' },
          stat: { exists: true, size: 0 }
        }
      ]
    },
    staging_archive_results: {
      // command modulu sonucu (2026-12-09): basari rc 0 (yazilmaz), hata rc != 0 + stderr; ikisi de verilir.
      results: [
        { item: { archive_name: 'c1__ns1__fx__a1.zip' }, rc: 0, stderr: '' },
        {
          item: { archive_name: 'c1__ns1__payment__a1.zip' },
          rc: 1,
          stderr: 'PermissionError: [Errno 13] Permission denied\n',
          msg: 'non-zero return code'
        }
      ]
    }
  });
  if (!r) {
    return;
  }
  assert.match(r.mesaj, /Ayrinti: arsiv gorevi hata bildirmedi ama arsiv dosyasi bulunamadi/);
  assert.match(r.mesaj, /Ham loglar bastion'da: \/tmp\/logx_v2_ocp_fetch_x\./);
  assert.match(r.mesaj, /staging \/sw\/BMW_PORTAL\/logs\/ocp\/c1__ns1__payment__a1\.zip var=False/);
  assert.match(
    r.mesaj,
    /fallback \/tmp\/logx-v2-fallback\/c1__ns1__payment__a1\.zip var=True boyut=0/
  );
  assert.match(
    r.mesaj,
    /arsiv c1__ns1__payment__a1\.zip: PermissionError: \[Errno 13\] Permission denied;/
  );
  assert.doesNotMatch(r.mesaj, /c1__ns1__fx__a1/, 'basarili arsiv hata diye yazildi');
});
