// server/__tests__/sonar-tohum.test.js — CI SonarQube'unda parolasiz yonetici (scripts/sonar-kapi.cjs, 2026-12-04).
//   ST1 pbkdf2Kaydi: SonarQube bicimi `100000$<88 karakter base64>`; tuz COZULMUS bayt (base64 metin degil)
//   ST2 yoneticiTohumla: docker exec ile H2 surucusu bulunur, tek UPDATE yazilir; uretilen gizli hicbir
//       argumanda / SQL'de gecmez; kimlik bayragi verilmez (H2 bos kimligi kendisi varsayar)
//   ST3 surucu yoksa ya da satir guncellenmezse acik hata (sessiz basari yok)
//   ST4 CI depo sirrina dayanmaz: ci.yml'de Sonar icin `secrets.` yok, SONAR_KONTEYNER var; fabrika yolu yok
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pbkdf2Kaydi, yoneticiTohumla } = require('../../scripts/sonar-kapi.cjs');

const KOK = path.join(__dirname, '..', '..');

test('ST1 pbkdf2Kaydi SonarQube bicimi, tuz cozulmus bayt', () => {
  const gizli = crypto.randomBytes(12).toString('base64url');
  const tuz = crypto.randomBytes(20).toString('base64');
  const k = pbkdf2Kaydi(gizli, tuz);
  assert.match(k, /^100000\$[A-Za-z0-9+/]{86}==$/);
  const beklenen = crypto
    .pbkdf2Sync(gizli, Buffer.from(tuz, 'base64'), 100000, 64, 'sha512')
    .toString('base64');
  assert.equal(k, `100000$${beklenen}`);
  const metinTuz = crypto
    .pbkdf2Sync(gizli, Buffer.from(tuz, 'utf8'), 100000, 64, 'sha512')
    .toString('base64');
  assert.notEqual(
    k,
    `100000$${metinTuz}`,
    'tuz base64 metni olarak kullanildi (SonarQube reddeder)'
  );
  assert.notEqual(pbkdf2Kaydi(gizli, crypto.randomBytes(20).toString('base64')), k);
});

test('ST2 yoneticiTohumla: tek UPDATE, gizli hicbir argumanda yok, kimlik bayragi yok', () => {
  const cagrilar = [];
  const kos = (komut, args) => {
    cagrilar.push([komut, args]);
    if (args[2] === 'ls') {
      return { status: 0, stdout: 'h2-2.5.252.jar\n', stderr: '' };
    }
    return { status: 0, stdout: '(Update count: 1, 1 ms)\n', stderr: '' };
  };
  const gizli = yoneticiTohumla('kap-1', { kos, docker: () => '/usr/bin/docker' });
  assert.equal(cagrilar.length, 2);
  assert.deepEqual(cagrilar[0], [
    '/usr/bin/docker',
    ['exec', 'kap-1', 'ls', '/opt/sonarqube/lib/jdbc/h2']
  ]);
  const [komut, args] = cagrilar[1];
  assert.equal(komut, '/usr/bin/docker');
  assert.deepEqual(args.slice(0, 7), [
    'exec',
    'kap-1',
    'java',
    '-cp',
    '/opt/sonarqube/lib/jdbc/h2/h2-2.5.252.jar',
    'org.h2.tools.Shell',
    '-url'
  ]);
  const sql = args[args.indexOf('-sql') + 1];
  // SQL'in alanlari tek tek: hangi sutun, hangi deger (sira dahil).
  const alanlar = Object.fromEntries(
    [...sql.matchAll(/(\w+)='([^']*)'/g)].map((m) => [m[1], m[2]])
  );
  assert.deepEqual(Object.keys(alanlar), ['crypted_password', 'salt', 'hash_method', 'login']);
  assert.match(sql, /^update users set .+ reset_password=false where login=/);
  assert.equal(alanlar.hash_method, 'PBKDF2');
  assert.equal(alanlar.login, 'admin');
  assert.equal(alanlar.crypted_password, pbkdf2Kaydi(gizli, alanlar.salt));
  assert.equal(Buffer.from(alanlar.salt, 'base64').length, 20);
  for (const a of args) {
    assert.ok(!a.includes(gizli), 'uretilen gizli argumanda');
  }
  assert.ok(!args.some((a) => /^-(user|pass)/i.test(a)), 'kimlik bayragi verildi');
  assert.ok(gizli.length >= 20);
});

test('ST3 surucu yoksa ya da satir guncellenmezse hata', () => {
  const docker = () => 'docker';
  assert.throws(
    () => yoneticiTohumla('k', { kos: () => ({ status: 1, stdout: '', stderr: 'yok' }), docker }),
    /H2 surucusu yok/
  );
  const sifirSatir = (komut, args) =>
    args[2] === 'ls'
      ? { status: 0, stdout: 'h2-2.5.252.jar\n' }
      : { status: 0, stdout: '(Update count: 0, 1 ms)\n' };
  assert.throws(
    () => yoneticiTohumla('k', { kos: sifirSatir, docker }),
    /yonetici kaydi yazilamadi/
  );
});

test('ST4 CI Sonar isi depo sirrina ve fabrika parolasina dayanmaz', () => {
  const ci = fs.readFileSync(path.join(KOK, '.github', 'workflows', 'ci.yml'), 'utf8');
  const sonarIsi = ci.slice(ci.indexOf('\n  sonar:'));
  assert.ok(!/\$\{\{\s*secrets\./.test(sonarIsi), 'Sonar isi depo sirri istiyor');
  assert.match(sonarIsi, /SONAR_KONTEYNER: \$\{\{ job\.services\.sonarqube\.id \}\}/);
  const betik = fs.readFileSync(path.join(KOK, 'scripts', 'sonar-kapi.cjs'), 'utf8');
  assert.ok(!betik.includes('change_password'), 'fabrika parolasi yolu geri geldi');
  assert.ok(!betik.includes('SONAR_ILK_PAROLA'), 'depo sirri yolu geri geldi');
});
