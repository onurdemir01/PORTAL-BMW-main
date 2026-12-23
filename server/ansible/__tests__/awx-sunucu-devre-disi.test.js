// server/ansible/__tests__/awx-sunucu-devre-disi.test.js
//
// AWX sunucusunu devre disi birakma (2026-10-26). Kullanici: "AWX 1'e olan baglantiyi
// kapatmak istiyorum ... Ansible info'da bunu kaldiramiyorum ... 2-3 yilda bir."
//   AD1 ozet temiz: engel / uyari yok, kapatilabilir
//   AD2 her engel sayilir ve kapatmayi engeller
//   AD2b Retirement sahipligi registry tasinsa da history / web isaretiyle eski sunucuyu engeller
//   AD3 okunamayan sorgu SIFIR sayilmaz: kapatilabilir DEGIL
//   AD4 uyarilar: Self Servis, Playbook Kayitlari, (#1 icin) sunucusuz kayit, *_AWX_SERVER_ID, AWX_URL
//   AD5 sorgular parametreli (sunucu numarasi SQL metnine yazilmaz)
//   AD6 runner: kapali sunucu listede yok, env'den DIRILMEZ, "devre disi" der, sirri maskelenir
//   AD7 uclar: admin; son etkin sunucu kapatilmaz; ozet UPDATE'ten once; satir silinmez; restart'siz
'use strict';

const { esnek } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: bekle } = require('node:timers/promises');

const { bagimlilikOzeti, _ENGELLER } = require('../awx-sunucu-bagimlilik.cjs');
const { sahteSir, adDeger } = require('../../__tests__/fixtures/sahte-sir.cjs');
// Sahte AWX belirtecleri her kosuda uretilir (repoda sabit belirtec yok).
const ENV_SIR = { 1: sahteSir('env1'), 2: sahteSir('env2') };
const DB_SIR_1 = sahteSir('db1');
const DB_SIR_2 = sahteSir('db2');
const YENI_ENV_SIR = sahteSir('yenienv');
const YENI_DB_SIR_1 = sahteSir('yenidb1');
const YENI_DB_SIR_2 = sahteSir('yenidb2');

function sahteDb(cevap) {
  const sorgular = [];
  return {
    sorgular,
    query: async (sql, params) => {
      sorgular.push({ sql, params });
      return cevap(sql, params);
    }
  };
}
const bos = () => ({ rows: [{ n: 0 }] });

test('AD1 ozet temiz: kapatilabilir', async () => {
  const db = sahteDb((sql) => (/COUNT|CASE WHEN/.test(sql) ? bos() : { rows: [] }));
  const o = await bagimlilikOzeti(2, { db, env: {}, sunucuUrl: 'https://awx2.fw' });
  assert.deepEqual(o.engeller, []);
  assert.deepEqual(o.uyarilar, []);
  assert.deepEqual(o.okunamayan, []);
  assert.equal(o.kapatilabilir, true);
});

test('AD2 her engel sayilir ve kapatmayi engeller', async () => {
  for (const e of _ENGELLER) {
    const db = sahteDb((sql) => {
      if (sql === e.sql) {
        return { rows: [{ n: 3 }] };
      }
      if (/COUNT|CASE WHEN/.test(sql)) {
        return bos();
      }
      return { rows: [] };
    });
    const o = await bagimlilikOzeti(1, { db, env: {} });
    assert.equal(o.kapatilabilir, false, e.anahtar);
    assert.deepEqual(
      o.engeller.map((x) => [x.anahtar, x.adet]),
      [[e.anahtar, 3]]
    );
  }
  const anahtarlar = _ENGELLER.map((e) => e.anahtar).sort();
  assert.deepEqual(anahtarlar, ['kilit', 'logx', 'oco', 'opsx', 'retirement', 'scalex', 'smart']);
  const oco = _ENGELLER.find((e) => e.anahtar === 'oco').sql;
  assert.match(oco, /'AWX_SCHEDULED'/, 'awx1 nun kendi zamanlamasi engel sayilmiyor');
});

test('AD2b Retirement ucus sahipligi guncel registry konumundan bagimsizdir', async () => {
  const sql = _ENGELLER.find((e) => e.anahtar === 'retirement').sql;

  // Registry #2'ye tasinsa da #1'de launch edilmis STOP / DELETE / ROLLBACK isi history'den
  // bulunur. `$1` ayni job ID'nin yalniz baska controller'daki satirini #1'e mal etmez.
  assert.match(sql, /FROM ansible_job_history h\s/);
  assert.match(sql, /SUM\(CASE WHEN h\.awx_server_id = \$1 THEN 1 ELSE 0 END\) AS server_count/);
  assert.match(sql, /JSON_VALUE\([\s\S]*'\$\.plan_only'\) = 'false'/);
  assert.match(sql, /h\.template_name LIKE 'Retirement: STOP %'/);
  assert.match(sql, /h\.template_name LIKE 'Retirement: DELETE %'/);
  assert.match(sql, /h\.template_name LIKE 'Retirement: GERI AL%'/);
  assert.match(sql, /WHEN 'stopping' THEN t\.last_job_id/);
  assert.match(sql, /WHEN 'deleting' THEN t\.delete_job_id/);
  assert.match(sql, /WHEN 'rolling_back' THEN t\.rollback_job_id/);
  assert.match(
    sql,
    /'\$\.target_host'[\s\S]*'\$\.application'[\s\S]*'\$\.jboss_gen'/,
    'controller-local job ID hedef host / uygulama / JBoss surumuyle ayrilmiyor'
  );
  assert.match(
    sql,
    /OPENJSON\([\s\S]*'\$\.rt_hedefler'\)/,
    'toplu STOP history satiri hedefe baglanmiyor'
  );
  assert.match(
    sql,
    /t\.status = 'stop_scheduled' AND EXISTS \([\s\S]*FROM ansible_playbook_registry r[\s\S]*r\.awx_server_id = \$1/,
    'launch edilmemis zamanlanmis STOP guncel registry sunucusuna baglanmiyor'
  );
  assert.match(
    sql,
    /t\.status IN \('stopping','deleting','rolling_back'\)[\s\S]*owner\.server_count[\s\S]*owner\.history_count = 0/,
    'history sahipligi belirsiz ucus isi kapatilabilir sayiliyor'
  );
  assert.doesNotMatch(
    sql,
    esnek(/SELECT CASE WHEN EXISTS[\s\S]*THEN \(SELECT COUNT\(\*\) FROM retirement_targets/),
    'ucustaki tum hedefler hala guncel registry sunucusuna mal ediliyor'
  );

  // Web geri acma history'ye yazilmaz. Sadece isle birlikte yazilan sunucu isareti guvenilir;
  // eski kaldirma isinden kalan awxServerId tek basina yeterli degildir.
  assert.match(sql, /FROM OPENJSON/);
  assert.match(sql, /w\.awxServerId = \$1/);
  assert.match(sql, /w\.status <> 'restoring' OR w\.sunucuIsi = w\.jobId/);
  assert.match(sql, /OR w\.awxServerId IS NULL/);
  assert.match(
    sql,
    /w\.status = 'restoring' AND \(w\.jobId IS NULL OR w\.sunucuIsi IS NULL OR w\.sunucuIsi <> w\.jobId\)/
  );
  assert.match(
    sql,
    /\(t\.status IN[\s\S]*\)\)\s*-- Web isi[\s\S]*OR EXISTS \(\s*SELECT 1\s*FROM OPENJSON/,
    "web isi hedef 'stopped' oldugunda status filtresinin disinda sayilmiyor"
  );
});

test(
  'AD2c Retirement sahipligi gercek SQL Server ile',
  {
    skip: process.env.PORTAL_TEST_MSSQL !== '1' && 'PORTAL_TEST_MSSQL=1 ve yerel Docker gerekli',
    timeout: 180000
  },
  async (t) => {
    const image = 'mcr.microsoft.com/mssql/server:2022-latest';
    const soket = execFileSync(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      {
        encoding: 'utf8',
        timeout: 5000
      }
    ).trim();
    assert.match(soket, /^unix:\/\/\//, 'yerel Docker Unix soketi gerekli');
    const env = { ...process.env };
    delete env.DOCKER_CONTEXT;
    delete env.DOCKER_HOST;
    const parola = sahteSir('MSSQL-Fixture');
    const giris = { ...adDeger('MSSQL_SA_PASSWORD', parola), ...adDeger('SQLCMDPASSWORD', parola) };
    const docker = (args) =>
      execFileSync('docker', ['--host', soket, ...args], {
        encoding: 'utf8',
        timeout: 30000,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...env, ...giris }
      });
    const ad = `portal-retirement-test-${randomUUID()}`;
    docker([
      'run',
      '--detach',
      '--pull=never',
      '--platform',
      'linux/amd64',
      '--network',
      'none',
      '--name',
      ad,
      '-e',
      'ACCEPT_EULA=Y',
      '-e',
      'MSSQL_PID=Developer',
      '-e',
      'MSSQL_SA_PASSWORD',
      image
    ]);
    t.after(() => docker(['rm', '-f', ad]));
    const sql = (metin) =>
      docker([
        'exec',
        '-e',
        'SQLCMDPASSWORD',
        ad,
        '/opt/mssql-tools18/bin/sqlcmd',
        '-S',
        'tcp:127.0.0.1,1433',
        '-l',
        '2',
        '-U',
        'sa',
        '-d',
        'tempdb',
        '-C',
        '-b',
        '-h',
        '-1',
        '-W',
        '-Q',
        `SET NOCOUNT ON; ${metin}`
      ]).trim();
    const son = Date.now() + 120000;
    for (;;) {
      try {
        sql('SELECT 1;');
        break;
      } catch (err) {
        if (docker(['inspect', '--format', '{{.State.Running}}', ad]).trim() !== 'true') {
          throw new Error('SQL Server test container stopped before readiness', { cause: err });
        }
        if (Date.now() >= son) {
          throw err;
        }
        await bekle(1000);
      }
    }
    sql(`
      CREATE TABLE retirement_targets (status NVARCHAR(32), host NVARCHAR(255), app_name NVARCHAR(255),
        jboss_gen INT, last_job_id BIGINT, delete_job_id BIGINT, rollback_job_id BIGINT, web_result_json NVARCHAR(MAX));
      CREATE TABLE ansible_job_history (job_id BIGINT, awx_server_id INT, template_name NVARCHAR(255), params NVARCHAR(MAX));
      CREATE TABLE ansible_playbook_registry (key_name NVARCHAR(255), awx_server_id INT);
      INSERT INTO ansible_playbook_registry VALUES ('app_retirement_stop', 2);
    `);
    const { _adaptSql } = require('../../db/index.cjs');
    const sorgu = _adaptSql(_ENGELLER.find((e) => e.anahtar === 'retirement').sql);
    const dene = (kur, beklenen, sqlMetni = sorgu) => {
      const cikti = sql(`
        DELETE FROM retirement_targets;
        DELETE FROM ansible_job_history;
        ${kur}
        DECLARE @p1 INT = 1; ${sqlMetni};
        SET @p1 = 2; ${sqlMetni};
      `);
      assert.deepEqual(cikti.split(/\s+/), beklenen.map(String));
    };
    const stop =
      "INSERT INTO retirement_targets VALUES ('stopping','HOST1','APP1',7,42,NULL,NULL,NULL);";
    dene(
      `${stop}
      INSERT INTO ansible_job_history VALUES
        (42,1,'Retirement: STOP JBoss',N'{"plan_only":false,"target_host":"host1","application":"app1","jboss_gen":7}'),
        (42,2,'Retirement: STOP JBoss',N'{"plan_only":false,"target_host":"host2","application":"app1","jboss_gen":7}');
    `,
      [1, 0]
    );
    dene(
      `${stop}
      INSERT INTO ansible_job_history VALUES
        (42,1,'Retirement: STOP JBoss',N'{"plan_only":false,"rt_hedefler":[{"host":"host1","application":"app1","jboss_gen":7}]}');
    `,
      [1, 0]
    );
    dene(stop, [1, 1]);
    dene(
      "INSERT INTO retirement_targets VALUES ('stop_scheduled','HOST1','APP1',7,NULL,NULL,NULL,NULL);",
      [0, 1]
    );
    dene(
      `INSERT INTO retirement_targets VALUES
      ('stopped','HOST1','APP1',7,NULL,NULL,NULL,N'[{"status":"running","jobId":7,"awxServerId":1}]'),
      ('active','HOST1','APP1',7,NULL,NULL,NULL,N'[{"status":"restoring","jobId":8,"awxServerId":1,"sunucuIsi":8}]');
    `,
      [2, 0]
    );
    dene(
      `INSERT INTO retirement_targets VALUES
      ('active','HOST1','APP1',7,NULL,NULL,NULL,N'[{"status":"restoring","jobId":8,"awxServerId":1,"sunucuIsi":9}]');
    `,
      [1, 1]
    );
    const isNoEksik = `INSERT INTO retirement_targets VALUES
      ('active','HOST1','APP1',7,NULL,NULL,NULL,N'[{"status":"restoring","awxServerId":1,"sunucuIsi":9}]');`;
    dene(isNoEksik, [1, 1]);
    const oncekiKosul = sorgu.replace('w.jobId IS NULL OR ', '');
    dene(isNoEksik, [0, 0], oncekiKosul);
  }
);

test('AD3 okunamayan sorgu sifir sayilmaz', async () => {
  const db = sahteDb((sql) => {
    if (/smart_tickets/.test(sql)) {
      throw new Error("Invalid object name 'smart_tickets'");
    }
    return /COUNT|CASE WHEN/.test(sql) ? bos() : { rows: [] };
  });
  const o = await bagimlilikOzeti(1, { db, env: {} });
  assert.deepEqual(o.engeller, []);
  assert.equal(o.okunamayan.length, 1);
  assert.match(o.okunamayan[0].hata, /smart_tickets/);
  assert.equal(o.kapatilabilir, false);
});

test('AD3b Retirement history okunamazsa disable fail-closed kalir', async () => {
  const db = sahteDb((sql) => {
    if (/FROM ansible_job_history h\s/.test(sql)) {
      throw new Error("Invalid object name 'ansible_job_history'");
    }
    return /COUNT|CASE WHEN/.test(sql) ? bos() : { rows: [] };
  });
  const o = await bagimlilikOzeti(1, { db, env: {} });
  assert.deepEqual(o.engeller, []);
  assert.deepEqual(
    o.okunamayan.map((x) => x.anahtar),
    ['retirement']
  );
  assert.match(o.okunamayan[0].hata, /ansible_job_history/);
  assert.equal(o.kapatilabilir, false);
});

test('AD4 uyarilar', async () => {
  const db = sahteDb((sql) => {
    if (/FROM ansible_ss_items/.test(sql)) {
      return { rows: [{ title: 'Nginx - RVP Operations' }] };
    }
    if (/awx_server_id IS NULL/.test(sql)) {
      return { rows: [{ key_name: 'logx_legacy_discovery' }] };
    }
    if (/FROM ansible_playbook_registry WHERE enabled = 1 AND awx_server_id = \$1/.test(sql)) {
      return { rows: [{ key_name: 'opsx_was_restart' }] };
    }
    return bos();
  });
  const env = {
    AWX_LOGX_SERVER_ID: '1',
    OPSX_AWX_SERVER_ID: '2',
    SCALEX_AWX_SERVER_ID: ' 1 ',
    AWX_URL: 'https://AWX1.fwsirket.invalid/'
  };
  const o = await bagimlilikOzeti(1, { db, env, sunucuUrl: 'https://awx1.fwsirket.invalid' });
  const k = Object.fromEntries(o.uyarilar.map((u) => [u.anahtar, u]));
  assert.deepEqual(k.ss.ornekler, ['Nginx - RVP Operations']);
  assert.deepEqual(k.kayit.ornekler, ['opsx_was_restart']);
  assert.deepEqual(k.kayit_bos.ornekler, ['logx_legacy_discovery']);
  assert.deepEqual(k.env.ornekler, ['AWX_LOGX_SERVER_ID', 'SCALEX_AWX_SERVER_ID']);
  assert.ok(k.awx_url, 'eski AWX_URL ayni sunucuyu gosterdigi halde uyari yok');
  assert.equal(o.kapatilabilir, true, 'uyari kapatmayi engellememeli');

  // #1 disi sunucuda sunucusuz kayit uyarisi yok; AWX_URL baska sunucudaysa uyari yok
  const o2 = await bagimlilikOzeti(2, { db, env, sunucuUrl: 'https://awx2.fwsirket.invalid' });
  assert.equal(
    o2.uyarilar.some((u) => u.anahtar === 'kayit_bos'),
    false
  );
  assert.equal(
    o2.uyarilar.some((u) => u.anahtar === 'awx_url'),
    false
  );
});

test('AD5 sorgular parametreli', async () => {
  const db = sahteDb((sql) => (/COUNT|CASE WHEN/.test(sql) ? bos() : { rows: [] }));
  await bagimlilikOzeti(7, { db, env: {} });
  assert.ok(db.sorgular.length >= _ENGELLER.length + 2);
  for (const q of db.sorgular) {
    assert.deepEqual(q.params, [7]);
    assert.doesNotMatch(q.sql, /\b7\b/, `numara SQL metnine yazildi: ${q.sql}`);
  }
});

test('AD6 runner: kapali sunucu listede yok, env den dirilmez, devre disi der, sirri maskelenir', async () => {
  for (const no of [1, 2]) {
    process.env[`AWX_${no}_URL`] = `https://awx1${no}.ornek.test`;
    Object.assign(process.env, adDeger(`AWX_${no}_TOKEN`, ENV_SIR[no]));
  }
  let satirlar = [
    {
      server_no: 1,
      name: 'awx1',
      url: 'https://awx1.ornek.test',
      enabled: false,
      token: DB_SIR_1
    },
    {
      server_no: 2,
      name: 'awx2',
      url: 'https://awx2.ornek.test',
      enabled: true,
      token: DB_SIR_2
    }
  ];
  const dbYol = require.resolve('../../db/index.cjs');
  require.cache[dbYol] = {
    id: dbYol,
    filename: dbYol,
    loaded: true,
    exports: {
      query: async (sql) =>
        /FROM ansible_awx_servers/.test(sql) ? { rows: satirlar } : { rows: [] }
    }
  };
  const runner = require('../runner.cjs');
  assert.equal(await runner._loadAwxServers(), true);
  assert.deepEqual(
    runner.getServers().map((s) => s.id),
    [2]
  );
  assert.equal(runner.getServerById(1), null);
  const h = runner._sunucuYokHatasi(1);
  assert.equal(h.code, 'awx_server_missing');
  assert.match(h.message, /#1 \(awx1\) devre dışı/);
  assert.equal(runner._sunucuYokHatasi(5).message, 'AWX sunucusu bulunamadı.');
  assert.equal(runner.redactSecrets(`cikti ${DB_SIR_1} ${ENV_SIR[1]}`), 'cikti *** ***');
  await assert.rejects(
    runner.launchJobOnServer(1, 10, {}),
    (e) => e.code === 'awx_server_missing' && /devre dışı/.test(e.message)
  );

  // DB'de etkin satir kalmazsa env fallback'e donulur ama kapatilan #1 geri gelmez
  satirlar = [satirlar[0], { ...satirlar[1], enabled: false }];
  await runner._loadAwxServers();
  assert.deepEqual(
    runner.getServers().map((s) => s.id),
    [],
    'kapatilan sunucu env den dirildi'
  );
});

test('AD6b disable sonrasi DB reload duserse eski cache ve env sunucuyu diriltmez', async () => {
  process.env.AWX_1_URL = 'https://awx1.reload.test';
  Object.assign(process.env, adDeger('AWX_1_TOKEN', YENI_ENV_SIR));
  let hata = false;
  const satirlar = [
    {
      server_no: 1,
      name: 'awx1',
      url: process.env.AWX_1_URL,
      enabled: true,
      token: YENI_DB_SIR_1
    },
    {
      server_no: 2,
      name: 'awx2',
      url: 'https://awx2.reload.test',
      enabled: true,
      token: YENI_DB_SIR_2
    }
  ];
  const dbYol = require.resolve('../../db/index.cjs');
  require.cache[dbYol].exports = {
    query: async () => {
      if (hata) {
        throw new Error('reload SELECT failed');
      }
      return { rows: satirlar };
    }
  };
  const runner = require('../runner.cjs');
  assert.equal(await runner._loadAwxServers(), true);
  assert.deepEqual(
    runner.getServers().map((s) => s.id),
    [1, 2]
  );

  runner._awxSunucuDurumuBellekteUygula(1, false, satirlar[0]);
  hata = true;
  assert.equal(await runner._loadAwxServers(), false, 'reload hata fixture i calismadi');
  assert.deepEqual(
    runner.getServers().map((s) => s.id),
    [2],
    'devre disi sunucu eski cache/env ile dirildi'
  );
  assert.equal(runner.getServerById(1), null);
  assert.match(runner._sunucuYokHatasi(1).message, /devre dışı/);
  assert.equal(runner.redactSecrets(`x ${YENI_DB_SIR_1} ${YENI_ENV_SIR}`), 'x *** ***');

  // Cache tamamen bosalirsa ayni controller legacy AWX_URL uzerinden id=0 olarak da dirilemez.
  process.env.AWX_URL = `${satirlar[0].url.replace('.test', '.test:443')}/`;
  delete process.env.AWX_2_URL;
  satirlar.splice(1, 1);
  hata = false;
  assert.equal(await runner._loadAwxServers(), true);
  assert.deepEqual(
    runner.getServers().map((s) => s.id),
    [1]
  );
  runner._awxSunucuDurumuBellekteUygula(1, false, satirlar[0]);
  hata = true;
  assert.equal(await runner._loadAwxServers(), false);
  assert.deepEqual(
    runner.getServers(),
    [],
    'devre disi controller legacy AWX_URL ile id=0 olarak dirildi'
  );
  process.env.AWX_URL = satirlar[0].url.replace('.test', '.test:8443');
  assert.deepEqual(
    runner.getServers().map((s) => s.id),
    [0],
    'farkli porttaki legacy controller yanlislikla kapatildi'
  );
  delete process.env.AWX_URL;
});

test('AD7 uclar', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'runner.cjs'), 'utf8');
  assert.match(s, /app\.get\('\/api\/ansible\/awx-servers\/yonetim', requireAuth, requireAdmin,/);
  assert.match(
    s,
    esnek(/app\.get\('\/api\/ansible\/awx-servers\/:no\/bagimlilik', requireAuth, requireAdmin,/)
  );
  assert.match(
    s,
    /app\.post\('\/api\/ansible\/awx-servers\/:no\/durum', requireAuth, requireAdmin,/
  );
  const i = s.indexOf("app.post('/api/ansible/awx-servers/:no/durum'");
  const b = s.slice(i, i + 4000);
  const sonEtkin = b.indexOf('Son etkin AWX sunucusu');
  const ozet = b.indexOf('ozet.kapatilabilir');
  const guncelle = b.indexOf('UPDATE ansible_awx_servers SET enabled');
  assert.ok(sonEtkin > 0, 'kontroller UPDATE ten once degil');
  assert.ok(ozet > sonEtkin, 'kontroller UPDATE ten once degil');
  assert.ok(guncelle > ozet, 'kontroller UPDATE ten once degil');
  assert.match(
    b,
    /if \(!etkin\.some\(\(r\) => Number\(r\.server_no\) !== no\)\) \{\s*return res\.status\(409\)/,
    'son etkin sunucu kosulu yok ya da reddetmiyor'
  );
  assert.match(b, /if \(!ozet\.kapatilabilir\) \{\s*return res\.status\(409\)/);
  assert.match(
    b.slice(guncelle),
    /_serverTokenCaches\.delete\(no\)[\s\S]*awxSunucuDurumuBellekteUygula\(no, enabled, satir\)[\s\S]*await loadAwxServers\(\)/
  );
  assert.match(
    b.slice(guncelle),
    /if \(enabled && !yuklendi\) \{\s*return res\.status\(503\)/,
    'basarisiz etkinlestirme basari donuyor'
  );
  assert.doesNotMatch(b, esnek(/DELETE FROM ansible_awx_servers/));
  const y = s.indexOf("app.get('/api/ansible/awx-servers/yonetim'");
  assert.doesNotMatch(
    s.slice(y, y + 900),
    /token|password|client_secret/,
    'liste ucu sir kolonu okuyor'
  );
});
