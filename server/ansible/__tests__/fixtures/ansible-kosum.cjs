// server/ansible/__tests__/fixtures/ansible-kosum.cjs - playbook'lari GERCEK ansible-playbook ile kosturan duzenek.
//
// Playbook agaci gecici dizine kopyalanir, sahte komutlar PATH'in basina konur. Her gorev / dongu ogesi sonucu, AWX'in is
// olaylari gibi, bir geri cagirma eklentisiyle; sahte komutlarin aldigi argumanlar da tek tek toplanir.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { ansiblePythonu, pathteBul } = require('./python-bul.cjs');
const { LOCAL_PLAYBOOKS } = require('../../paths.cjs');

const ANSIBLE = pathteBul('ansible-playbook');
const HAS_ANSIBLE =
  !!ANSIBLE && spawnSync(ANSIBLE, ['--version'], { stdio: 'ignore' }).status === 0;
const ATLA = { skip: !HAS_ANSIBLE && 'ansible-playbook yok' };

const OLAY_EKLENTISI = `
import json, os
from ansible.plugins.callback import CallbackBase
DOCUMENTATION = '''
name: olay
type: notification
short_description: olay kaydi
description: her sonucu JSON satiri olarak yazar
'''
def yazar(tur):
    def yaz(self, r, *a, **k):
        gorev = getattr(r, '_task', None) or r.task
        sonuc = getattr(r, '_result', None) or getattr(r, 'result', {})
        with open(os.environ['OLAY_DOSYASI'], 'a', encoding='utf-8') as f:
            f.write(json.dumps({'tur': tur, 'gorev': gorev.get_name(), 'sonuc': sonuc}, default=str) + '\\n')
    return yaz
class CallbackModule(CallbackBase):
    CALLBACK_VERSION = 2.0
    CALLBACK_TYPE = 'notification'
    CALLBACK_NAME = 'olay'
    CALLBACK_NEEDS_ENABLED = True
    v2_runner_on_ok = yazar('runner_on_ok')
    v2_runner_on_failed = yazar('runner_on_failed')
    v2_runner_on_skipped = yazar('runner_on_skipped')
    v2_runner_on_unreachable = yazar('runner_on_unreachable')
    v2_runner_item_on_ok = yazar('runner_item_on_ok')
    v2_runner_item_on_failed = yazar('runner_item_on_failed')
    v2_runner_item_on_skipped = yazar('runner_item_on_skipped')
    v2_runner_retry = yazar('runner_retry')
    v2_runner_on_async_ok = yazar('runner_on_async_ok')
    v2_runner_on_async_failed = yazar('runner_on_async_failed')
`;

// Kayit: betik adi, KUBECONFIG, dizininin izni, argumanlar (alan ayraci 0x1f, kayit ayraci 0x1e).
const KAYDET = `izin=$(ls -ld "\${KUBECONFIG%/*}" 2>/dev/null | cut -c1-10)
{ printf '%s\\x1f' "\${0##*/}" "$KUBECONFIG" "$izin" "$@"; printf '\\x1e'; } >> "$ARGUMAN_GUNLUGU"`;

/** Bu surece ozgu is numarasi (AWX'in tower_job_id degeri). */
const isNo = (ad) => `is${process.pid}-${ad}`;

/**
 * @param {object} s
 * @param {Record<string, string>} s.betikler sahte komut adi -> bash govdesi
 * @param {string[]} s.yerel bu makinede kosan sunucu adlari
 * @param {string[]} [s.kapali] ulasilamayan sunucu adlari
 * @param {(kok: string) => void} [s.hazirla] kopya agac uzerinde son hazirlik
 */
function duzenekKur({ betikler, yerel, kapali = [], hazirla = () => {} }) {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'ansible-kosum-'));
  const ic = (...parca) => path.join(kok, ...parca);
  fs.cpSync(LOCAL_PLAYBOOKS, ic('agac'), { recursive: true });
  fs.mkdirSync(ic('eklenti'));
  fs.writeFileSync(ic('eklenti', 'olay.py'), OLAY_EKLENTISI);
  fs.mkdirSync(ic('bin'));
  for (const [ad, govde] of Object.entries(betikler)) {
    fs.writeFileSync(ic('bin', ad), `#!/bin/bash\n${KAYDET}\n${govde}\n`, { mode: 0o755 });
  }
  fs.writeFileSync(
    ic('envanter.ini'),
    [
      ...['localhost', ...yerel].map((ad) => `${ad} ansible_connection=local`),
      ...kapali.map((ad) => `${ad} ansible_connection=ssh ansible_host=127.0.0.1 ansible_port=1`),
      ''
    ].join('\n')
  );
  hazirla(kok);

  /** Tek kosu: cikis kodu, cikti, set_stats verisi, olaylar ve sahte komut cagrilari. */
  async function oynat(ad, { playbook, ev, ortam = {} }) {
    const dizin = ic(ad);
    fs.mkdirSync(dizin);
    const dosya = (x) => path.join(dizin, x);
    const oku = (x) => (fs.existsSync(dosya(x)) ? fs.readFileSync(dosya(x), 'utf8') : '');
    const degiskenler = {
      tower_job_id: isNo(ad),
      ansible_python_interpreter: ansiblePythonu() || 'python3',
      ...ev
    };
    const c = spawn(
      ANSIBLE,
      ['-i', ic('envanter.ini'), ic('agac', playbook), '-e', JSON.stringify(degiskenler)],
      {
        cwd: dizin,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          PATH: `${ic('bin')}${path.delimiter}${process.env.PATH}`,
          OLAY_DOSYASI: dosya('olaylar'),
          ARGUMAN_GUNLUGU: dosya('argumanlar'),
          ANSIBLE_CALLBACK_PLUGINS: ic('eklenti'),
          ANSIBLE_CALLBACKS_ENABLED: 'olay',
          ANSIBLE_SHOW_CUSTOM_STATS: 'True',
          ANSIBLE_STDOUT_CALLBACK: 'default',
          ANSIBLE_NOCOLOR: '1',
          ANSIBLE_LOCALHOST_WARNING: 'false',
          ANSIBLE_HOST_KEY_CHECKING: 'False',
          ANSIBLE_SHELL_ALLOW_WORLD_READABLE_TEMP: 'True',
          ANSIBLE_LOCAL_TEMP: dosya('yerel'),
          ANSIBLE_REMOTE_TEMP: dosya('uzak'),
          ...ortam
        }
      }
    );
    let cikti = '';
    c.stdout.on('data', (d) => (cikti += d));
    c.stderr.on('data', (d) => (cikti += d));
    const [kod] = await once(c, 'close');
    const satir = cikti.split('\n').find((s) => s.includes('RUN: {'));
    return {
      kod,
      cikti,
      yayin: satir ? JSON.parse(satir.slice(satir.indexOf('{'))) : {},
      olaylar: oku('olaylar')
        .split('\n')
        .filter(Boolean)
        .map((s) => JSON.parse(s)),
      cagrilar: oku('argumanlar')
        .split('\x1e')
        .filter(Boolean)
        .map((k) => k.split('\x1f').slice(0, -1))
        .map(([betik, oturum, izin, ...arg]) => ({ betik, oturum, izin, arg }))
    };
  }

  /** Senaryolari ayni anda en cok `kol` kosuyla oynatir. */
  async function hepsiniOynat(senaryolar, kol = 4) {
    const sonuc = {};
    const kuyruk = Object.entries(senaryolar);
    await Promise.all(
      Array.from({ length: kol }, async () => {
        for (let is = kuyruk.shift(); is; is = kuyruk.shift()) {
          sonuc[is[0]] = await oynat(...is);
        }
      })
    );
    return sonuc;
  }

  return {
    kok,
    oynat,
    hepsiniOynat,
    kapat: () => fs.rmSync(kok, { recursive: true, force: true })
  };
}

/** Kosuya ozel yol: is numarasindan tahmin edilmez, is bitince kalmaz. */
function ozelVeSilinmis(ad, yol) {
  assert.match(yol, /^\/tmp\/[\w.-]+$/);
  assert.ok(!yol.includes(isNo(ad)), `is numarasindan tahmin edilir: ${yol}`);
  assert.equal(fs.existsSync(yol), false, `silinmedi: ${yol}`);
}

/** Betigin aldigi argumanlar; `ilk` verilirse o sozcukle baslayan cagrilar. */
const argumanlar = (r, betik, ilk) =>
  r.cagrilar.filter((c) => c.betik === betik && (!ilk || c.arg[0] === ilk)).map((c) => c.arg);
/** Adinda `gorev` gecen gorevin olay sonuclari. */
const sonuclar = (r, gorev) => r.olaylar.filter((o) => o.gorev.includes(gorev)).map((o) => o.sonuc);
/** Adinda `gorev` gecen gorevin yazdigi ilk `msg` metni. */
const mesaj = (r, gorev) => [].concat(sonuclar(r, gorev).find((s) => s.msg).msg).join(' ');

module.exports = {
  HAS_ANSIBLE,
  ATLA,
  isNo,
  duzenekKur,
  ozelVeSilinmis,
  argumanlar,
  sonuclar,
  mesaj
};
