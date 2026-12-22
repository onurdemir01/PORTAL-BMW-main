// server/ansible/__tests__/nginx-hub-gercek-kosum.test.js - Nginx Hub dokum ve yayin playbook'lari GERCEK
// ansible-playbook ile (duzenek: fixtures/ansible-kosum.cjs). `/usr/nginx` ve `/var/tmp` yollari gecici dizine alinir;
// `dzdo` sahte betiktir ve komutu oldugu gibi kosar.
//   NK1 dokum: www ile kosan betigin adi her kosuda rastgele, is bitince silinir; dokum /sw'ye yazilir
//   NK2 degismeyen sunucuda dokum da betik kopyasi da yok; baskasinin yazdigi parmak izi sayilmaz
//   NK3 yayin: iki betik tek rastgele dizinde, is bitince silinir; dosya yazilir, dokum tazelenir
//   NK4 ulasilamayan sunucuda sebep sonuca yazilir, baglanti ikinci adimdan sonra yeniden denenmez
// Ansible yoksa gerekceli atlanir.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PLAYBOOKS } = require('../paths.cjs');
const {
  HAS_ANSIBLE,
  ATLA,
  duzenekKur,
  ozelVeSilinmis,
  argumanlar,
  sonuclar
} = require('./fixtures/ansible-kosum.cjs');

const BETIKLER = {
  dzdo: `
while :; do
  case "$1" in -u) shift 2 ;; -*) shift ;; *) break ;; esac
done
exec "$@"`,
  openssl: ':'
};
const NGINX = '#!/bin/bash\necho "nginx: the configuration file test is successful" >&2\n';
const ICERIK = 'server { server_name ornek.invalid; }\n';
const DOKUM = path.join('bmw_portal', PLAYBOOKS.nginxConsoleFetch);
const YAYIN = path.join('bmw_portal', PLAYBOOKS.nginxConsolePush);
// root her dosyanin sahibi sayilir: "baskasinin dosyasi" kurulamaz.
const ROOT = process.getuid() === 0;
const DOKUM_KOPYASI = 'Dokum betigini kopyala';

let duzenek;
const SONUC = {};
const ic = (...parca) => path.join(duzenek.kok, ...parca);

function nginxKur(kok) {
  const agac = path.join(kok, 'agac', 'bmw_portal', 'nginx_console');
  for (const ad of fs.readdirSync(agac, { recursive: true }).filter((x) => /\.(yml|sh)$/.test(x))) {
    const dosya = path.join(agac, ad);
    const metin = fs.readFileSync(dosya, 'utf8');
    fs.writeFileSync(
      dosya,
      metin
        .replaceAll('/usr/nginx', path.join(kok, 'nginx'))
        .replaceAll('/var/tmp/', `${path.join(kok, 'var')}/`)
    );
  }
  for (const d of ['nginx/conf.d', 'nginx/sbin', 'var']) {
    fs.mkdirSync(path.join(kok, d), { recursive: true });
  }
  fs.writeFileSync(path.join(kok, 'nginx', 'nginx.conf'), 'events {}\n');
  fs.writeFileSync(path.join(kok, 'nginx', 'sbin', 'nginx'), NGINX, { mode: 0o755 });
}

before(async () => {
  if (!HAS_ANSIBLE) {
    return;
  }
  duzenek = duzenekKur({
    betikler: BETIKLER,
    yerel: ['yazici', 'NGX1'],
    kapali: ['KAPALI'],
    hazirla: nginxKur
  });
  const oynat = async (ad, playbook, sunucu, ek = {}) => {
    const ev = { target_hosts: [sunucu], portal_yazici_host: 'yazici', console_dir: ic('sw') };
    SONUC[ad] = await duzenek.oynat(ad, { playbook, ev: { ...ev, ...ek } });
  };
  const yayin = {
    file_path: ic('nginx', 'conf.d', 'ornek.conf'),
    mode: 'create',
    content_b64: Buffer.from(ICERIK).toString('base64')
  };
  await Promise.all([
    oynat('dokumKapali', DOKUM, 'KAPALI'),
    oynat('yayinKapali', YAYIN, 'KAPALI', yayin),
    // Sirali: ikinci dokum ilkinin parmak izini okur, yayin agaci degistirir.
    (async () => {
      await oynat('dokum', DOKUM, 'NGX1');
      await oynat('dokumAyni', DOKUM, 'NGX1');
      fs.rmSync(ic('var', '.nginx_console_fp'));
      if (!ROOT) {
        fs.symlinkSync('/etc/hosts', ic('var', '.nginx_console_fp'));
      }
      await oynat('dokumYabanci', DOKUM, 'NGX1');
      await oynat('yayin', YAYIN, 'NGX1', yayin);
    })()
  ]);
});

after(() => duzenek?.kapat());

const dokumSonucu = (ad) => SONUC[ad].yayin.nginx_console_fetch_result;
/** Gorevin olay turleri (geri cagirma adi, `v2_` olmadan). */
const turler = (ad, gorev) =>
  SONUC[ad].olaylar.filter((o) => o.gorev.includes(gorev)).map((o) => o.tur);
/** www adina kosturulan betik (command modulunun `cmd` alani). */
const kosan = (ad, gorev) => sonuclar(SONUC[ad], gorev)[0].cmd;

test('NK1 dokum: betik adi rastgele, is bitince silinir, dokum /sw altinda', ATLA, () => {
  const r = SONUC.dokum;
  assert.equal(r.kod, 0, r.cikti.slice(-2000));
  assert.deepEqual(dokumSonucu('dokum').hosts, [
    { host: 'NGX1', ok: true, skipped: false, error: '' }
  ]);
  const [kabuk, betik] = kosan('dokum', 'Dokumu al');
  assert.equal(kabuk, '/bin/bash');
  assert.match(betik, /\/nginx_console_dump\.[^/]{6,}\.sh$/);
  ozelVeSilinmis('dokum', betik);
  assert.equal(sonuclar(r, DOKUM_KOPYASI)[0].mode, '0755');
  assert.ok(argumanlar(r, 'dzdo').some((a) => a.join(' ').includes('-u www')));
  assert.match(fs.readFileSync(ic('sw', 'raw', 'NGX1.txt'), 'utf8'), /^@@SPAPKG$/m);
});

test('NK2 parmak izi: ayniysa dokum atlanir, baskasinin dosyasi sayilmaz', ATLA, () => {
  assert.equal(SONUC.dokumAyni.kod, 0, SONUC.dokumAyni.cikti.slice(-2000));
  assert.equal(dokumSonucu('dokumAyni').hosts[0].skipped, true);
  for (const gorev of ['Kosuya ozel betik adi', DOKUM_KOPYASI, 'Betigi temizle']) {
    assert.deepEqual(turler('dokumAyni', gorev), ['runner_on_skipped'], gorev);
  }
  if (!ROOT) {
    assert.match(sonuclar(SONUC.dokumYabanci, 'Parmak izi')[0].stdout, /^FP\|[0-9a-f]{64}\|$/);
  }
  assert.equal(dokumSonucu('dokumYabanci').hosts[0].skipped, false);
});

test('NK3 yayin: betikler rastgele dizinde, is bitince silinir, dosya yazilir', ATLA, () => {
  const r = SONUC.yayin;
  assert.equal(r.kod, 0, r.cikti.slice(-2000));
  const [sonuc] = r.yayin.nginx_console_push_result.hosts;
  assert.deepEqual([sonuc.ok, sonuc.status], [true, 'ok']);
  assert.equal(fs.readFileSync(ic('nginx', 'conf.d', 'ornek.conf'), 'utf8'), ICERIK);
  const betikler = ['Degisikligi uygula', 'Dokumu yenile'].map((g) => kosan('yayin', g)[1]);
  const dizin = path.dirname(betikler[0]);
  assert.match(dizin, /\/nginx_console_push\.[^/]{6,}$/);
  ozelVeSilinmis('yayin', dizin);
  assert.deepEqual(
    betikler,
    ['push', 'dump'].map((x) => `${dizin}/nginx_console_${x}.sh`)
  );
  assert.equal(sonuclar(r, 'Dizini okunur yap')[0].mode, '0755');
  assert.match(fs.readFileSync(ic('sw', 'raw', 'NGX1.txt'), 'utf8'), /conf\.d\/ornek\.conf/);
});

test('NK4 ulasilamayan sunucu: sebep sonucta, en cok iki baglanti denemesi', ATLA, () => {
  const [dokum] = dokumSonucu('dokumKapali').hosts;
  assert.equal(dokum.ok, false);
  assert.match(dokum.error, /Connection refused/);
  const [yayin] = SONUC.yayinKapali.yayin.nginx_console_push_result.hosts;
  assert.deepEqual([yayin.ok, yayin.status], [false, 'fail']);
  assert.match(yayin.message, /Connection refused/);
  for (const [ad, enCok] of [
    ['dokumKapali', 2],
    ['yayinKapali', 1]
  ]) {
    assert.notEqual(SONUC[ad].kod, 0);
    const deneme = turler(ad, '').filter((tur) => tur === 'runner_on_unreachable');
    assert.equal(deneme.length, enCok, ad);
  }
});
