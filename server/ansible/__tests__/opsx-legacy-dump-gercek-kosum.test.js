// server/ansible/__tests__/opsx-legacy-dump-gercek-kosum.test.js — OpsX Legacy JVM kesfi ve dump playbook'lari GERCEK
// ansible-playbook ile. JDK, /proc ve yerel dump dizini gecici dizine cevrilir; kullanici degistirilmez.
//   GD1 kesif: bir sunucu yanit vermezse otekilerin JVM listesi yayinlanir, yanit vermeyenin adi yazilir
//   GD2 dump: otekilerin dosyasi yayinlanir; kopyalanamayan ve yarim kalan dump sebebiyle raporlanir
//   GD2b hepsi alindi ama bir sunucu yanit vermediyse genel durum "ok" degil
//   GD3 yerel dizinde dosya kalmaz (basarili, kopyalanamayan, yarim kalan)
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ATLA, HAS_ANSIBLE, duzenekKur } = require('./fixtures/ansible-kosum.cjs');
const { extractOpsxDumpResult, extractOpsxJvmResult } = require('../../opsx/index.cjs');

const DIZIN = path.join('bmw_portal', 'opsx_legacy_dump');
const jvm = (pid, jbossMajor) => ({ pid, jbossMajor });
const ortakDizin = (tur) => path.join(d.kok, `ortak-${tur}`);
let d;
let kosular;

before(async () => {
  if (!HAS_ANSIBLE) {
    return;
  }
  const java = (pid, yol) => `  ${pid} ${yol}/jdk/bin/java -Dad=ornek`;
  d = duzenekKur({
    betikler: {
      ps: `printf '%s\\n' '${java(111, '/usr/jboss')}' '${java(222, '/usr/jboss8')}' '  9 /opt/java ornek'`,
      cp: 'case "$1" in *_222_*) echo "disk dolu" >&2; exit 1 ;; esac\nexec /bin/cp "$@"'
    },
    yerel: ['ORAPPT01', 'ORAPPT02'],
    kapali: ['ORAPPT03'],
    hazirla(kok) {
      for (const ad of ['opsx_legacy_jvm_discover.yml', 'opsx_legacy_dump.yml']) {
        const yol = path.join(kok, 'agac', DIZIN, ad);
        const metin = fs
          .readFileSync(yol, 'utf8')
          // AWX'in Limit'i: envanterdeki localhost hedef degildir.
          .replace(/^ {2}hosts: all$/m, '  hosts: "all:!localhost"')
          .replace('/proc/$PID', `${kok}/proc/$PID`)
          .replaceAll(/\/vhosting(8?)\/dumpdir/g, `${kok}/yerel$1`)
          .replaceAll(/\/usr\/jboss(8?)\/jdk\/bin"/g, `${kok}/jdk$1"`);
        fs.writeFileSync(yol, metin);
      }
      for (const s of ['', '8']) {
        fs.mkdirSync(path.join(kok, `jdk${s}`));
        const arac = (ad, govde) =>
          fs.writeFileSync(path.join(kok, `jdk${s}`, ad), `#!/bin/bash\n${govde}\n`, {
            mode: 0o755
          });
        const yarim = '[ "$pid" != 333 ] || { echo "jvm gitti" >&2; exit 1; }';
        arac('jmap', `pid=$2\necho heap > "\${1#*file=}"\n${yarim}\necho "Dumping heap to dosya"`);
        arac('jstack', `pid=$1\necho thread\n${yarim}`);
      }
      for (const pid of ['111', '222', '333']) {
        fs.mkdirSync(path.join(kok, 'proc', pid), { recursive: true });
      }
    }
  });
  const dump = (ad, dump_type, pid_map) => ({
    playbook: `${DIZIN}/opsx_legacy_dump.yml`,
    ev: {
      ansible_become: false,
      // Dosya adi uygulama + sunucu + PID + saniyedir; ayni anda kosan denemeler ayri ad uretir.
      application: ad,
      dump_type,
      staging_dir: ortakDizin(ad),
      pid_map
    }
  });
  const karisik = {
    ORAPPT01: [jvm('111', '7'), jvm('333', '7'), jvm('444', '7')],
    ORAPPT02: [jvm('222', '8')],
    ORAPPT03: [jvm('111', '7')]
  };
  const iyi = Object.fromEntries(Object.keys(karisik).map((h) => [h, [jvm('111', '7')]]));
  kosular = await d.hepsiniOynat({
    kesif: {
      playbook: `${DIZIN}/opsx_legacy_jvm_discover.yml`,
      ev: { application: 'ornek' }
    },
    heapdump: dump('heapdump', 'heapdump', karisik),
    threaddump: dump('threaddump', 'threaddump', karisik),
    iyi: dump('iyi', 'threaddump', iyi)
  });
});
after(() => d?.kapat());

test('GD1 kesif: yanit vermeyen sunucu otekilerin listesini dusurmez', ATLA, () => {
  const { results, unreachable } = extractOpsxJvmResult(kosular.kesif.yayin);
  assert.deepEqual(
    results.map((r) => `${r.host} ${r.pid} ${r.jbossMajor}`),
    ['ORAPPT01 111 7', 'ORAPPT01 222 8', 'ORAPPT02 111 7', 'ORAPPT02 222 8'],
    kosular.kesif.cikti
  );
  assert.deepEqual(unreachable, ['ORAPPT03']);
});

for (const tur of ['heapdump', 'threaddump']) {
  test(`GD2 ${tur}: alinan dosya yayinlanir, otekiler sebebiyle`, ATLA, () => {
    const { overall_status, results, unreachable } = extractOpsxDumpResult(kosular[tur].yayin);
    const dosyalar = fs.readdirSync(ortakDizin(tur));
    assert.equal(dosyalar.length, 1, kosular[tur].cikti);
    const yol = path.join(ortakDizin(tur), dosyalar[0]);
    assert.deepEqual(results, [
      {
        host: 'ORAPPT01',
        pid: '111',
        ok: true,
        staged_path: yol,
        filename: dosyalar[0],
        size_bytes: fs.statSync(yol).size
      },
      { host: 'ORAPPT01', pid: '333', ok: false, error: 'jvm gitti' },
      { host: 'ORAPPT01', pid: '444', ok: false, error: 'Proses artık çalışmıyor: 444' },
      { host: 'ORAPPT02', pid: '222', ok: false, error: 'disk dolu' }
    ]);
    assert.deepEqual([overall_status, unreachable], ['partial', ['ORAPPT03']]);
  });
}

test('GD2b hepsi alindi, bir sunucu yanit vermedi: genel durum "partial"', ATLA, () => {
  const { overall_status, results, unreachable } = extractOpsxDumpResult(kosular.iyi.yayin);
  assert.deepEqual(
    results.map((r) => [r.host, r.ok]),
    [
      ['ORAPPT01', true],
      ['ORAPPT02', true]
    ],
    kosular.iyi.cikti
  );
  assert.deepEqual([overall_status, unreachable], ['partial', ['ORAPPT03']]);
});

test('GD3 yerel dizinde dosya kalmaz', ATLA, () => {
  for (const ad of ['yerel', 'yerel8']) {
    assert.deepEqual(fs.readdirSync(path.join(d.kok, ad)), [], ad);
  }
});
