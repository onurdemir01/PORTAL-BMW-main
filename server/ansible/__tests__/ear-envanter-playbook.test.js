// server/ansible/__tests__/ear-envanter-playbook.test.js — ear_envanter.yml sozlesmesi ve gercek kosu.
//
// EP1 basliktaki extra_vars listesi playbook'ta kullanilanlarla AYNI (belgelenmemis girdi yok)
// EP2 hedefte TEK gorev: `raw`, dzdo + was, kesin `timeout`, `no_log`, heredoc ACIK METIN (base64 yok)
// EP3 yapisal: tarama play'inde yalniz raw + set_fact + yazici sunucuya (portal_yazici_host; throttle 6, no_log) copy;
//     hedefe dosya yazan / betik kopyalayan gorev yok; girdi dogrulamasi + add_host; set_stats + fail
// EP4 raw komutu kabukta: python yoksa @@EAR_PYTHON_YOK@@; varsa paket isaretleri (heredoc saglam)
// EP5 GERCEK ansible-playbook: yerel hedefler, ulasilamayan host ULASILAMADI, /sw dosyalari,
//     set_stats ozeti; hedef agaci DEGISMEZ
// EP6 LIMIT KIPI (AWX'ten elle, hedefler yok): sunucular Limit'ten, cikti awx-<is>/raw, FQDN envanter
//     adi kisa BUYUK harf olur, set_stats kaynak AWX
// EP7 Limit BOS ve hedefler yok: is ilk play'de durur, hicbir sey taranmaz / yazilmaz; Limit var ama
//     awx_job_id yok (AWX disi): acik mesajla durur
// EP8 TUZAK: Portal kipi + dolu Limit -> localhost play'leri atlanir, is hicbir sey yapmadan biter
//     (Portal bu yuzden Limit alani dolu sablonla baslatmaz; davranis degisirse bu test haber verir)
// EP9 FAZ 2 GERCEK ansible-playbook (ear_deployment_kontrol=true): deployment blogu ayni dosyada tarama
//     paketinden SONRA; alim ikisini de okur; set_stats ozeti degismez; kapaliyken blok YOK
// EP10 FAZ W GERCEK ansible-playbook (ear_web_kontrol=true): web blogu ayni dosyada onceki bloklardan SONRA;
//     alim webCoz okur, tarama paketi etkilenmez; kapaliyken blok YOK
// EP12 GERCEK ansible-playbook (PR-R, 2026-11-23): tarama gorevi kesin zaman asimina duserse durum ZAMAN_ASIMI (eskiden
//      rescue HATA yaziyordu: gorev zaman asimi failed_when'i atlar; 2.16 "expected time frame", 2.21 "Timed out")
// EP11 portal_yazici_host (AWX template Variables) yoksa girdi dogrulamasi durur: hicbir sey taranmaz /
//     yazilmaz (kurum sunucu adi playbook'ta varsayilan DEGIL, K17)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pythonBul, ansiblePythonu } = require('./fixtures/python-bul.cjs');

const DIR = path.join(__dirname, '..', 'playbooks', 'bmw_portal', 'ear_envanter');
const PLAYBOOK = path.join(DIR, 'ear_envanter.yml');
const METIN = fs.readFileSync(PLAYBOOK, 'utf8');
const KOD = METIN.split('\n')
  .filter((s) => !/^\s*#/.test(s))
  .join('\n');

const PYY = pythonBul();
const HAS_ANSIBLE = spawnSync('ansible-playbook', ['--version'], { stdio: 'ignore' }).status === 0;

function yamlOku() {
  const r = spawnSync(
    PYY.komut,
    [
      ...PYY.on,
      '-c',
      'import json, sys, yaml; print(json.dumps(yaml.safe_load(sys.stdin.read())))'
    ],
    { input: METIN }
  );
  assert.equal(r.status, 0, String(r.stderr));
  return JSON.parse(String(r.stdout));
}

test('EP1 basliktaki extra_vars listesi kullanilanlarla ayni', () => {
  const baslik = METIN.split('\n').filter((s) => s.startsWith('#'));
  const belgeli = new Set(
    baslik
      .map((s) => s.match(/^#\s{3}([a-z_]+):/))
      .filter(Boolean)
      .map((m) => m[1])
  );
  for (const s of baslik) {
    for (const m of s.matchAll(/\/ (ear_[a-z_]+):/g)) {
      belgeli.add(m[1]);
    }
  }
  const kullanilan = new Set(
    [...KOD.matchAll(/\b(hedefler|ear_[a-z_]+|portal_yazici_host)\b/g)].map((m) => m[1])
  );
  // Playbook'un kendi ic adlari ve yol parcalari (girdi degil):
  for (const ic of [
    'ear_envanter',
    'ear_tara',
    'ear_hedefler',
    'ear_tarama',
    'ear_ozet',
    'ear_sonuclar',
    'ear_okuyan',
    'ear_cikti_dosyasi',
    'ear_envanter_result',
    'ear_yazici_host',
    'ear_parti_siniri',
    'ear_alt_dizin',
    'ear_host_adi',
    'ear_toplanan',
    'ear_deployment',
    'ear_web',
    'ear_web_durum',
    'ear_web_okuyan',
    'ear_web_sonuc',
    'ear_web_stdout'
  ]) {
    kullanilan.delete(ic);
  }
  const belgesiz = [...kullanilan].filter((v) => !belgeli.has(v));
  assert.deepEqual(belgesiz, [], `baslikta belgelenmemis girdi: ${belgesiz.join(', ')}`);
  const kullanilmayan = [...belgeli].filter((v) => v !== 'requester' && !kullanilan.has(v));
  assert.deepEqual(kullanilmayan, [], `belgelenip kullanilmayan: ${kullanilmayan.join(', ')}`);
});

test('EP2 hedefte tek raw: dzdo + was, kesin timeout, no_log, heredoc acik metin (base64 yok)', () => {
  assert.ok(!/b64|base64/i.test(KOD), 'playbook base64 ile kod calistirmamali');
  assert.match(KOD, /ansible\.builtin\.raw: \|\n/);
  assert.match(
    KOD,
    /"\$P" -B - <<'EAR_TARA_SON'\n/,
    'heredoc sinirlayicisi TIRNAKLI olmali (kabuk genisletmesi yok)'
  );
  assert.match(
    KOD,
    /\{\{ lookup\('ansible\.builtin\.file', 'files\/ear_tara\.py'\) \}\}\n\s*EAR_TARA_SON\n/
  );
  assert.match(KOD, /for c in python3 \/usr\/libexec\/platform-python;/);
  assert.match(KOD, /PYTHONIOENCODING=utf-8:surrogateescape/);
  assert.match(KOD, /become_method: dzdo/);
  assert.match(KOD, /ear_okuma_kullanicisi \| default\('was'\)/);
  // Kesin sinir yumusak butceden (ear_sure) genis: kullanim olcumu (60 sn) + pay ve baglanti ornekleri butcenin
  // DISINDA kosar; ear_sure 420 ustune cekilince gorev zaman asimina dusuyordu (PR-R, 2026-11-23). Davranis: EP12.
  const zaman =
    /timeout: >-\n\s+\{\{ \[ear_zaman_asimi \| default\(600\) \| int,\n([\s\S]*?)\] \| max \}\}/.exec(
      KOD
    );
  assert.ok(zaman, 'kesin timeout ifadesi bulunamadi');
  assert.match(zaman[1], /\(ear_sure \| default\(300\) \| int\) \+ 180/);
  assert.match(
    zaman[1],
    /\(\(ear_baglanti_ornek \| default\(3\) \| int\) - 1\) \* \(ear_baglanti_ara \| default\(10\) \| int\)/
  );
  assert.ok(
    !/\bnamespace\b/.test(KOD),
    "Jinja'nin kendi adi `namespace` degisken olarak kullanilmaz"
  );
});

test(
  "EP3 yapisal: tarama play'i yalniz raw + set_fact + yazici sunucuya copy; girdi dogrulama, add_host, set_stats",
  { skip: !PYY && 'PyYAML bulunamadi' },
  () => {
    const plays = yamlOku();
    assert.equal(plays.length, 4);
    const [hazirlik, limitHazirlik, tarama, toplayici] = plays;
    assert.equal(hazirlik.hosts, 'localhost');
    // Limit dolu iken localhost play'i atlanir; hedefler'siz buraya gelmek Limit'in bos oldugu demek.
    const secim = hazirlik.tasks[0];
    assert.ok(secim['ansible.builtin.fail'], 'ilk gorev sunucu secimi (Limit bos) olmali');
    assert.equal(secim.when, 'hedefler is not defined');
    assert.equal(limitHazirlik.hosts, "{{ 'localhost' if hedefler is defined else 'all' }}");
    for (const g of limitHazirlik.tasks) {
      assert.equal(g.run_once, true, `${g.name}: Limit kipinde tek kez`);
      assert.equal(g.when, 'hedefler is not defined', `${g.name}: Portal kipinde atlanmali`);
    }
    const assertGorev = hazirlik.tasks.find((t) => t['ansible.builtin.assert']);
    assert.ok(assertGorev, 'girdi dogrulamasi yok');
    assert.ok(
      assertGorev['ansible.builtin.assert'].that.some((k) =>
        k.includes("select('match', '^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$')")
      ),
      'host adi dogrulanmiyor'
    );
    assert.ok(
      hazirlik.tasks.some((t) => t['ansible.builtin.add_host']),
      "add_host yok (AWX limit'e guvenilmez)"
    );

    assert.equal(tarama.hosts, "{{ 'ear_hedefler' if hedefler is defined else 'all' }}");
    assert.equal(tarama.ignore_unreachable, true);
    const modul = (t) => Object.keys(t).find((k) => k.startsWith('ansible.builtin.'));
    // TUZAK 3: tek block + rescue; tum hostlar dusse de toplayici play'e ulasilir.
    assert.equal(tarama.tasks.length, 1, "tarama play'i tek block olmali");
    const blok = tarama.tasks[0];
    assert.deepEqual(blok.block.map(modul), [
      'ansible.builtin.raw',
      'ansible.builtin.set_fact',
      'ansible.builtin.raw',
      undefined,
      'ansible.builtin.copy'
    ]);
    assert.deepEqual(
      blok.rescue.map(modul),
      ['ansible.builtin.set_fact'],
      'rescue yalniz durum yazar'
    );
    assert.match(blok.rescue[0]['ansible.builtin.set_fact'].ear_ozet.durum, /YAZILAMADI/);
    const [raw, , dep, webBlok, copy] = blok.block;
    const [web] = webBlok.block;
    for (const g of [raw, dep, web]) {
      assert.equal(g.no_log, true, `${g.name}: no_log`);
      assert.equal(g.failed_when, false, `${g.name}: failed_when`);
      assert.equal(g.changed_when, false, `${g.name}: changed_when`);
      assert.ok(g.timeout, `${g.name}: kesin zaman asimi yok`);
      assert.equal(g.become_method, 'dzdo', `${g.name}: dzdo`);
    }
    // FAZ 2 varsayilan KAPALI ve yalniz paket alindiysa; cikti ayni dosyaya tarama paketinden SONRA.
    assert.deepEqual(dep.when, [
      'ear_deployment_kontrol | default(false) | bool',
      'ear_ozet.paket | bool'
    ]);
    assert.match(
      dep['ansible.builtin.raw'],
      /bash -s <<'EAR_DEPLOYMENT_SON'\n/,
      'heredoc tirnakli olmali'
    );
    assert.match(
      dep['ansible.builtin.raw'],
      /\{\{ lookup\('ansible\.builtin\.file', 'files\/deployment_oku\.sh'\) \}\}\nEAR_DEPLOYMENT_SON/
    );
    // FAZ W varsayilan KAPALI ve yalniz paket alindiysa; httpd calistirilmaz, yalniz web_tara.py (salt okunur).
    assert.deepEqual(webBlok.when, [
      'ear_web_kontrol | default(false) | bool',
      'ear_ozet.paket | bool'
    ]);
    assert.match(
      web['ansible.builtin.raw'],
      /"\$P" -B - <<'EAR_WEB_SON'\n/,
      'heredoc tirnakli olmali'
    );
    assert.match(
      web['ansible.builtin.raw'],
      /\{\{ lookup\('ansible\.builtin\.file', 'files\/web_tara\.py'\) \}\}\nEAR_WEB_SON/
    );
    // Aday kok listesi ('/etc/httpd' gibi yollar) disinda komut metninde web ikilisi / istek araci yok.
    const komut = web['ansible.builtin.raw'].replace(/EAR_WEB_KOKLER=\{\{[^}]*\}\}/, '');
    assert.ok(
      /EAR_WEB_KOKLER=/.test(web['ansible.builtin.raw']),
      'Faz W web sunucusu ikilisi / istek calistirmaz'
    );
    assert.ok(
      !/httpd|apachectl|curl|wget/.test(komut),
      'Faz W web sunucusu ikilisi / istek calistirmaz'
    );
    assert.equal(
      web.become_user,
      '{{ ear_web_okuyan if (ear_web_okuyan | length) > 0 else omit }}'
    );
    assert.equal(
      tarama.vars.ear_web_okuyan,
      "{{ ear_web_okuma_kullanicisi | default('', true) or ear_okuyan }}"
    );
    assert.equal(
      copy['ansible.builtin.copy'].content,
      "{{ ear_tarama.stdout }}{{ ear_deployment.stdout | default('') }}{{ ear_web.stdout | default('') }}"
    );
    assert.equal(
      String(copy.delegate_to),
      "{{ (ear_yazici_host | default('', true)) or (portal_yazici_host | default('', true)) or 'yazici-sunucu-tanimsiz' }}",
      "/sw'ye yazma hedefte degil yazici sunucuda (AWX portal_yazici_host; sabit ad yok) olmali"
    );
    assert.equal(copy.throttle, 6, 'sshd MaxSessions: en cok 6 eszamanli');
    assert.equal(copy.no_log, true);

    assert.equal(toplayici.hosts, "{{ 'localhost' if hedefler is defined else 'all' }}");
    for (const g of toplayici.tasks) {
      assert.equal(g.run_once, true, `${g.name}: run_once yok`);
    }
    const stats = toplayici.tasks.find((t) => t['ansible.builtin.set_stats'])[
      'ansible.builtin.set_stats'
    ].data.ear_envanter_result;
    for (const k of [
      'kosu_no',
      'parti_no',
      'kip',
      'playbook_surum',
      'kaynak',
      'awx_job_id',
      'limit',
      'beklenen',
      'sonuc_alinan',
      'hostlar'
    ]) {
      assert.ok(k in stats, `set_stats alani yok: ${k}`);
    }
    assert.ok(
      toplayici.tasks.some((t) => t['ansible.builtin.fail'] && /length\) == 0/.test(t.when)),
      'hic sonuc yoksa is basarisiz olmali'
    );
  }
);

/** raw komutunu Jinja'siz kabuk metnine cevirir (Ansible'in uretecegi metin). */
function kabukKomutu(kokler) {
  // Girintiden bagimsiz: YAML literal blogu en kucuk ortak girinti kadar sola alinir (Ansible da boyle gorur).
  const satirlar = KOD.split('ansible.builtin.raw: |\n')[1].split('\n');
  const govde = satirlar.slice(
    0,
    satirlar.findIndex((s) => /^\s+register: ear_tarama/.test(s))
  );
  const girinti = Math.min(...govde.filter((s) => s.trim()).map((s) => s.match(/^ */)[0].length));
  return (
    govde
      .map((s) => s.slice(girinti))
      .join('\n')
      // Fonksiyonla degistir: betikteki `$'` gibi diziler String.replace desenidir.
      .replace("{{ lookup('ansible.builtin.file', 'files/ear_tara.py') }}", () =>
        fs.readFileSync(path.join(DIR, 'files', 'ear_tara.py'), 'utf8').replace(/\n$/, '')
      )
      .replace(/EAR_KOKLER=\{\{[^}]*\}\}/, `EAR_KOKLER='${kokler}'`)
      // Faz A: WAS kokleri test makinesinde yok; baglanti goruntusu varsayilan KAPALI (0).
      .replace(/EAR_WAS=\{\{[^}]*\}\}/, "EAR_WAS='/yok/was'")
      .replace(
        /EAR_BAGLANTI=\{\{ '1' if \(ear_baglanti_kontrol \| default\(false\) \| bool\) else '0' \}\}/,
        'EAR_BAGLANTI=0'
      )
      .replace(/\{\{ ear_kip[^}]*\}\}/, 'OZET')
      .replace(/\{\{ ([a-z_]+) \| default\((\d+)\) \| int \}\}/g, '$2')
  );
}

test('EP4 raw komutu kabukta: python yoksa PYTHON_YOK; varsa paket (heredoc saglam)', () => {
  const kok = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ear-ep4-')));
  fs.mkdirSync(path.join(kok, 'vhosting', 'A.ear', 'A.war', 'WEB-INF'), { recursive: true });
  const komut = kabukKomutu(path.join(kok, 'vhosting'));
  assert.ok(!komut.includes('{{'), 'cevrilmemis Jinja kaldi');
  assert.ok(!komut.includes('{%'), 'cevrilmemis Jinja kaldi');
  const var_ = spawnSync('/bin/sh', ['-c', komut], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH }
  });
  assert.equal(var_.status, 0, var_.stderr);
  assert.match(var_.stdout, /@@EAR_ENVANTER_BASLA@@[\s\S]+@@EAR_ENVANTER_BITTI@@/);
  if (!fs.existsSync('/usr/libexec/platform-python')) {
    const yok = spawnSync('/bin/sh', ['-c', komut], {
      encoding: 'utf8',
      env: { PATH: '/var/empty' }
    });
    assert.match(yok.stdout, /@@EAR_PYTHON_YOK@@/);
  }
});

function goruntu(kok) {
  const out = {};
  const gez = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const st = fs.lstatSync(p, { bigint: true });
      out[path.relative(kok, p)] = [
        st.mode,
        st.size,
        st.mtimeNs,
        st.ino,
        st.ctimeNs,
        e.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : ''
      ]
        .map(String)
        .join('|');
      if (e.isDirectory()) {
        gez(p);
      }
    }
  };
  gez(kok);
  return out;
}

test(
  'EP5 GERCEK ansible-playbook: dosyalar, set_stats ozeti, ULASILAMADI; hedef agaci degismez',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const kok = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ear-ep5-')));
    const a = path.join(kok, 'hostA', 'vhosting8', 'APP.ear', 'APP.war', 'WEB-INF');
    fs.mkdirSync(path.join(a, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(a, 'web.xml'), '<web-app/>');
    fs.writeFileSync(path.join(a, 'lib', 'spring-boot-4.0.8.jar'), 'x');
    fs.mkdirSync(path.join(kok, 'hostB'), { recursive: true });
    const once = goruntu(path.join(kok, 'hostA'));
    const py = ansiblePythonu() || 'python3';
    const inv = path.join(kok, 'envanter.ini');
    fs.writeFileSync(
      inv,
      [
        `localhost ansible_connection=local ansible_python_interpreter=${py}`,
        `ORLABT02 ansible_connection=local ansible_python_interpreter=${py}`,
        `HOSTA ansible_connection=local ear_kokler=${kok}/hostA/vhosting:${kok}/hostA/vhosting8`,
        `HOSTB ansible_connection=local ear_kokler=${kok}/hostB/vhosting:${kok}/hostB/vhosting8`,
        "HOSTX ansible_host=192.0.2.1 ansible_connection=ssh ansible_ssh_common_args='-o ConnectTimeout=2'",
        ''
      ].join('\n')
    );
    const cikti = path.join(kok, 'sw', 'ear_envanter');
    const ev = {
      hedefler: ['hosta', 'hostb', 'hostx'],
      ear_kip: 'TAM',
      ear_kosu_no: 5,
      ear_parti_no: 2,
      ear_okuma_kullanicisi: '',
      ear_dizin: cikti,
      portal_yazici_host: 'ORLABT02'
    };
    const r = spawnSync('ansible-playbook', ['-i', inv, PLAYBOOK, '-e', JSON.stringify(ev)], {
      encoding: 'utf8',
      env: {
        ...process.env,
        ANSIBLE_SHOW_CUSTOM_STATS: 'True',
        ANSIBLE_HOST_KEY_CHECKING: 'False',
        ANSIBLE_STDOUT_CALLBACK: 'default',
        ANSIBLE_NOCOLOR: '1'
      },
      timeout: 120000
    });
    assert.equal(
      r.status,
      0,
      `ansible-playbook kod ${r.status}\n${r.stdout.slice(-1500)}\n${r.stderr.slice(-800)}`
    );
    const run = r.stdout.split('\n').find((s) => s.includes('RUN: {'));
    assert.ok(run, 'CUSTOM STATS satiri yok');
    const ozet = JSON.parse(run.slice(run.indexOf('{'))).ear_envanter_result;
    assert.equal(Number(ozet.beklenen), 3);
    assert.equal(Number(ozet.sonuc_alinan), 2);
    assert.equal(Number(ozet.playbook_surum), 2);
    assert.equal(ozet.kaynak, 'PORTAL');
    const durum = Object.fromEntries(ozet.hostlar.map((h) => [h.host, h.durum]));
    assert.deepEqual(durum, { HOSTA: 'SONUC', HOSTB: 'SONUC', HOSTX: 'ULASILAMADI' });
    const ham = fs.readFileSync(path.join(cikti, 'kosu-5', 'raw', 'HOSTA.out'), 'utf8');
    const kod = ham
      .slice(ham.indexOf('@@EAR_ENVANTER_BASLA@@') + 22, ham.indexOf('@@EAR_ENVANTER_BITTI@@'))
      .replace(/\s+/g, '');
    const yuk = JSON.parse(zlib.inflateSync(Buffer.from(kod, 'base64')).toString('utf8'));
    assert.equal(yuk.kip, 'TAM');
    assert.equal(yuk.uygulamalar[0].ad, 'APP.ear');
    assert.ok(
      !fs.existsSync(path.join(cikti, 'kosu-5', 'raw', 'HOSTX.out')),
      'ulasilamayan host icin dosya yazilmamali'
    );
    const yukB = fs.readFileSync(path.join(cikti, 'kosu-5', 'raw', 'HOSTB.out'), 'utf8');
    assert.match(
      yukB,
      /@@EAR_ENVANTER_BITTI@@/,
      'kok yok sonucu da paket olarak gelmeli (KOK_YOK)'
    );
    const sonra = goruntu(path.join(kok, 'hostA'));
    assert.deepEqual(sonra, once, 'ansible kosusu hedef agacta bir sey degistirdi');
    assert.ok(
      !r.stdout.includes('spring-boot-4.0.8'),
      'tarama ciktisi AWX olay akisina sizdi (no_log)'
    );
  }
);

/**
 * EP6-EP8 icin: yerel envanter (HOSTA dolu, HOSTB kok yok, hostc FQDN, HOSTX ulasilamaz).
 * `localhostYok`: AWX envanteri gibi localhost satiri YOK (Ansible ortuk localhost kullanir).
 */
function limitOrtami(onEk, { localhostYok = false } = {}) {
  const kok = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), onEk)));
  const a = path.join(kok, 'hostA', 'vhosting8', 'APP.ear', 'APP.war', 'WEB-INF');
  fs.mkdirSync(path.join(a, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(a, 'web.xml'), '<web-app/>');
  fs.mkdirSync(path.join(kok, 'hostB'), { recursive: true });
  const py = ansiblePythonu() || 'python3';
  const inv = path.join(kok, 'envanter.ini');
  const kokler = (h) => `ear_kokler=${kok}/${h}/vhosting:${kok}/${h}/vhosting8`;
  fs.writeFileSync(
    inv,
    [
      localhostYok ? '' : `localhost ansible_connection=local ansible_python_interpreter=${py}`,
      `ORLABT02 ansible_connection=local ansible_python_interpreter=${py}`,
      `HOSTA ansible_connection=local ${kokler('hostA')}`,
      `HOSTB ansible_connection=local ${kokler('hostB')}`,
      `hostc.ornek.local ansible_connection=local ${kokler('hostA')}`,
      `HOSTD ansible_connection=local ${kokler('hostA')}`,
      "HOSTX ansible_host=192.0.2.1 ansible_connection=ssh ansible_ssh_common_args='-o ConnectTimeout=2'",
      ''
    ].join('\n')
  );
  return { kok, inv, cikti: path.join(kok, 'sw', 'ear_envanter') };
}

// AWX template Variables'taki yazici sunucu (portal_yazici_host) varsayilan olarak verilir; ev ile ezilir
// (undefined -> JSON'da yok -> tanimsiz).
function oynat(inv, ek, ev, playbook = PLAYBOOK) {
  const tum = JSON.stringify({ portal_yazici_host: 'ORLABT02', ...ev });
  return spawnSync('ansible-playbook', ['-i', inv, playbook, ...ek, '-e', tum], {
    encoding: 'utf8',
    env: {
      ...process.env,
      ANSIBLE_SHOW_CUSTOM_STATS: 'True',
      ANSIBLE_HOST_KEY_CHECKING: 'False',
      ANSIBLE_STDOUT_CALLBACK: 'default',
      ANSIBLE_NOCOLOR: '1'
    },
    timeout: 120000
  });
}

function ozetOku(r) {
  const run = r.stdout.split('\n').find((s) => s.includes('RUN: {'));
  return run ? JSON.parse(run.slice(run.indexOf('{'))).ear_envanter_result : null;
}

test(
  'EP6 Limit kipi: sunucular Limit alanindan, cikti awx-<is>, FQDN kisa ad, kaynak AWX',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const { inv, cikti } = limitOrtami('ear-ep6-', { localhostYok: true });
    const r = oynat(inv, ['-l', 'HOSTA,HOSTB,hostc.ornek.local,HOSTX'], {
      awx_job_id: 777,
      ear_kip: 'OZET',
      ear_okuma_kullanicisi: '',
      ear_dizin: cikti
    });
    assert.equal(r.status, 0, `kod ${r.status}\n${r.stdout.slice(-1500)}\n${r.stderr.slice(-800)}`);
    const ozet = ozetOku(r);
    assert.ok(ozet, 'CUSTOM STATS satiri yok');
    assert.equal(ozet.kaynak, 'AWX');
    assert.equal(Number(ozet.awx_job_id), 777);
    assert.equal(Number(ozet.kosu_no), 0);
    assert.equal(Number(ozet.playbook_surum), 2);
    assert.equal(ozet.limit, 'HOSTA,HOSTB,hostc.ornek.local,HOSTX');
    assert.equal(Number(ozet.beklenen), 4, "beklenen = Limit'teki host sayisi");
    assert.equal(Number(ozet.sonuc_alinan), 3);
    const durum = Object.fromEntries(ozet.hostlar.map((h) => [h.host, h.durum]));
    assert.deepEqual(durum, {
      HOSTA: 'SONUC',
      HOSTB: 'SONUC',
      HOSTC: 'SONUC',
      HOSTX: 'ULASILAMADI'
    });
    const raw = path.join(cikti, 'awx-777', 'raw');
    assert.deepEqual(fs.readdirSync(raw).sort(), ['HOSTA.out', 'HOSTB.out', 'HOSTC.out']);
    assert.ok(!fs.existsSync(path.join(raw, 'HOSTD.out')), 'Limit disindaki host taranmamali');
    assert.ok(!fs.existsSync(path.join(cikti, 'kosu-0')), 'Limit kipinde kosu-<n> dizini acilmaz');
  }
);

test(
  "EP7 Limit bos ve hedefler yok: is ilk play'de durur, hicbir sey taranmaz",
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const { inv, cikti } = limitOrtami('ear-ep7-');
    const r = oynat(inv, [], { awx_job_id: 778, ear_okuma_kullanicisi: '', ear_dizin: cikti });
    assert.notEqual(r.status, 0, 'Limit bosken is basarili bitmemeli');
    assert.match(r.stdout, /Sunucu secilmedi: AWX'te Limit alanina/);
    assert.equal(ozetOku(r), null, 'set_stats yayinlanmamali');
    assert.ok(!fs.existsSync(cikti), "hicbir sey /sw'ye yazilmamali");
    assert.ok(!/TASK \[--- \[Task\] Tara/.test(r.stdout), 'tarama gorevi calismamali');

    // AWX disinda Limit ile kosulup is numarasi verilmezse: acik mesajla durur, dizin acilmaz.
    const r2 = oynat(inv, ['-l', 'HOSTA'], { ear_okuma_kullanicisi: '', ear_dizin: cikti });
    assert.notEqual(r2.status, 0, 'awx_job_id yokken is basarili bitmemeli');
    assert.match(r2.stdout, /Gecersiz girdi \(Limit kipi\): awx_job_id/);
    assert.ok(!fs.existsSync(cikti), "awx_job_id yokken /sw'de dizin acilmamali");
  }
);

test(
  "EP8 TUZAK: Portal kipi + dolu Limit -> localhost play'leri atlanir, is hicbir sey yapmadan biter",
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    // AWX envanterinde localhost satiri yoktur: ortuk localhost `all` ile de eslesmez.
    const { inv, cikti } = limitOrtami('ear-ep8-', { localhostYok: true });
    for (const limit of ['all', 'HOSTA']) {
      const r = oynat(inv, ['-l', limit], {
        hedefler: ['HOSTA'],
        ear_kosu_no: 9,
        ear_parti_no: 1,
        ear_okuma_kullanicisi: '',
        ear_dizin: cikti
      });
      // Bu davranis Portal'in Limit dolu sablonu reddetmesinin SEBEBI: is "basarili" ama bos.
      assert.equal(r.status, 0, `${limit}: ${r.stdout.slice(-800)}`);
      assert.equal(ozetOku(r), null, `${limit}: set_stats yayinlandi`);
      assert.ok(!fs.existsSync(cikti), `${limit}: /sw'ye yazildi`);
    }
  }
);

test(
  'EP9 Faz 2: ear_deployment_kontrol=true -> deployment blogu ayni dosyada, paketten sonra; alim okur',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const alim = require('../../server-hub/ear-envanter-alim.cjs');
    const { inv, cikti } = limitOrtami('ear-ep9-');
    const ev = {
      hedefler: ['hosta', 'hostb'],
      ear_kip: 'OZET',
      ear_kosu_no: 9,
      ear_parti_no: 1,
      ear_okuma_kullanicisi: '',
      ear_dizin: cikti,
      ear_deployment_kontrol: true,
      ear_dep_sure: 30
    };
    const r = oynat(inv, [], ev);
    assert.equal(
      r.status,
      0,
      `ansible-playbook kod ${r.status}\n${r.stdout.slice(-1500)}\n${r.stderr.slice(-800)}`
    );
    const ozet = ozetOku(r);
    assert.equal(Number(ozet.sonuc_alinan), 2);
    const buf = fs.readFileSync(path.join(cikti, 'kosu-9', 'raw', 'HOSTA.out'));
    const p = buf.indexOf('@@EAR_ENVANTER_BITTI@@');
    const d = buf.indexOf('@@EAR_DEPLOYMENT_BASLA@@');
    assert.ok(p > 0, 'deployment blogu tarama paketinden SONRA olmali');
    assert.ok(d > p, 'deployment blogu tarama paketinden SONRA olmali');
    assert.deepEqual(
      alim.paketCoz(buf).uygulamalar.map((u) => u.ad),
      ['APP.ear'],
      'tarama paketi deployment blogundan etkilenmeden okunmali'
    );
    const dep = alim.deploymentCoz(buf);
    assert.equal(dep.surum, 1);
    assert.equal(dep.kesik, false, 'blok BITTI ile kapanmali');
    // Kapali (varsayilan): blok yok.
    const r2 = oynat(inv, [], { ...ev, ear_kosu_no: 10, ear_deployment_kontrol: false });
    assert.equal(r2.status, 0);
    const buf2 = fs.readFileSync(path.join(cikti, 'kosu-10', 'raw', 'HOSTA.out'));
    assert.equal(alim.deploymentCoz(buf2), null, 'kapaliyken deployment blogu yazildi');
  }
);

test(
  'EP10 Faz W: ear_web_kontrol=true -> web blogu ayni dosyada, onceki bloklardan sonra; alim okur',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const alim = require('../../server-hub/ear-envanter-alim.cjs');
    const { inv, cikti } = limitOrtami('ear-ep10-');
    const ev = {
      hedefler: ['hosta'],
      ear_kip: 'OZET',
      ear_kosu_no: 11,
      ear_parti_no: 1,
      ear_okuma_kullanicisi: '',
      ear_dizin: cikti,
      ear_deployment_kontrol: true,
      ear_dep_sure: 30,
      ear_web_kontrol: true,
      ear_web_sure: 30,
      ear_web_kokler: '/yok/ihs'
    };
    const r = oynat(inv, [], ev);
    assert.equal(
      r.status,
      0,
      `ansible-playbook kod ${r.status}\n${r.stdout.slice(-1500)}\n${r.stderr.slice(-800)}`
    );
    const buf = fs.readFileSync(path.join(cikti, 'kosu-11', 'raw', 'HOSTA.out'));
    const p = buf.indexOf('@@EAR_ENVANTER_BITTI@@');
    const d = buf.indexOf('@@EAR_DEPLOYMENT_BITTI@@');
    const w = buf.indexOf('@@EAR_WEB_BASLA@@');
    assert.ok(p > 0, 'web blogu tarama paketi ve deployment blogundan SONRA olmali');
    assert.ok(d > p, 'web blogu tarama paketi ve deployment blogundan SONRA olmali');
    assert.ok(w > d, 'web blogu tarama paketi ve deployment blogundan SONRA olmali');
    assert.deepEqual(
      alim.paketCoz(buf).uygulamalar.map((u) => u.ad),
      ['APP.ear'],
      'tarama paketi etkilenmez'
    );
    const web = alim.webCoz(buf);
    assert.ok(['WEB_YOK', 'OLCULEMEDI'].includes(web.durum), `web durumu: ${web.durum}`);
    assert.equal(web.surum, 1);
    const olumlu = ozetOku(r).hostlar[0];
    assert.equal(olumlu.web_istendi, true);
    assert.equal(olumlu.web_tamamlandi, true);
    assert.equal(olumlu.web_durum, 'PAKET_ALINDI');
    // Kapali (varsayilan): blok yok.
    const r2 = oynat(inv, [], { ...ev, ear_kosu_no: 12, ear_web_kontrol: false });
    assert.equal(r2.status, 0);
    assert.equal(ozetOku(r2).hostlar[0].web_durum, 'KAPALI');
    assert.equal(
      alim.webCoz(fs.readFileSync(path.join(cikti, 'kosu-12', 'raw', 'HOSTA.out'))),
      null,
      'kapaliyken web blogu yazildi'
    );
    // Gecersiz Faz W girdisi ilk play'de durur.
    const r3 = oynat(inv, [], { ...ev, ear_kosu_no: 13, ear_web_hc: 'hc.html;id' });
    assert.notEqual(r3.status, 0, 'gecersiz ear_web_hc kabul edildi');
  }
);

test(
  'EP10b Faz W executor hatalari set_stats sonrasi isi basarisiz yapar, EAR paketi korunur',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  (t) => {
    const { kok, inv, cikti } = limitOrtami('ear-ep10b-');
    t.after(() => fs.rmSync(kok, { recursive: true, force: true }));
    const beklenen = {
      WEBTIME: 'ZAMAN_ASIMI',
      WEBPY: 'PYTHON_YOK',
      WEBERR: 'HATA',
      WEBEMPTY: 'CIKTI_EKSIK',
      WEBMARK: 'CIKTI_EKSIK',
      WEBTASKTIME: 'ZAMAN_ASIMI'
    };
    const hedefler = Object.keys(beklenen);
    for (const ad of hedefler) {
      fs.appendFileSync(inv, `${ad} ansible_connection=local ear_kokler=${kok}/hostA/vhosting8\n`);
    }
    fs.cpSync(path.join(DIR, 'files'), path.join(kok, 'files'), { recursive: true });
    const playbook = path.join(kok, 'ear_envanter.yml');
    const raw = [
      'case "{{ inventory_hostname | upper }}" in',
      '  WEBTIME) exit 124 ;;',
      '  WEBPY) echo "@@EAR_WEB_PYTHON_YOK@@" ;;',
      '  WEBERR) exit 1 ;;',
      '  WEBMARK) printf "%s\\n" "@@EAR_WEB_BASLA@@" "@@EAR_WEB_BITTI@@" ;;',
      '  WEBTASKTIME) sleep 4 ;;',
      'esac'
    ]
      .map((line) => `                ${line}`)
      .join('\n');
    const fixture = METIN.replace(
      /(              ansible\.builtin\.raw: \|\n)(?: {16}[^\n]*\n)+(              register: ear_web\n)/,
      `$1${raw}\n$2`
    ).replace(
      'timeout: "{{ (ear_web_sure | default(240) | int) + 120 }}"',
      'timeout: "{{ 1 if (inventory_hostname | upper) == \'WEBTASKTIME\' else 120 }}"'
    );
    assert.notEqual(fixture, METIN);
    fs.writeFileSync(playbook, fixture);
    const r = oynat(
      inv,
      [],
      {
        hedefler,
        ear_kosu_no: 11,
        ear_parti_no: 1,
        ear_okuma_kullanicisi: '',
        ear_dizin: cikti,
        ear_web_kontrol: true
      },
      playbook
    );
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /Faz W web paketi eksik\./);
    const stats = ozetOku(r);
    assert.ok(stats, r.stdout.slice(-3500) + r.stderr.slice(-1000));
    assert.equal(stats.sonuc_alinan, hedefler.length);
    for (const host of stats.hostlar) {
      assert.equal(host.web_istendi, true);
      assert.equal(host.web_tamamlandi, false);
      assert.equal(host.web_durum, beklenen[host.host]);
      assert.ok(fs.existsSync(path.join(cikti, 'kosu-11', 'raw', `${host.host}.out`)));
    }
  }
);

test(
  'EP11 portal_yazici_host yoksa girdi dogrulamasi durur: hicbir sey taranmaz / yazilmaz',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const { inv, cikti } = limitOrtami('ear-ep11-');
    const ev = {
      hedefler: ['hosta'],
      ear_kosu_no: 11,
      ear_parti_no: 1,
      ear_okuma_kullanicisi: '',
      ear_dizin: cikti,
      portal_yazici_host: undefined
    };
    const r = oynat(inv, [], ev);
    assert.notEqual(r.status, 0, 'yazici sunucu yokken is basarili bitmemeli');
    assert.match(r.stdout, /yazici sunucu \(AWX template Variables: portal_yazici_host\)/);
    assert.equal(ozetOku(r), null, 'set_stats yayinlanmamali');
    assert.ok(!fs.existsSync(cikti), "hicbir sey /sw'ye yazilmamali");
    assert.ok(!/TASK \[--- \[Task\] Tara/.test(r.stdout), 'tarama gorevi calismamali');

    // Gecerli yazici sunucuyla ayni girdi gecer (kapi yalniz eksik degeri reddeder).
    const r2 = oynat(inv, [], { ...ev, portal_yazici_host: 'ORLABT02' });
    assert.equal(r2.status, 0, `ansible-playbook kod ${r2.status}\n${r2.stdout.slice(-1500)}`);
  }
);

test(
  'EP12 GERCEK ansible-playbook: tarama kesin zaman asimina duserse ZAMAN_ASIMI (HATA degil)',
  { skip: !HAS_ANSIBLE && 'ansible-playbook yok' },
  () => {
    const kok = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ear-ep12-')));
    // Takilan "python3": raw komutu PATH'ten bulur; Ansible kendi yorumlayicisini envanterden kullanir.
    const bin = path.join(kok, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'python3'), '#!/bin/sh\ncat >/dev/null\nexec sleep 60\n', {
      mode: 0o755
    });
    const py = ansiblePythonu() || 'python3';
    const inv = path.join(kok, 'envanter.ini');
    fs.writeFileSync(
      inv,
      [
        `localhost ansible_connection=local ansible_python_interpreter=${py}`,
        `ORLABT02 ansible_connection=local ansible_python_interpreter=${py}`,
        `HOSTA ansible_connection=local ear_kokler=${kok}/yok`,
        ''
      ].join('\n')
    );
    const ev = {
      hedefler: ['hosta'],
      ear_kip: 'OZET',
      ear_kosu_no: 6,
      ear_parti_no: 1,
      ear_okuma_kullanicisi: '',
      ear_dizin: path.join(kok, 'sw'),
      portal_yazici_host: 'ORLABT02',
      // Kesin sinir = max(ear_zaman_asimi, ear_sure + 180) = 4 sn (ear_sure betikte 10'a kirpilir; burada
      // yalniz Ansible sinirini kisaltir).
      ear_sure: -176,
      ear_zaman_asimi: 2
    };
    const r = spawnSync('ansible-playbook', ['-i', inv, PLAYBOOK, '-e', JSON.stringify(ev)], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        ANSIBLE_SHOW_CUSTOM_STATS: 'True',
        ANSIBLE_STDOUT_CALLBACK: 'default',
        ANSIBLE_NOCOLOR: '1'
      },
      timeout: 120000
    });
    try {
      const run = r.stdout.split('\n').find((s) => s.includes('RUN: {'));
      assert.ok(run, `CUSTOM STATS satiri yok\n${r.stdout.slice(-1500)}`);
      const ozet = JSON.parse(run.slice(run.indexOf('{'))).ear_envanter_result;
      const h = ozet.hostlar.find((x) => x.host === 'HOSTA');
      assert.equal(h.durum, 'ZAMAN_ASIMI', JSON.stringify(h));
    } finally {
      fs.rmSync(kok, { recursive: true, force: true });
    }
  }
);
