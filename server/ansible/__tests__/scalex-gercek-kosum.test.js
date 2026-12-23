// server/ansible/__tests__/scalex-gercek-kosum.test.js - ScaleX playbook'lari (discovery.yml, main.yml) GERCEK
// ansible-playbook ile bastan sona (duzenek: fixtures/ansible-kosum.cjs). `ssh` komutu bu makinede kosturur; `oc`
// cluster basina bir modelden yanit verir (fixtures/scalex-sahte-oc.cjs). Parola calisma aninda uretilir.
//   SG1 kesif: butun cluster'lar okunur, tek jump'ta tek ssh turu vardir; ulasilamayan jump'in cluster'i sebebiyle
//       basarisizdir, otekiler okunur
//   SG2 islem: kuru kosu hicbir seyi degistirmez; uygulama her cluster'da kendi uygulama listesiyle yapilir ve
//       dogrulanir; ayni cluster iki kez istense de bir kez kosar
//   SG3 guvenlik sirasi: bir cluster'in on kontrolu dustuyse HICBIR cluster'da degisiklik yapilmaz; kismi calistirma
//       acikca istendiyse saglam cluster'da yapilir
//   SG4 cluster'lar AYNI ANDA kosar, on kontroller bitmeden execute baslamaz; runner'a beklenen degiskenler gider
//   SG5 sonucu gelmeyen cluster sessizce kaybolmaz: runner'in hatasi, sarmalayicinin olmesi, arka plan isinin
//       bulunamamasi ve bitmemesi sebebiyle FAIL satiri olur
//   SG6 parola `oc login`e STDIN'den ulasir: hicbir komutun argumaninda, surec listesinde, is olayinda ve geride kalan
//       dosyada yer almaz; yarida kalmis isten kalan girdi dizini silinir
//   SG7 eksik kopyalanmis paket (eski sarmalayici ya da runner) hicbir sunucuya baglanmadan durur, sebep yayinlanir
// Ansible ya da `timeout` yoksa gerekceli atlanir.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const { SCALEX_PKG } = require('../paths.cjs');
const { buildScaleXClusterCatalog } = require('../../scalex/launch.cjs');
const { EXPECTED_PACKAGE_VERSION: SURUM } = require('../../scalex/result.cjs');
const { varsayilanSira } = require('../../util/siralama.cjs');
const { BASH } = require('./fixtures/kabuk.cjs');
const { HAS_ANSIBLE, YAZ, duzenekKur, argumanlar } = require('./fixtures/ansible-kosum.cjs');

const HAS_TIMEOUT = spawnSync(BASH, ['-c', 'timeout 1 true'], { stdio: 'ignore' }).status === 0;
const HAZIR = HAS_ANSIBLE && HAS_TIMEOUT;
const ATLA = { skip: !HAZIR && 'ansible-playbook ya da timeout yok' };
const SAHTE_OC = path.join(__dirname, 'fixtures', 'scalex-sahte-oc.cjs');

const PAROLA = sahteSir('Kume');
const BETIKLER = {
  ssh: `for son; do :; done
case " $* " in *" kapali "*) echo "ssh: connect to host kapali port 22: Connection refused" >&2; exit 255 ;; esac
HOME="$TMPDIR" exec /bin/sh -c "$son"`,
  curl: 'exit 0',
  oc: `if [ "$1" = login ]; then IFS= read -r girdi; yaz oc-girdi - - "$girdi"; exit 0; fi
SAHTE_OC_MODEL="$MODELLER/$CLUSTER.json" exec node ${JSON.stringify(SAHTE_OC)} "$@"`
};

// Her cluster otekiler de baslayana kadar bekler: SERI kosuda bekleme tavana vurur ve iz ic ice gecmez.
const SAHTE_RUNNER = `#!/bin/bash
PACKAGE_VERSION="${SURUM}"
${YAZ}
env >"$TMPDIR/ortam-$CLUSTER"
yaz basla - - "$SCALEX_PHASE" "$CLUSTER"
for _ in $(seq 150); do
  [ "$(tr '\\036' '\\n' <"$ARGUMAN_GUNLUGU" | grep -c "^basla.*$SCALEX_PHASE")" -ge 2 ] && break
  sleep 0.1
done
yaz bitti - - "$SCALEX_PHASE" "$CLUSTER"
case "$CLUSTER" in bos) exit 0 ;; esac
printf '%s;%s;%s;Deployment;%s;OK;ok\\n' "$CLUSTER" "$JUMP_SERVER" "$APP_RAW" "$SCALEX_PHASE"
case "$CLUSTER" in kirik) echo 'runner; patladi' >&2; exit 3 ;; esac
`;

// Paketin kopyalari: gorev dosyalari ve sarmalayici gercek, adi gecen dosyalar degisiktir.
const GOREV = 'tasks/09_run_on_jumps.yml';
const RUNNER = { 'files/scalex_runner.sh': () => SAHTE_RUNNER };
const degistir = (eski, yeni) => (metin) => {
  assert.ok(metin.includes(eski), `hedef satir bulunamadi: ${eski}`);
  return metin.replaceAll(eski, yeni);
};
const PAKETLER = {
  sahte: RUNNER,
  // `async_status` jump'ta degil de baska makinede kossaydi: is dosyasi orada yoktur.
  delegesiz: {
    ...RUNNER,
    [GOREV]: degistir(
      '  delegate_to: "{{ item._run_host }}"\n',
      '  vars: { ansible_async_dir: "{{ playbook_dir }}/baska-makine" }\n'
    )
  },
  // Sarmalayici bitti isareti basamadan olurse. Girdiyi tuketir: tuketmeden cikan surec Ansible'in yazmasiyla yarisir.
  olen: {
    ...RUNNER,
    'files/scalex_batch.sh': () =>
      `# PACKAGE_VERSION="${SURUM}"\ncat >/dev/null\necho 'sarmalayici oldu' >&2\nexit 5\n`
  },
  // Arka plan isi yoklama suresi icinde bitmezse. Suresi dolan isi Ansible oldurur; bekleme yavas makinede de yeter.
  asili: {
    ...RUNNER,
    [GOREV]: degistir('(_run_seconds | int) + 60', '2'),
    'files/scalex_batch.sh': () => `# PACKAGE_VERSION="${SURUM}"\nexec sleep 60\n`
  },
  eskiSarmalayici: {
    'files/scalex_batch.sh': degistir(`PACKAGE_VERSION="${SURUM}"`, 'PACKAGE_VERSION="25"')
  },
  eskiRunner: {
    'files/scalex_runner.sh': degistir(`PACKAGE_VERSION="${SURUM}"`, 'PACKAGE_VERSION="25"')
  }
};

const KESIF = { playbook: 'discovery.yml', ev: { discovery_mode: 'workloads' } };
const ISLEM = {
  playbook: 'main.yml',
  ev: {
    operation_action: 'stop',
    execution_mode: 'apply',
    change_confirmation: 'true',
    bulk_change_confirmation: 'true',
    target_app_names: 'app-1,app-2',
    verification_timeout: 5,
    mail_to: 'rapor@ornek.invalid'
  }
};
const islem = (ev) => ({ ...ISLEM, ev: { ...ISLEM.ev, ...ev } });
// Cluster basina ayri uygulama listesi ve tip haritasi.
const AYRI = {
  scalex_cluster_apps: { c1: 'app-1', c2: 'app-2' },
  cluster_workload_kinds: { c1: 'app-1=deploy', c2: 'app-2=deploy' }
};
// `jump`: cluster -> jump sunucusu; `eksik`: uygulamalari olmayan cluster; `paket`: kosulan kopya.
const SENARYOLAR = {
  kesif: KESIF,
  kesifIkiJump: { ...KESIF, jump: { c1: 'j1', c2: 'j2', c3: 'kapali' } },
  kuru: islem({ execution_mode: 'dry_run' }),
  uygula: islem(AYRI),
  tekrar: islem({ scalex_target_clusters: ['c1', 'c1'], target_app_names: 'app-1' }),
  kati: { ...islem({}), eksik: 'c1' },
  kismi: { ...islem({ allow_partial_execution: 'true' }), eksik: 'c1' },
  kesifSahte: { ...KESIF, paket: 'sahte' },
  kesifSahteIkiJump: { ...KESIF, paket: 'sahte', jump: { c1: 'j1', c2: 'j2' } },
  islemSahte: { ...islem(AYRI), paket: 'sahte' },
  islemSahteIkiJump: { ...islem(AYRI), paket: 'sahte', jump: { c1: 'j1', c2: 'j2' } },
  bozukRunner: { ...KESIF, paket: 'sahte', jump: { kirik: 'j1', bos: 'j1' } },
  delegesiz: { ...KESIF, paket: 'delegesiz', jump: { c1: 'j1', c2: 'j2' } },
  olen: { ...KESIF, paket: 'olen' },
  asili: { ...KESIF, paket: 'asili', jump: { c1: 'j1', c2: 'j2' } },
  eskiSarmalayici: { ...KESIF, paket: 'eskiSarmalayici' },
  eskiRunner: { ...ISLEM, paket: 'eskiRunner' }
};
const TEK_JUMP = { c1: 'j1', c2: 'j1' };

let duzenek;
let SONUC = {};
let surecte;
const gecici = (ad) => path.join(duzenek.kok, `gecici-${ad}`);

before(async () => {
  if (!HAZIR) {
    return;
  }
  const scalex = path.join('bmw_portal', path.relative(path.dirname(SCALEX_PKG), SCALEX_PKG));
  duzenek = duzenekKur({
    betikler: BETIKLER,
    yerel: [],
    gizli: PAROLA,
    hazirla: (kok) => {
      const kimlik = path.join(kok, 'agac', 'bmw_openshift_jobs', 'global_variables');
      fs.mkdirSync(kimlik, { recursive: true });
      fs.writeFileSync(path.join(kimlik, 'credentials.yaml'), `ornek_anahtar: '${PAROLA}'\n`);
      fs.writeFileSync(
        path.join(kimlik, 'mail_vars.yml'),
        JSON.stringify({
          smtp_host: 'posta.invalid',
          smtp_port: 25,
          mail_from: 'gonderen@ornek.invalid',
          mail_subject_prefix: 'ORNEK'
        })
      );
      const asil = path.join(kok, 'agac', scalex, 'scalex_app');
      // Posta bu testin konusu degil; modul (community.general) kurulu olmayabilir.
      fs.writeFileSync(
        path.join(asil, 'tasks', '30_send_mail.yml'),
        '- ansible.builtin.meta: noop\n'
      );
      for (const [ad, dosyalar] of Object.entries(PAKETLER)) {
        const kopya = path.join(kok, 'agac', scalex, ad);
        fs.cpSync(asil, kopya, { recursive: true });
        for (const [dosya, yaz] of Object.entries(dosyalar)) {
          const yol = path.join(kopya, dosya);
          fs.writeFileSync(yol, yaz(fs.readFileSync(yol, 'utf8')));
        }
      }
    }
  });
  const hazir = Object.entries(SENARYOLAR).map(([ad, s]) => {
    const jump = s.jump || TEK_JUMP;
    const clusters = Object.keys(jump);
    const modeller = path.join(duzenek.kok, `model-${ad}`);
    fs.mkdirSync(modeller);
    for (const kume of clusters) {
      const deploy = kume === s.eksik ? [] : ['app-1', 'app-2'].map((name) => ({ name, spec: 2 }));
      fs.writeFileSync(
        path.join(modeller, `${kume}.json`),
        JSON.stringify({ nesneler: { deploy } })
      );
    }
    fs.mkdirSync(gecici(ad));
    for (const [eski, saat] of [
      ['eski', 4],
      ['suren', 1]
    ]) {
      const dizin = path.join(gecici(ad), `scalex_batch_${eski}`);
      const zaman = new Date(Date.now() - saat * 3600e3);
      fs.mkdirSync(dizin);
      fs.utimesSync(dizin, zaman, zaman);
    }
    const katalog = buildScaleXClusterCatalog({
      env: 'lab',
      tenant: 'ornek',
      clusters,
      hosts: jump,
      meta: Object.fromEntries(
        clusters.map((c) => [
          c,
          { api_url: `https://${c}.invalid:6443`, vault_credential_key: 'ornek_anahtar' }
        ])
      )
    });
    katalog.defaults.oc_paths = [path.join(duzenek.kok, 'bin', 'oc')];
    const ev = {
      username: 'ornek-kul',
      scalex_clusters_override: katalog,
      scalex_target_clusters: clusters,
      target_platform: 'ornek',
      target_environment: 'lab',
      target_namespace: 'ornek-ns',
      cluster_selection_mode: 'all',
      target_cluster_name: 'all',
      ...s.ev
    };
    const ortam = {
      AWX_JOB_ID: '7',
      MODELLER: modeller,
      TMPDIR: gecici(ad),
      ANSIBLE_SSH_TRANSFER_METHOD: 'piped',
      ANSIBLE_SSH_CONTROL_PATH_DIR: path.join(duzenek.kok, 'cp')
    };
    const playbook = path.join(scalex, s.paket || 'scalex_app', s.playbook);
    return [ad, { playbook, ev, ortam }];
  });
  ({ sonuc: SONUC, surecte } = await duzenek.hepsiniOynat(Object.fromEntries(hazir)));
});

after(() => duzenek?.kapat());

const kesifSonucu = (ad) => SONUC[ad].yayin.scalex_discovery_result;
const islemSonucu = (ad) => SONUC[ad].yayin.scalex_result;
/** Cluster'daki replica sayilari (sahte `oc`nin modeli). */
const replicalar = (ad, kume) =>
  Object.fromEntries(
    JSON.parse(
      fs.readFileSync(path.join(duzenek.kok, `model-${ad}`, `${kume}.json`), 'utf8')
    ).nesneler.deploy.map((d) => [d.name, d.spec])
  );
const patchler = (ad) => argumanlar(SONUC[ad], 'oc', 'patch');

test('SG1 kesif: her cluster okunur, tek jump tek ssh turudur', ATLA, () => {
  const k = kesifSonucu('kesif');
  assert.equal(SONUC.kesif.kod, 0, SONUC.kesif.cikti.slice(-2000));
  assert.deepEqual([k.overall_status, k.failed_clusters, k.package_version], ['ok', [], SURUM]);
  const uygulamalar = k.items
    .filter((i) => i.step === 'WORKLOAD')
    .map((i) => `${i.cluster} ${i.app}`);
  assert.deepEqual(uygulamalar, ['c1 app-1', 'c1 app-2', 'c2 app-1', 'c2 app-2']);
  assert.equal(baglantilar(SONUC.kesif).length, 1);
});

test('SG1 kesif: ulasilamayan jump yalniz kendi cluster`ini dusurur', ATLA, () => {
  const k = kesifSonucu('kesifIkiJump');
  assert.equal(SONUC.kesifIkiJump.kod, 0, SONUC.kesifIkiJump.cikti.slice(-2000));
  assert.deepEqual([k.overall_status, k.failed_clusters], ['partial', ['c3']]);
  assert.equal(k.items.filter((i) => i.step === 'WORKLOAD').length, 4);
  const [hata] = k.items.filter((i) => i.status === 'FAIL');
  assert.match(hata.detail, /^Discovery could not complete .*Connection refused/);
});

test(
  'SG2 islem: kuru kosu degistirmez, uygulama cluster basina kendi listesiyle yapilir',
  ATLA,
  () => {
    assert.equal(SONUC.kuru.kod, 0, SONUC.kuru.cikti.slice(-2000));
    assert.deepEqual(patchler('kuru'), []);
    assert.equal(SONUC.uygula.kod, 0, SONUC.uygula.cikti.slice(-2000));
    assert.deepEqual(replicalar('uygula', 'c1'), { 'app-1': 0, 'app-2': 2 });
    assert.deepEqual(replicalar('uygula', 'c2'), { 'app-1': 2, 'app-2': 0 });
    const dogrulanan = islemSonucu('uygula').targets.filter((t) => t.verified);
    assert.deepEqual(
      dogrulanan.map((t) => `${t.cluster} ${t.app} ${t.status}`),
      ['c1 app-1 OK', 'c2 app-2 OK']
    );
    // Iki kez istenen cluster: on kontrol ve uygulama icin birer giris.
    assert.deepEqual(islemSonucu('tekrar').clusters, ['c1']);
    assert.equal(argumanlar(SONUC.tekrar, 'oc-girdi').length, 2);
  }
);

test(
  'SG3 bir on kontrol dustuyse hicbir cluster degismez; kismi calistirma aciksa saglam olan degisir',
  ATLA,
  () => {
    const kati = islemSonucu('kati');
    assert.deepEqual([SONUC.kati.kod, kati.overall_status, kati.strict_blocked], [2, 'FAIL', true]);
    assert.ok(kati.rows.some((x) => x.startsWith('GLOBAL;-;-;-;BLOCKED;FAIL;')));
    assert.deepEqual(patchler('kati'), []);
    assert.deepEqual(replicalar('kati', 'c2'), { 'app-1': 2, 'app-2': 2 });
    assert.equal(islemSonucu('kismi').strict_blocked, false);
    assert.deepEqual(replicalar('kismi', 'c2'), { 'app-1': 0, 'app-2': 0 });
  }
);

for (const ad of ['kesifSahte', 'kesifSahteIkiJump', 'islemSahte', 'islemSahteIkiJump']) {
  test(`SG4 ${ad}: cluster'lar ayni anda kosar, fazlar sirayladir`, ATLA, () => {
    const r = SONUC[ad];
    assert.equal(r.kod, 0, r.cikti.slice(-2000));
    const iz = r.cagrilar.filter((c) => c.betik === 'basla' || c.betik === 'bitti');
    const fazlar = SENARYOLAR[ad].playbook === 'main.yml' ? ['precheck', 'execute'] : ['discover'];
    // Her fazda once iki `basla`, sonra iki `bitti`; ikinci faz birincinin tamamindan sonra.
    assert.deepEqual(
      iz.map((c) => `${c.arg[0]} ${c.betik}`),
      fazlar.flatMap((f) => [`${f} basla`, `${f} basla`, `${f} bitti`, `${f} bitti`])
    );
  });
}

/** ssh ile gidilen komutlar; Ansible'in `ssh -o ControlPersist` yoklamasi baglanti degildir. */
const baglantilar = (r) => argumanlar(r, 'ssh').filter((a) => a.at(-1).includes('/bin/sh'));
/** Runner'in gordugu ortam (son faz). */
const ortami = (ad, kume) =>
  Object.fromEntries(
    fs
      .readFileSync(path.join(gecici(ad), `ortam-${kume}`), 'utf8')
      .split('\n')
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])
  );
const ORTAK = {
  OCP_USERNAME: 'ornek-kul',
  CREATED_BY: 'ornek-kul',
  NS: 'ornek-ns',
  WORKLOAD_KIND: 'auto',
  TLS_VERIFY: 'false',
  JOB_ID: '7'
};
const KESIF_ORTAMI = {
  ...ORTAK,
  SCALEX_PHASE: 'discover',
  DISCOVERY_MODE: 'workloads',
  NS_LIST: 'ornek-ns',
  APP_RAW: '',
  ACTION: '',
  SCALEX_LIVE_PROBE_APPS: '',
  SCALEX_EXTRA_KINDS: '',
  SCALEX_EXTRA_KINDS_SCANNED: 'no'
};
const ISLEM_ORTAMI = {
  ...ORTAK,
  SCALEX_PHASE: 'execute',
  SCALEX_BATCH_EXECUTE: 'true',
  ACTION: 'stop',
  TARGET: '0',
  VERIFY_WARN_SECONDS: '5',
  VERIFY_FAIL_SECONDS: '10',
  WAIT_ATTEMPTS: '3',
  WAIT_SECONDS: '2',
  SCALE_WARN_THRESHOLD: '100',
  HPA_PIN: 'false'
};

test('SG4 runner`a her cluster icin beklenen degiskenler gider, otekilerinki gitmez', ATLA, () => {
  for (const [ad, sabit] of [
    ['kesifSahte', KESIF_ORTAMI],
    ['kesifSahteIkiJump', KESIF_ORTAMI],
    ['islemSahte', ISLEM_ORTAMI],
    ['islemSahteIkiJump', ISLEM_ORTAMI]
  ]) {
    const jump = SENARYOLAR[ad].jump || TEK_JUMP;
    for (const kume of Object.keys(jump)) {
      const ortam = ortami(ad, kume);
      const beklenen = {
        ...sabit,
        CLUSTER: kume,
        JUMP_SERVER: jump[kume],
        JUMP_LABEL: jump[kume],
        API_URL: `https://${kume}.invalid:6443`,
        OCP_PASSWORD: PAROLA,
        OCP_OC_PATHS: path.join(duzenek.kok, 'bin', 'oc'),
        ...(sabit === ISLEM_ORTAMI && {
          APP_RAW: AYRI.scalex_cluster_apps[kume],
          WORKLOAD_KINDS: AYRI.cluster_workload_kinds[kume]
        })
      };
      const gelen = Object.fromEntries(Object.keys(beklenen).map((k) => [k, ortam[k]]));
      assert.deepEqual(gelen, beklenen, `${ad} ${kume}`);
      const kalan = Object.keys(ortam).filter((k) => /^SCALEX_(T\d|BATCH_(?!EXECUTE))/.test(k));
      assert.deepEqual(kalan, [], `${ad} ${kume}: sarmalayicinin degiskenleri runner'a gecti`);
    }
  }
});

test('SG4 runner`in ortamdan okudugu her degiskeni gorevler verir', () => {
  const runner = fs.readFileSync(
    path.join(SCALEX_PKG, 'scalex_app', 'files', 'scalex_runner.sh'),
    'utf8'
  );
  const okunan = [...runner.matchAll(/^[A-Z_]+="\$\{([A-Z_]+):-/gm)].map((m) => m[1]);
  assert.ok(okunan.length > 20, 'okunan degiskenler bulunamadi');
  const verilen = { ...KESIF_ORTAMI, ...ISLEM_ORTAMI };
  const cluster = [
    'CLUSTER',
    'JUMP_SERVER',
    'API_URL',
    'OCP_PASSWORD',
    'OCP_OC_PATHS',
    'WORKLOAD_KINDS'
  ];
  assert.deepEqual(
    okunan.filter((k) => !(k in verilen) && !cluster.includes(k)),
    []
  );
});

const TASIMA = 'Discovery could not complete because of SSH/transport/shell/runtime failure';
for (const [ad, sebep] of [
  ['delegesiz', /^\(rc=-: could not find job\)$/],
  ['olen', /^\(rc=5: sarmalayici oldu/],
  ['asili', /^\(rc=-: (did not finish in time|Timeout exceeded)\)$/]
]) {
  test(`SG5 ${ad}: sonucu gelmeyen cluster sebebiyle FAIL olur`, ATLA, () => {
    const k = kesifSonucu(ad);
    assert.deepEqual([k.overall_status, k.failed_clusters], ['error', ['c1', 'c2']]);
    assert.deepEqual(
      k.items.map((i) => [i.cluster, i.step, i.status]),
      ['c1', 'c2'].map((c) => [c, 'RUNNER', 'FAIL'])
    );
    for (const { detail } of k.items) {
      assert.ok(detail.startsWith(`${TASIMA} `), detail);
      assert.match(detail.slice(TASIMA.length + 1), sebep);
    }
  });
}

test('SG5 bozukRunner: hatali cikis ve bos cevap FAIL satiri olur, satirlar atilmaz', ATLA, () => {
  const satir = kesifSonucu('bozukRunner').items.map((i) => `${i.cluster} ${i.status} ${i.detail}`);
  assert.deepEqual(satir, [
    'kirik OK ok',
    `kirik FAIL ${TASIMA} (rc=3: runner  patladi)`,
    'bos FAIL Discovery returned no structured result rows'
  ]);
});

/** Dizindeki dosyalarin (alt dizinler dahil) yollari. */
const dosyalar = (dizin) =>
  fs
    .readdirSync(dizin, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.join(d.parentPath, d.name));

for (const [ad, { playbook, paket, jump = TEK_JUMP }] of Object.entries(SENARYOLAR)) {
  test(`SG6 ${ad}: parola yalniz oc login'e ulasir, geride kalmaz`, ATLA, () => {
    const r = SONUC[ad];
    const girisler = argumanlar(r, 'oc-girdi');
    assert.ok(girisler.every(([deger]) => deger === PAROLA));
    if (!paket) {
      const faz = playbook === 'main.yml' && r.yayin.scalex_result.mode === 'apply' ? 2 : 1;
      const kume = Object.values(jump).filter((j) => j !== 'kapali').length;
      const beklenen = { kati: 2, tekrar: 2 }[ad] ?? kume * faz;
      assert.equal(girisler.length, beklenen);
    }
    const komutlar = r.cagrilar.filter((c) => c.betik !== 'oc-girdi');
    assert.ok(!JSON.stringify(komutlar).includes(PAROLA), 'parola komut satirinda');
    const tasiyan = r.olaylar.filter((o) => JSON.stringify(o.sonuc).includes(PAROLA));
    assert.deepEqual([...new Set(tasiyan.map((o) => o.gorev))], []);
    assert.ok(!r.cikti.includes(PAROLA), 'parola is ciktisinda');
    // Duzenegin kendi kayitlari disindaki dosyalar.
    const kalan = [path.join(duzenek.kok, ad), gecici(ad)]
      .flatMap(dosyalar)
      .filter((d) => !/^(argumanlar$|ortam-)/.test(path.basename(d)))
      .filter((d) => fs.readFileSync(d, 'latin1').includes(PAROLA));
    assert.deepEqual(kalan, [], 'parola diskte kaldi');
    // Eski dizini arka plan isinin girdi adimi siler, suren isinkine dokunmaz.
    const arkaPlan = r.olaylar.some(
      (o) => o.gorev.includes('Hand the input over') && o.tur === 'runner_item_on_ok'
    );
    assert.deepEqual(
      fs
        .readdirSync(gecici(ad))
        .filter((d) => d.startsWith('scalex_batch_'))
        .sort(varsayilanSira),
      [...(arkaPlan ? [] : ['scalex_batch_eski']), 'scalex_batch_suren']
    );
  });
}

test('SG6 parola hicbir kosuda surec listesinde gorunmez', ATLA, () => {
  assert.equal(surecte, false);
});

test('SG7 eksik kopyalanmis paket sunucuya baglanmadan durur, sebep yayinlanir', ATLA, () => {
  for (const ad of ['eskiSarmalayici', 'eskiRunner']) {
    assert.equal(SONUC[ad].kod, 2, ad);
    assert.deepEqual(baglantilar(SONUC[ad]), [], ad);
  }
  const EKSIK = /ScaleX paketi eksik kopyalanmis/;
  assert.match(kesifSonucu('eskiSarmalayici').items[0].detail, EKSIK);
  assert.match(islemSonucu('eskiRunner').validation_error, EKSIK);
});
