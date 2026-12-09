// server/ansible/__tests__/nginx-loadtest-ayna.test.js - Nginx Hub Yuk Testi playbook aynasi ve kaydi.
//
// NEDEN: server/ansible/playbooks/bmw_portal/nginx_loadtest/ AWX'in kosturdugu Ansible deposundaki
// bmw_portal/nginx_loadtest/ ile BAYT BAYT ayni olmali. nginx_console aynasi bir kez sessizce ayristi:
// Portal testleri AWX'in kosturmadigi bir dosyayi dogruluyordu. Ansible deposu CI'da yok, bu yuzden
// iki katman var:
//   NA1 aynadaki dosya kumesi ve her dosyanin sha256'si asagidaki SABIT listeyle ayni. Ayna bilerek
//       degistirildiyse liste de guncellenir VE ayni baytlar Ansible deposuna gider (zip ile).
//   NA2 NGINX_LOADTEST_ANSIBLE_DEPO=<Ansible deposu koku> verilirse iki kopya bayt bayt ayni
//       (opsx-was OW12 / logx X05 deseni); verilmezse ATLANIR (CI).
//   NA3 kayit: paths.cjs PLAYBOOKS.nginxLoadtest ve BEKLENEN_PLAYBOOK.nginx_loadtest_run; baska
//       playbook kosturan sablon 409 awx_template_playbook_mismatch ile reddedilir.
//   NA4 metin kurallari (Ansible deposundaki check_nginx_loadtest_job.py'nin CI'da kosabilen kismi):
//       LF, playbook'ta '#' satiri / ansible.builtin.script / strategy / poll: 0 yok, andigi her
//       files/<x> aynada var, set_stats nginx_loadtest_result son fail'den ONCE ve kosulsuz.
//   NA5 2026-10-27 inceleme kurallarinin CI'da kosabilen metin kismi (bekcinin L2/L5/L7'si): delegate_to
//       iceren play ignore_unreachable ve her delegate gorevinin HEMEN ardinda '<kayit> is unreachable'
//       fail'i (donguluyse ogeler de); localhost play'lerinde fail_msg DISINDA hicbir yerde (ifade, gorev adi,
//       msg, vars) ciplak yuk_islem / yuk_hedef_turu / yuk_motor yok; kaydedici KILL (-k) > Play 4 beklemesi
//       >= 290 sn; kaydedici hazir deseni (wait_for gibi cok satirli) /proc yarisi satirini hata saymaz;
//       senaryo yolunda ';' yasak; kaydedici yalniz kendi ADIM'inin satirini sayar; (7) Play 2 ve Play 3'un ilk
//       gorevi getent register edilir ve HEMEN ardindan '<kayit> is unreachable' fail'i 'erisilemedi (ssh): ...' der
//       (ignore_unreachable altinda erisilemeyen hostta getent yok sayilir; yoksa sonraki gorev tanimsiz getent_passwd
//       ile duser ve operator 'undefined variable' gorur; 2026-10-28).
//   NA7 Portal ile playbook'un ortak yuzeyi: dogrula.cjs EKSTRA_ANAHTARLAR (38; h2: yuk_protokol, sunucu ayari: yuk_srv_*) ve
//       araclar.cjs ARAC_EKSTRA_ANAHTARLAR (10) birlesimi = aynadaki README'nin '| `yuk_*` |' tablo satirlari (44 degisken;
//       bekcinin L3'u README = playbook kapisi der).
//   Tur 4: NA5 play sayisi 10; rescue'daki delegate temizlik gorevi ('failed_when: false', ardinda fail yok) istisna;
//       (7) Play 8 (derleme makinesi) de getent + erisilemezlik fail'i. Araclar metin kurallari NA8'de
//       (nginx-loadtest-arac.test.js).
// Davranis (girdi kapisi, sonuc derlemesi, betikler) Ansible deposundaki bekcide; k6 mantigi
// nginx-loadtest-k6.test.js'te; wrk / Lua / playbook metin kurallari (NA6) nginx-loadtest-wrk.test.js'te.
// NGINX_LOADTEST_AYNA: mutasyon kopyasi dizini (verilmezse depodaki ayna).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { BASH } = require('./fixtures/kabuk.cjs');
const path = require('node:path');
const Module = require('node:module');
const { PLAYBOOKS, abs } = require('../paths.cjs');

const AYNA = path.join(__dirname, '..', 'playbooks', 'bmw_portal', 'nginx_loadtest');
const DIR = process.env.NGINX_LOADTEST_AYNA || AYNA;

// Ayna degistiginde: dosyalari Ansible deposuyla ESLE, sonra bu listeyi guncelle (sha256sum).
const BEKLENEN = {
  'README.md': 'e8bb69bfc983c72ca5c27a04061bf0f59a3bd945b2d556ad723177f89c8aea5f',
  'files/arac_hazirla.sh': 'ef1a342b21bcad90fa0b858769ad41a9a1e788422ee39dac8b174205ea55772b',
  'files/cpu_kaydedici.sh': 'f3bb50a522c0dbf3037271cb255e3b26bf5a18a3a1dfd82695d86d32d13d9ac5',
  'files/durdur.sh': '087f8976083058175bceb4ee7a1fd9982d3072ca126f3ebd4bc96f0b627460cd',
  'files/hazirlik.sh': '0b6b7a607909db7d9ac1fd75e3b2494e56e6e03bd019d03306f7f891967843c7',
  'files/kos.sh': '8ae555b1141c8966bd02a2615b91ea89a92f07fe52a498edea39dfae9bb4a7e7',
  'files/on_kontrol.sh': '845c52ffa9450e400783fb4683ced4136455e868fa395158468848590a821fce',
  'files/wrk_kos.sh': '04aa87da9f790f4010abb7557a4ff8171b00b9dde3cc5fc8219f3cc387dd88d2',
  'files/yuk_cpu_kaydedici.sh': 'ff25b8cc93543b0b7c65d1ba3a674c637b515d1a54431e6a7c0fc9d3039acd0a',
  'files/yuk_k6.js': 'fcaf5d1c5c4dd05a84696304aef6d8259ce90b52bcea02f773ae44902b99756b',
  'files/yuk_wrk.lua': 'a8244133543984dcba697e821de88506098e2c88ceae5c4314faf65057b8c00a',
  'nginx_loadtest.yml': '99889907ec3d48cafae8b78ddc1e1c15c8777c333842f9313983bd8b603855bf'
};

function tumDosyalar(kok) {
  const out = [];
  const gez = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        gez(p);
      } else {
        out.push(p);
      }
    }
  };
  gez(kok);
  // Ayrac platformdan bagimsiz: anahtarlar her zaman '/' ile.
  return out.map((p) => path.relative(kok, p).split(path.sep).join('/')).sort();
}

const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const oku = (rel) => fs.readFileSync(path.join(DIR, ...rel.split('/')), 'utf8');

test('NA1 ayna dosya kumesi ve sha256 degerleri sabit listeyle ayni', () => {
  assert.deepEqual(tumDosyalar(DIR), Object.keys(BEKLENEN).sort(), 'aynada eksik/fazla dosya');
  const farkli = Object.entries(BEKLENEN)
    .filter(([rel, h]) => sha256(path.join(DIR, ...rel.split('/'))) !== h)
    .map(([rel]) => rel);
  assert.deepEqual(
    farkli,
    [],
    'ayna degismis: once Ansible deposundaki bmw_portal/nginx_loadtest ile esleyin, sonra BEKLENEN listesini ' +
      'guncelleyin (AWX ayni baytlari kosturmali)'
  );
});

const ANSIBLE_DEPO = process.env.NGINX_LOADTEST_ANSIBLE_DEPO || '';
test(
  'NA2 Portal ve Ansible deposundaki nginx_loadtest/** BAYT BAYT ayni',
  {
    skip: ANSIBLE_DEPO
      ? false
      : 'NGINX_LOADTEST_ANSIBLE_DEPO tanimli degil - yayinda iki depo icin elle (README "Bekciler")'
  },
  () => {
    const karsi = path.join(ANSIBLE_DEPO, 'bmw_portal', 'nginx_loadtest');
    const a = tumDosyalar(DIR);
    assert.deepEqual(a, tumDosyalar(karsi), 'dosya kumeleri farkli');
    for (const rel of a) {
      const parca = rel.split('/');
      assert.ok(
        fs
          .readFileSync(path.join(DIR, ...parca))
          .equals(fs.readFileSync(path.join(karsi, ...parca))),
        `${rel} iki depoda farkli`
      );
    }
  }
);

function preflightYukle(sablonlar) {
  const runnerPath = require.resolve('../runner.cjs');
  const prePath = require.resolve('../template-preflight.cjs');
  const saved = require.cache[runnerPath];
  require.cache[runnerPath] = new Module(runnerPath, null);
  require.cache[runnerPath].exports = {
    getServers: () => [{ id: 1 }],
    listTemplatesForServer: async () => sablonlar
  };
  require.cache[runnerPath].loaded = true;
  delete require.cache[prePath];
  const m = require('../template-preflight.cjs');
  return {
    m,
    restore: () => {
      if (saved) {
        require.cache[runnerPath] = saved;
      } else {
        delete require.cache[runnerPath];
      }
      delete require.cache[prePath];
    }
  };
}

test('NA3 kayit: PLAYBOOKS.nginxLoadtest aynadaki playbook, BEKLENEN_PLAYBOOK yanlis sablonu reddeder', async () => {
  assert.equal(PLAYBOOKS.nginxLoadtest, 'nginx_loadtest/nginx_loadtest.yml');
  // Kayit depodaki aynayi gosterir (NGINX_LOADTEST_AYNA mutasyon kopyasi kaydi degistirmez).
  assert.equal(
    path.resolve(abs(PLAYBOOKS.nginxLoadtest)),
    path.resolve(path.join(AYNA, 'nginx_loadtest.yml'))
  );
  const T = (id, playbook) => ({ id, name: `tpl${id}`, playbook, ask_variables: true });
  let y = preflightYukle([T(7, 'bmw_portal/nginx_loadtest/nginx_loadtest.yml')]);
  try {
    assert.equal(y.m.BEKLENEN_PLAYBOOK.nginx_loadtest_run, 'nginx_loadtest.yml');
    await y.m.assertRegistryPlaybook(1, 7, 'nginx_loadtest_run');
  } finally {
    y.restore();
  }
  y = preflightYukle([T(8, 'bmw_portal/nginx_console/nginx_console_push.yml')]);
  try {
    await assert.rejects(
      () => y.m.assertRegistryPlaybook(1, 8, 'nginx_loadtest_run'),
      (e) =>
        e.status === 409 &&
        e.code === 'awx_template_playbook_mismatch' &&
        /nginx_loadtest\.yml/.test(e.message)
    );
  } finally {
    y.restore();
  }
});

test('NA4 metin kurallari: LF, yorum/script/strategy/poll 0 yok, betikler var, set_stats fail oncesi', () => {
  for (const rel of Object.keys(BEKLENEN)) {
    assert.ok(!oku(rel).includes('\r'), `${rel} CRLF iceriyor`);
  }
  const yml = oku('nginx_loadtest.yml');
  assert.deepEqual(
    yml.split('\n').filter((l) => /^\s*#/.test(l)),
    [],
    "playbook'ta '#' satiri (aciklama README'ye)"
  );
  assert.ok(
    !/ansible\.builtin\.script\b|^\s*script:/m.test(yml),
    'ansible.builtin.script yasak (kopya kapisi)'
  );
  assert.ok(!/^\s*strategy:/m.test(yml), 'strategy yok (linear)');
  assert.ok(!/^\s*poll:\s*0\s*$/m.test(yml), 'poll: 0 / async_status yok');
  assert.ok(!/async_status/.test(yml), 'poll: 0 / async_status yok');
  assert.ok(!/^\s*limit:/m.test(yml), 'limit / LIMIT_MUAF degeri yok');
  assert.ok(!/LIMIT_MUAF=/.test(yml), 'limit / LIMIT_MUAF degeri yok');
  assert.ok(!yml.includes('\\"'), '\\" yok (Ansible {{ }} icinde patlar)');
  const anilan = new Set([...yml.matchAll(/files\/([A-Za-z0-9_.]+)/g)].map((m) => m[1]));
  for (const ad of [
    'kos.sh',
    'yuk_k6.js',
    'cpu_kaydedici.sh',
    'on_kontrol.sh',
    'wrk_kos.sh',
    'yuk_wrk.lua',
    'arac_hazirla.sh'
  ]) {
    assert.ok(yml.includes(`'${ad}'`), `${ad} playbook'ta anilmiyor`);
    anilan.add(ad);
  }
  for (const ad of anilan) {
    assert.ok(BEKLENEN[`files/${ad}`], `playbook'un andigi files/${ad} aynada yok`);
  }
  const sonPlay = yml.slice(yml.lastIndexOf('\n- name:'));
  const ss = sonPlay.indexOf('ansible.builtin.set_stats:');
  const fail = sonPlay.lastIndexOf('ansible.builtin.fail:');
  assert.ok(ss > 0, "son play'de set_stats, fail'den ONCE olmali");
  assert.ok(fail > ss, "son play'de set_stats, fail'den ONCE olmali");
  assert.equal(
    (yml.match(/ansible\.builtin\.set_stats:/g) || []).length,
    1,
    'TEK set_stats yazari'
  );
  assert.match(
    sonPlay,
    /nginx_loadtest_result: "\{\{ yt_sonuc \}\}"\n\s+per_host: false\n\s+aggregate: false/
  );
  const ssGorev = sonPlay.slice(sonPlay.lastIndexOf('- name:', ss), fail);
  assert.ok(
    !/\n\s+when:/.test(ssGorev.slice(0, ssGorev.indexOf('Sonuc ozeti'))),
    'set_stats KOSULSUZ olmali'
  );
});

// Ayni girintideki bir sonraki '- name:' satirinin indeksi (yoksa satir sayisi).
function sonrakiGorev(satirlar, bas, girinti) {
  let i = bas;
  while (i < satirlar.length && satirlar[i].indexOf('- name: ') !== girinti) {
    i++;
  }
  return i;
}

test('NA5 S8: delegate/unreachable, korumali yuk_islem, kaydedici KILL/bekleme, hazir deseni, ";" yasagi, ADIM suzgeci, getent erisilemezlik', () => {
  const yml = oku('nginx_loadtest.yml');
  const playlar = yml.split(/\n(?=- name: )/).filter((p) => /^ {2}hosts: /m.test(p));
  assert.equal(playlar.length, 10, 'play sayisi (test yanlis yere bakiyor olmasin)');

  // (1) ORLABT02 erisilemezse localhost play'den DUSMEMELI ve kopya 'tamam' sayilmamali.
  const delegeli = playlar.filter((p) => /^\s+delegate_to: /m.test(p));
  assert.ok(delegeli.length >= 1, 'delegate_to iceren play yok (test yanlis yere bakiyor)');
  for (const p of delegeli) {
    assert.match(
      p,
      /^ {2}ignore_unreachable: true$/m,
      'delegate_to iceren play ignore_unreachable: true tasimali'
    );
    const satirlar = p.split('\n');
    satirlar.forEach((s, i) => {
      if (!/^\s+delegate_to: /.test(s)) {
        return;
      }
      let b = i;
      while (b > 0 && !/^\s*- name: /.test(satirlar[b])) {
        b--;
      }
      const girinti = satirlar[b].indexOf('- name: ');
      const e = sonrakiGorev(satirlar, i + 1, girinti);
      const gorev = satirlar.slice(b, e).join('\n');
      // Gorevin bulundugu liste (block / rescue / always): rescue'daki temizlik gorevi istisnadir ('failed_when: false',
      // ardinda fail / assert YOK): rescue'da fail localhost'u play'den dusurur ve sonuc play'i kosmaz (Play 9 yarim
      // dizin silmesi; erisilemezse dizin kalir, Portal satiri zaten FAILED).
      let u = b - 1;
      while (
        u > 0 &&
        !(
          /^\s*(block|rescue|always):$/.test(satirlar[u]) &&
          satirlar[u].search(/\S/) === girinti - 2
        )
      ) {
        u--;
      }
      if (/^\s*rescue:$/.test(satirlar[u])) {
        assert.match(
          gorev,
          /^\s+failed_when: false$/m,
          `rescue'daki delegate gorevi temizlik olmali (failed_when: false): ${satirlar[b].trim()}`
        );
        let r = e;
        while (
          r < satirlar.length &&
          !(satirlar[r].trim() !== '' && satirlar[r].search(/\S/) <= girinti - 2)
        ) {
          r++;
        }
        const rescueSonu = satirlar.slice(e, r).join('\n');
        assert.ok(
          !/ansible\.builtin\.(fail|assert):/.test(rescueSonu),
          `rescue'daki delegate gorevinden sonra fail/assert olmamali: ${satirlar[b].trim()}`
        );
        return;
      }
      const kayit = (gorev.match(/^\s+register: (\w+)$/m) || [])[1];
      assert.ok(kayit, `delegate gorevi register edilmeli: ${satirlar[b].trim()}`);
      const sonraki = satirlar.slice(e, sonrakiGorev(satirlar, e + 1, girinti)).join('\n');
      const kosul = (sonraki.match(/^\s+when: (.+)$/m) || [])[1] || '';
      assert.ok(
        /ansible\.builtin\.fail:/.test(sonraki),
        `delegate gorevinden (${kayit}) HEMEN sonra 'when: ${kayit} is unreachable' fail'i gelmeli: ${kosul}`
      );
      assert.ok(
        kosul.includes(`${kayit} is unreachable`),
        `delegate gorevinden (${kayit}) HEMEN sonra 'when: ${kayit} is unreachable' fail'i gelmeli: ${kosul}`
      );
      // Ansible dongu sonucuna ust duzey 'unreachable' yazmaz (yalniz ogelere): ogeler de denetlenmeli.
      if (/^\s+loop: /m.test(gorev)) {
        assert.ok(
          kosul.includes(`${kayit}.results`),
          `donguluyse ogeler de denetlenmeli: ${kosul}`
        );
        assert.ok(
          kosul.includes("selectattr('unreachable')"),
          `donguluyse ogeler de denetlenmeli: ${kosul}`
        );
      }
    });
  }

  // (2) extra_var'siz kosuda localhost play'leri patlamamali: islem / hedef turu / motor adi fail_msg DISINDA
  // hicbir yerde (Jinja, gorev adi, msg, vars) ciplak gecmez (fail_msg duz metindir; Portal'a giden ret metni).
  for (const p of playlar.filter((x) => /^ {2}hosts: localhost$/m.test(x))) {
    const metin = p
      .split('\n')
      .filter((s) => !/^\s+fail_msg: /.test(s))
      .join('\n');
    const ciplak = [
      ...metin.matchAll(/\b(yuk_islem|yuk_hedef_turu|yuk_motor)\b(?!\s*\|\s*default\()/g)
    ].map((m) => metin.slice(Math.max(0, m.index - 30), m.index + 30));
    assert.deepEqual(
      ciplak,
      [],
      `localhost play'inde korumasiz yuk_islem / yuk_hedef_turu / yuk_motor: ${p.split('\n')[0]}`
    );
  }

  // (3) kaydedici: TERM timeout'a gider; '-k K' bitir'i keser. Play 4 W sn bekler: W >= 290 ve K > W.
  const k = Number((yml.match(/setsid nohup timeout -k ([0-9]+) /) || [])[1]);
  const w = Number(
    (yml.match(
      /Kaydedici bitene dek beklenir[^\n]*\n\s+ansible\.builtin\.wait_for:\n(?:\s+\w+: [^\n]*\n)*?\s+timeout: ([0-9]+)\n/
    ) || [])[1]
  );
  assert.ok(
    w >= 290,
    `kaydedici: Play 4 bekleme ${w} sn (>= 290) ve Play 2 'timeout -k ${k}' (> bekleme) olmali`
  );
  assert.ok(
    k > w,
    `kaydedici: Play 4 bekleme ${w} sn (>= 290) ve Play 2 'timeout -k ${k}' (> bekleme) olmali`
  );

  // (4) hazir deseni: wait_for re.MULTILINE ile TUM dosyada ilk eslesmeyi alir (Python (?P<ad> -> JS (?<ad>).
  const desen = (yml.match(/^\s+search_regex: '([^']+)'$/m) || [])[1];
  assert.ok(desen, 'kaydedici bekleme deseni (search_regex) bulunamadi');
  const rx = new RegExp(desen.replace(/\(\?P</g, '(?<'), 'm');
  const grup = (s) => {
    const m = rx.exec(s);
    return m ? Object.keys(m.groups).filter((g) => m.groups[g] !== undefined) : null;
  };
  const BAS = '== cpu_kaydedici: adim=R17 host=orngxt33 master=100 worker=2 nproc=4 clk_tck=100\n';
  const YUKU =
    '>>> 14:00:00 bos ornek tamam: YUKU SIMDI BASLATIN (yuk makinesinde ./kos.sh R17 ...)\n';
  const YARIS =
    '/home/www/.portal_yuktesti/17/cpu_kaydedici.sh: line 48: /proc/123/cmdline: No such file or directory\n';
  assert.deepEqual(
    grup(BAS + YARIS + YUKU),
    ['hazir'],
    '/proc yarisi satiri (betik hata satiri degil) kaydediciyi bozmamali'
  );
  assert.deepEqual(
    grup(YARIS + BAS + YUKU),
    ['hazir'],
    '/proc yarisi YUKU oncesinde de hata sayilmamali'
  );
  assert.deepEqual(grup('HATA: nginx master bulunamadi\n'), ['hata']);
  assert.deepEqual(grup('/bin/sh: line 1: setsid: command not found\n'), ['hata']);
  assert.deepEqual(grup("nohup: failed to run command 'timeout': No such file or directory\n"), [
    'hata'
  ]);
  assert.equal(grup(BAS), null, 'YUKU ve hata yokken eslesme olmamali');

  // (5) senaryo yolunda ';' yasak (;jsessionid: oturum bilgisi senaryoya giremez).
  const kotu = (yml.match(/^\s+yt_re_kotu_yol: '([^']*)'$/m) || [])[1] || '';
  assert.ok(kotu.split('|').includes(';'), `yt_re_kotu_yol ';' alternatifini icermeli: ${kotu}`);

  // (6) kaydedici yalniz kendi ADIM'inin satirini sayar (baska kosunun yetim k6'si 'diger').
  const kayd = oku('files/cpu_kaydedici.sh');
  assert.match(kayd, /\| awk [^\n]*-v ADIM="\$ADIM" '/, "log_cikar awk'ina -v ADIM verilmeli");
  assert.ok(
    kayd.includes('index($0, " user-agent=" UA "/" ADIM "_")'),
    'iki test satiri esiginde de <UA_ONEK>/<ADIM>_ aranmali'
  );
  assert.ok(
    kayd.includes('index($0, "\\"" UA "/" ADIM "_")'),
    'iki test satiri esiginde de <UA_ONEK>/<ADIM>_ aranmali'
  );

  // (7) Play 2 (hedef) ve Play 3 (yuk makinesi): blogun ilk gorevi getent (become: false, register) ve HEMEN ardindan
  // 'when: <kayit> is unreachable' fail'i; ileti trim + yazdirilabilir ASCII (play vars '[^ -~]') + en cok 160 karakter.
  for (const [i, ad] of [
    [1, 'hedef'],
    [2, 'yuk makinesi'],
    [7, 'derleme makinesi']
  ]) {
    const p = playlar[i];
    const m =
      /\n {6}block:\n {8}- name: --- \[Task\] www ev dizini ---\n {10}become: false\n {10}ansible\.builtin\.getent:\n {12}database: passwd\n {12}key: www\n {10}register: (\w+)\n\n {8}- name: [^\n]+\n {10}ansible\.builtin\.fail:\n {12}msg: "([^\n]*)"\n {10}when: (\w+) is unreachable\n/.exec(
        p
      );
    assert.ok(
      m &&
        m[3] === m[1] &&
        m[2] ===
          `erisilemedi (ssh): {{ ${m[1]}.msg | default('baglanti hatasi') | string | trim | regex_replace(yt_re_ascii_disi, '?') | truncate(160, true, '...', 0) }}`,
      `${ad} play'i: ilk gorev getent register edilip HEMEN ardindan 'when: <kayit> is unreachable' fail'i ('erisilemedi (ssh): ...') gelmeli: ${m ? m[0] : 'yok'}`
    );
    assert.match(
      p,
      /^ {4}yt_re_ascii_disi: '\[\^ -~\]'$/m,
      `${ad} play vars: yt_re_ascii_disi '[^ -~]' (erisilemezlik iletisi yazdirilabilir ASCII)`
    );
  }
});

test('NA7 Portal EKSTRA_ANAHTARLAR + ARAC_EKSTRA_ANAHTARLAR = aynadaki README degisken tablosu (44 yuk_* satiri)', () => {
  // Ortak yuzey (sozlesme 3. bolum, tur 4 2.3 / 3.1): Portal'in gonderdigi anahtarlar (kosu kipleri 38 + araclar 10) ile
  // playbook'un kapisinin denetledigi anahtarlar. Ansible bekcisi (L3) README tablosunu playbook'a, bu test Portal'a
  // baglar; ikisi birlikte uc yuzu esitler.
  const tablo = new Set(
    [...oku('README.md').matchAll(/^\|\s*`(yuk_[a-z0-9_]+)`\s*\|/gm)].map((m) => m[1])
  );
  assert.equal(tablo.size, 44, `README degisken tablosu 44 satir olmali: ${[...tablo].join(',')}`);
  const { EKSTRA_ANAHTARLAR } = require('../../nginx-loadtest/dogrula.cjs');
  const { ARAC_EKSTRA_ANAHTARLAR } = require('../../nginx-loadtest/araclar.cjs');
  assert.equal(
    EKSTRA_ANAHTARLAR.length,
    38,
    'EKSTRA_ANAHTARLAR 38 anahtar (kosu kipleri; 34. yuk_protokol, 35-38 yuk_srv_*)'
  );
  assert.equal(EKSTRA_ANAHTARLAR[33], 'yuk_protokol', 'yuk_protokol 34. anahtar');
  assert.deepEqual(EKSTRA_ANAHTARLAR.slice(34), [
    'yuk_srv_ayar',
    'yuk_srv_seviye',
    'yuk_srv_static',
    'yuk_srv_dizin'
  ]);
  assert.equal(ARAC_EKSTRA_ANAHTARLAR.length, 10, 'ARAC_EKSTRA_ANAHTARLAR 10 anahtar (araclar)');
  assert.equal(
    new Set(EKSTRA_ANAHTARLAR).size,
    EKSTRA_ANAHTARLAR.length,
    'EKSTRA_ANAHTARLAR tekrar iceriyor'
  );
  assert.equal(
    new Set(ARAC_EKSTRA_ANAHTARLAR).size,
    ARAC_EKSTRA_ANAHTARLAR.length,
    'ARAC_EKSTRA_ANAHTARLAR tekrar iceriyor'
  );
  const portal = new Set([...EKSTRA_ANAHTARLAR, ...ARAC_EKSTRA_ANAHTARLAR]);
  assert.deepEqual(
    [...portal].sort(),
    [...tablo].sort(),
    'Portal EKSTRA_ANAHTARLAR README / playbook sozlesmesiyle ayni degil (eksik/fazla anahtar son kapida red ya da yok sayilir)'
  );
});

test('NA8b hazirlik rollback: mevcut gzip/brotli, yeni dosya ve yarim hata', (t) => {
  const gnuMv = spawnSync('mv', ['--version'], { encoding: 'utf8' });
  if (process.platform === 'win32' || !gnuMv.stdout?.includes('GNU coreutils')) {
    t.skip('GNU coreutils mv gerekli (Linux hedefi)');
    return;
  }
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'hz-assets-'));
  t.after(() => fs.rmSync(kok, { recursive: true, force: true }));
  const pref = path.join(kok, 'nginx');
  const uyg = path.join(kok, 'applications');
  const dizin = path.join(uyg, 'test-app');
  const ust = path.join(kok, '.portal_yuktesti');
  const yedek = path.join(ust, 'hazirlik');
  for (const d of [dizin, yedek, path.join(pref, 'conf'), path.join(pref, 'conf.d')]) {
    fs.mkdirSync(d, { recursive: true });
  }
  const konf = ['conf.d/default.conf', 'conf/gzip.conf', 'conf/brotli.conf'];
  const bayt = 'ayni konf';
  const sha = crypto.createHash('sha256').update(bayt).digest('hex');
  const meta = konf.map((ad, i) => {
    fs.writeFileSync(path.join(pref, ad), bayt);
    return `o${i + 1}\t${sha}\nu${i + 1}\t${sha}`;
  });
  const metaYaz = () => {
    fs.writeFileSync(path.join(yedek, 'meta'), `kosu\t7\ndizin\t${dizin}\n${meta.join('\n')}\n`);
    fs.writeFileSync(path.join(yedek, 'kanit'), '');
  };
  metaYaz();
  const gzip = path.join(dizin, 'a.js.gz');
  const brotli = path.join(dizin, 'a.js.br');
  const yeni = path.join(dizin, 'b.js.gz');
  fs.writeFileSync(path.join(dizin, 'a.js'), 'yeni kaynak a');
  fs.writeFileSync(path.join(dizin, 'b.js'), 'yeni kaynak b');
  fs.writeFileSync(gzip, Buffer.from([1, 2, 255]), { mode: 0o640 });
  fs.writeFileSync(brotli, Buffer.from([3, 4, 254]), { mode: 0o604 });
  const an = new Date('2025-01-01T00:00:00Z');
  fs.utimesSync(gzip, an, an);
  fs.utimesSync(brotli, an, an);
  const gor = (p) => {
    const { uid, gid, mode, mtimeMs } = fs.statSync(p);
    return [
      crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),
      mode,
      uid,
      gid,
      mtimeMs
    ];
  };
  const once = [gor(gzip), gor(brotli)];
  const kos = (kip, ek = {}) =>
    spawnSync(BASH, [path.join(DIR, 'files/hazirlik.sh'), kip], {
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        NGINX_PREFIX: pref,
        UYGULAMA_KOK: uyg,
        UST: ust,
        DIZIN: dizin,
        KOSU_ID: '7',
        PROTOKOL: 'h1',
        AE: 'gzip',
        SEVIYE: '3',
        STATIK: '1',
        SONUC: path.join(kok, 'sonuc'),
        ...ek
      }
    });
  const hazir = kos('dosyalar');
  assert.equal(hazir.status, 0, hazir.stdout + hazir.stderr);
  assert.equal(fs.existsSync(brotli), false);
  assert.ok(fs.existsSync(yeni));
  const geri = kos('geri_al');
  assert.equal(geri.status, 0, geri.stdout + geri.stderr);
  assert.deepEqual([gor(gzip), gor(brotli)], once);
  assert.equal(fs.existsSync(yeni), false);

  fs.mkdirSync(yedek);
  metaYaz();
  const bin = path.join(kok, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gzip'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  const yarim = kos('dosyalar', { PATH: `${bin}${path.delimiter}${process.env.PATH}` });
  assert.equal(yarim.status, 1, yarim.stdout + yarim.stderr);
  assert.match(yarim.stdout, /SONUC\tFAIL\tgzip basarisiz/);
  assert.equal(fs.existsSync(brotli), false);
  fs.symlinkSync(gzip, brotli);
  const engelli = kos('geri_al');
  assert.equal(engelli.status, 1, engelli.stdout + engelli.stderr);
  assert.match(engelli.stdout, /SONUC\tFAIL\tyan dosyalar geri alinamadi/);
  assert.ok(fs.lstatSync(brotli).isSymbolicLink());
  assert.ok(fs.existsSync(path.join(yedek, 'yan_dosyalar', 'a.js.br')));
  fs.unlinkSync(brotli);
  const yarimGeri = kos('geri_al');
  assert.equal(yarimGeri.status, 0, yarimGeri.stdout + yarimGeri.stderr);
  assert.deepEqual([gor(gzip), gor(brotli)], once);
});
