// server/logx/v2/__tests__/logxv2.test.js — LogX v2'nin en guvenlik-kritik davranislari
// icin birim testleri. Node'un yerlesik `node:test` + `node:assert/strict` modulleri
// kullanilir (proje hicbir test framework'une bagimli degildi — bkz. plan dosyasi K
// bolumu — yeni bir dependency eklemeden calisir). `t.mock.method` ile require-cache'teki
// paylasilan modul nesneleri (db, runner, jobs) test basina izole ve otomatik geri
// yuklenecek sekilde sahtelendirilir; gercek MSSQL/AWX baglantisi GEREKMEZ.
//
// Calistirma: node --test server/logx/v2/__tests__/
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sahteSir } = require('../../../__tests__/fixtures/sahte-sir.cjs');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../../db/index.cjs');
const runner = require('../../../ansible/runner.cjs');
const inventoryDb = require('../../../inventory/mssql.cjs');
const jobs = require('../jobs.cjs');
const legacy = require('../legacy.cjs');
const ocp = require('../ocp.cjs');
const restrictions = require('../restrictions.cjs');
const admin = require('../admin.cjs');
const downloads = require('../downloads.cjs');
const requests = require('../requests.cjs');

// ── legacy.cjs transfer() — Anti-TOCTOU ────────────────────────────────────────

// Uzak yedek teslim dizini zorunlu ayar (2026-11-20, kurumsal is #52): transfer testleri onu verir.
const YEDEK = '/var/lib/logx-yedek';
/** Testin suresince LOGX_STAGING_FALLBACK_DIR'i ayarlar (undefined: siler); test bitince eski degeri geri koyar. */
function yedekDizinAyarla(t, deger) {
  const eski = process.env.LOGX_STAGING_FALLBACK_DIR;
  if (deger === undefined) {
    delete process.env.LOGX_STAGING_FALLBACK_DIR;
  } else {
    process.env.LOGX_STAGING_FALLBACK_DIR = deger;
  }
  t.after(() => {
    if (eski === undefined) {
      delete process.env.LOGX_STAGING_FALLBACK_DIR;
    } else {
      process.env.LOGX_STAGING_FALLBACK_DIR = eski;
    }
  });
}

test('legacy.transfer(): uzak yedek dizini ayarli degilse ya da goreliyse HICBIR job launch edilmez (503)', async (t) => {
  const requestRow = {
    request_id: 'req-yedek',
    discovery_result_json: JSON.stringify({
      overall_status: 'success',
      hosts: [
        { host: 'ORJBOT22', status: 'ok', files: [{ path: '/vhosting8/APP-T.ear/logs/a.log' }] }
      ]
    })
  };
  let launched = 0;
  t.mock.method(jobs, 'launchJob', async () => {
    launched++;
    return { id: 1 };
  });
  t.mock.method(require('../requests.cjs'), 'updateRequest', async () => null);
  const secim = [{ host: 'ORJBOT22', path: '/vhosting8/APP-T.ear/logs/a.log' }];
  for (const [deger, ileti] of [
    [undefined, /ayarli degil \(LOGX_STAGING_FALLBACK_DIR\)/],
    ['   ', /ayarli degil/],
    ['logx-yedek', /mutlak bir yol olmali/],
    ['/', /mutlak bir yol olmali/]
  ]) {
    yedekDizinAyarla(t, deger);
    await assert.rejects(legacy.transfer(requestRow, secim), (e) => {
      assert.equal(e.status, 503, String(deger));
      assert.equal(e.code, 'logx_fallback_dir_unset');
      assert.match(e.message, ileti);
      return true;
    });
  }
  assert.equal(launched, 0, 'ayarsiz yedek diziniyle AWX isi baslatildi');
  // Kodda sabit /tmp varsayilani YOK (Sonar S5443; kurumsal is #52).
  assert.doesNotMatch(
    fs.readFileSync(path.join(__dirname, '..', 'downloads.cjs'), 'utf8'),
    /'\/tmp/
  );
  // Ayarli ve mutlaksa playbook'a aynen gider.
  yedekDizinAyarla(t, ' /var/lib/logx-yedek ');
  let ek = null;
  t.mock.method(jobs, 'launchJob', async (_r, _j, extraVars) => {
    ek = extraVars;
    return { id: 2 };
  });
  await legacy.transfer(requestRow, secim);
  assert.equal(ek.fallback_dir, '/var/lib/logx-yedek');
});

test('downloads.stagingRoots(): ayarsiz uzak yedek dizini kok sayilmaz (calisma dizini staging olmaz)', (t) => {
  yedekDizinAyarla(t, undefined);
  const kokler = downloads.stagingRoots();
  assert.ok(!kokler.includes(path.resolve('')), 'calisma dizini staging koku oldu');
  assert.equal(downloads.remoteFallbackDir(), '');
  assert.ok(!downloads.isUnderStagingRoot(path.join(process.cwd(), 'package.json')));
  yedekDizinAyarla(t, YEDEK);
  assert.ok(downloads.stagingRoots().includes(path.resolve(YEDEK)));
});

test('legacy.transfer(): keşif sonucuyla eşleşmeyen bir path reddedilir, HİÇBİR job launch edilmez', async (t) => {
  const launchMock = t.mock.method(jobs, 'launchJob', async () => {
    throw new Error('launchJob ÇAĞRILMAMALIYDI');
  });

  const discoveryResult = {
    overall_status: 'success',
    hosts: [
      {
        host: 'ORJBOT22',
        status: 'ok',
        files: [{ path: '/vhosting8/APP-T.ear/logs/SystemOut.log' }]
      }
    ]
  };
  const requestRow = {
    request_id: 'req-1',
    discovery_result_json: JSON.stringify(discoveryResult)
  };

  await assert.rejects(
    () => legacy.transfer(requestRow, [{ host: 'ORJBOT22', path: '/etc/passwd' }]),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.code, 'toctou_mismatch');
      assert.deepEqual(err.invalid, [{ host: 'ORJBOT22', path: '/etc/passwd' }]);
      return true;
    }
  );
  assert.equal(launchMock.mock.callCount(), 0, 'geçersiz seçimde launchJob asla çağrılmamalı');
});

test('legacy.transfer(): boş seçim reddedilir', async () => {
  const discoveryResult = { overall_status: 'success', hosts: [] };
  const requestRow = {
    request_id: 'req-2',
    discovery_result_json: JSON.stringify(discoveryResult)
  };
  await assert.rejects(
    () => legacy.transfer(requestRow, []),
    (err) => {
      assert.equal(err.status, 400);
      return true;
    }
  );
});

test('legacy.transfer(): keşif sonucuyla BİREBİR eşleşen path kabul edilir ve job doğru extra_vars ile launch edilir', async (t) => {
  yedekDizinAyarla(t, YEDEK);
  const discoveryResult = {
    overall_status: 'success',
    hosts: [
      {
        host: 'ORJBOT22',
        status: 'ok',
        files: [{ path: '/vhosting8/APP-T.ear/logs/SystemOut.log' }]
      }
    ]
  };
  const requestRow = {
    request_id: 'req-3',
    discovery_result_json: JSON.stringify(discoveryResult)
  };

  let capturedArgs = null;
  t.mock.method(jobs, 'launchJob', async (requestId, jobType, extraVars) => {
    capturedArgs = { requestId, jobType, extraVars };
    return { id: 42, requestId, jobType, status: 'pending' };
  });
  t.mock.method(require('../requests.cjs'), 'updateRequest', async () => null);

  const job = await legacy.transfer(requestRow, [
    { host: 'ORJBOT22', path: '/vhosting8/APP-T.ear/logs/SystemOut.log' }
  ]);

  assert.equal(job.id, 42);
  assert.equal(capturedArgs.requestId, 'req-3');
  assert.equal(capturedArgs.jobType, 'legacy_transfer');
  assert.deepEqual(capturedArgs.extraVars.selected_files, [
    { host: 'ORJBOT22', path: '/vhosting8/APP-T.ear/logs/SystemOut.log' }
  ]);
  assert.match(
    capturedArgs.extraVars.archive_name,
    /^[a-f0-9]{32}\.zip$/,
    'archive adı benzersiz/rastgele olmalı'
  );
});

// ── restrictions.cjs — Varsayilan-acik yetkilendirme ───────────────────────────

test("restrictions.isAllowed(): Admin her zaman izinli, DB'ye hiç sorulmaz", async (t) => {
  const queryMock = t.mock.method(db, 'query', async () => {
    throw new Error('DB sorgusu ÇAĞRILMAMALIYDI');
  });
  const allowed = await restrictions.isAllowed('legacy_app', 'HERHANGI_BIR_APP', {
    username: 'admin1',
    role: 'Admin'
  });
  assert.equal(allowed, true);
  assert.equal(queryMock.mock.callCount(), 0);
});

test('restrictions.isAllowed(): kısıtlama satırı YOKSA varsayılan olarak herkese açık', async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [] }));
  const allowed = await restrictions.isAllowed('legacy_app', 'ORCEPPOSDASHBOARD', {
    username: 'user1',
    role: 'User'
  });
  assert.equal(allowed, true);
});

// isAllowed artik iki sirali sorgu yerine TEK LEFT JOIN sorgusu kullanir — kisitlama satiri var ama bu
// kullanici icin grant
// eslesmemisse LEFT JOIN 'g.username' NULL doner (satir yine de gelir, cunku WHERE
// yalniz 'r' tarafini filtreler).
test('restrictions.isAllowed(): kısıtlama VARSA ve kullanıcı grant listesinde DEĞİLSE reddedilir', async (t) => {
  const queryMock = t.mock.method(db, 'query', async () => ({ rows: [{ id: 7, username: null }] }));
  const allowed = await restrictions.isAllowed('legacy_app', 'GIZLI_APP', {
    username: 'user1',
    role: 'User'
  });
  assert.equal(allowed, false);
  assert.equal(queryMock.mock.callCount(), 1, 'tek JOIN sorgusu yeterli olmali (N+1 degil)');
});

test('restrictions.isAllowed(): kısıtlama VARSA ve kullanıcı grant listesindeyse izinlidir', async (t) => {
  const queryMock = t.mock.method(db, 'query', async () => ({
    rows: [{ id: 7, username: 'user1' }]
  }));
  const allowed = await restrictions.isAllowed('legacy_app', 'GIZLI_APP', {
    username: 'user1',
    role: 'User'
  });
  assert.equal(allowed, true);
  assert.equal(queryMock.mock.callCount(), 1, 'tek JOIN sorgusu yeterli olmali (N+1 degil)');
});

test('restrictions.assertAllowed(): reddedilince 403 fırlatır', async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [{ id: 1, username: null }] })); // kisitlama var, grant yok
  await assert.rejects(
    () => restrictions.assertAllowed('ocp_namespace', 'x', { username: 'u', role: 'User' }),
    (err) => {
      assert.equal(err.status, 403);
      return true;
    }
  );
});

// ── admin.cjs resolveEnvLabel() — EAR son-eki → ortam etiketi ─────────────────

test('admin.resolveEnvLabel(): -T sonekli klasör TEST olarak etiketlenir (EnvanterApps.env sütunundan BAĞIMSIZ)', async () => {
  const suffixRows = [
    { suffix: '-T', env_label: 'TEST' },
    { suffix: '-D', env_label: 'DEV' },
    { suffix: '', env_label: 'PROD' }
  ];
  assert.equal(await admin.resolveEnvLabel('ORCEPPOSDASHBOARD-T.ear', suffixRows), 'TEST');
  assert.equal(await admin.resolveEnvLabel('ORCEPPOSDASHBOARD-D.ear', suffixRows), 'DEV');
  assert.equal(await admin.resolveEnvLabel('ORCEPPOSDASHBOARD.ear', suffixRows), 'PROD');
});

test("admin.resolveEnvLabel(): eşleşen son-ek yoksa PROD'a düşer", async () => {
  const suffixRows = [{ suffix: '', env_label: 'PROD' }];
  assert.equal(await admin.resolveEnvLabel('BILINMEYEN-X.ear', suffixRows), 'PROD');
});

// ── jobs.cjs pollJob() — set_stats/artifacts sozlesmesi, ham stdout parse ETMEZ ──

test("jobs.pollJob(): zaten terminal durumdaki job AWX'e tekrar sorulmaz (cache)", async (t) => {
  const statusMock = t.mock.method(runner, 'getJobStatusOnServer', async () => {
    throw new Error('ÇAĞRILMAMALIYDI');
  });
  const job = { id: 1, status: 'successful', awxServerId: 1, awxJobId: 999 };
  const result = await jobs.pollJob(job);
  assert.equal(result, job);
  assert.equal(statusMock.mock.callCount(), 0);
});

test("jobs.pollJob(): terminal duruma ulaşınca artifacts.logx_result DB'ye yazılır, ham stdout hiç okunmaz", async (t) => {
  t.mock.method(runner, 'getJobStatusOnServer', async () => ({
    status: 'successful',
    artifacts: { logx_result: { overall_status: 'success', hosts: [] } }
  }));
  t.mock.method(db, 'query', async () => ({
    rows: [
      {
        id: 1,
        request_id: 'r1',
        job_type: 'legacy_discovery',
        awx_server_id: 1,
        awx_job_id: 999,
        status: 'successful',
        artifacts_json: JSON.stringify({ overall_status: 'success', hosts: [] }),
        finished_at: new Date().toISOString(),
        error_message: null
      }
    ]
  }));
  const job = { id: 1, status: 'running', awxServerId: 1, awxJobId: 999 };
  const result = await jobs.pollJob(job);
  assert.equal(result.status, 'successful');
  assert.deepEqual(result.artifacts, { overall_status: 'success', hosts: [] });
});

test('jobs.pollJob(): job terminal ama artifacts.logx_result YOKSA hata mesajıyla işaretlenir (sessizce başarılı sayılmaz)', async (t) => {
  t.mock.method(runner, 'getJobStatusOnServer', async () => ({
    status: 'successful',
    artifacts: {}
  }));
  let capturedParams = null;
  // NOT: pollJob ayrica audit.log() cagirir (teknik ayrinti kaydi) ve o da db.query
  // kullanir — bu yuzden YALNIZ job UPDATE sorgusunun parametreleri yakalanir.
  t.mock.method(db, 'query', async (sql, params) => {
    if (/UPDATE logx_v2_jobs/i.test(sql)) {
      capturedParams = params;
      return {
        rows: [{ id: 1, status: 'successful', artifacts_json: null, error_message: params[2] }]
      };
    }
    return { rows: [] };
  });
  const job = { id: 1, status: 'running', awxServerId: 1, awxJobId: 999 };
  const out = await jobs.pollJob(job);
  assert.ok(capturedParams[1] === null, 'artifacts_json null yazılmalı');
  // Kullaniciya giden metin SADE; playbook/set_stats teshisi artik teknik ayrintida.
  assert.match(capturedParams[2], /İş No: 999/, 'kullanıcı mesajı iş numarası taşımalı');
  assert.match(
    out.technicalDetail,
    /set_stats/,
    'teknik ayrıntı playbook yapılandırma sorununa işaret etmeli'
  );
});

// Uretim (2026-12-10, AWX #51515): AWX'teki bayat kopya `logx_result` yayinladi ama arsiv uretemedi;
// "kopya eski" uyarisi yalniz SONUCSUZ iste eklendigi icin kullanici repoda coktan duzeltilmis hatayi gordu.
test('jobs.pollJob(): sonuc VARKEN de bayat kopya uyarisi doner; guncel kopyada doner null', async (t) => {
  const P = 'bmw_portal/logx/ocp/logx_ocp_discover_fetch.yml';
  const guncel = require('../../../ansible/paths.cjs').expectedRevisionFor(P);
  assert.ok(guncel, 'fetch playbook damgali olmali');
  let damga = 'e1d4c9b84c';
  t.mock.method(runner, 'getJobStatusOnServer', async () => ({
    status: 'successful',
    playbook: P,
    artifacts: {
      logx_playbook_revision: damga,
      logx_result: { overall_status: 'failed', staging_error: 'arsiv yok' }
    }
  }));
  t.mock.method(db, 'query', async (sql, params) => ({
    rows: [{ id: 1, status: 'successful', artifacts_json: params[1], error_message: params[2] }]
  }));
  const job = { id: 1, status: 'running', awxServerId: 1, awxJobId: 51515 };
  const eski = await jobs.pollJob(job);
  assert.match(eski.bayatKopyaUyarisi, /AWX'teki playbook kopyası eski \(AWX: e1d4c9b84c/);
  assert.equal(eski.errorMessage, null, 'sonuclu is hata metni tasimaz; uyari ayri alanda');
  damga = guncel;
  assert.equal((await jobs.pollJob(job)).bayatKopyaUyarisi, null, 'guncel kopya suclandi');
});

// ── Kullaniciya gosterilen hata metni: teknik jargon YOK, is no VAR ──────────────
// Son kullanici Ansible/AWX bilmek zorunda degil; teknik ayrinti ayri alanda tasinir.

test('buildUserFacingJobError(): başarısız job — sade metin, iş no ve yöneticiye yönlendirme içerir', () => {
  const msg = jobs.buildUserFacingJobError({ awxJobId: 3203029 }, { status: 'failed' });
  assert.match(msg, /İş No: 3203029/);
  assert.match(msg, /yöneticinize başvurun/i);
  for (const jargon of ['artifacts', 'set_stats', 'playbook', 'inventory', 'AWX']) {
    assert.ok(!msg.includes(jargon), `kullanıcı mesajında teknik terim OLMAMALI: ${jargon}`);
  }
});

test('buildUserFacingJobError(): başarılı ama sonuçsuz job — farklı ama yine sade metin', () => {
  const msg = jobs.buildUserFacingJobError({ awxJobId: 42 }, { status: 'successful' });
  assert.match(msg, /İş No: 42/);
  assert.match(msg, /sonuç alınamadı/i);
  assert.ok(!msg.includes('set_stats'));
});

test('buildTechnicalJobDetail(): yönetici metni teşhis için gereken tüm alanları taşır', () => {
  const detail = jobs.buildTechnicalJobDetail(
    { awxJobId: 999, awxServerId: 2 },
    { status: 'failed', playbook: 'p.yml', inventory: 'inv' },
    { top: [], data: [], ansibleStatsData: [] }
  );
  assert.match(detail, /jobId=999/);
  assert.match(detail, /serverId=2/);
  assert.match(detail, /playbook=p\.yml/);
  assert.match(detail, /set_stats/);
});

// ── downloads.cjs — IDOR-direncli token uretimi ────────────────────────────────

test('downloads.issueDownloadToken(): token crypto-random 256-bit hex (64 karakter), NEWID()/UUID DEĞİL', async (t) => {
  let insertedToken = null;
  t.mock.method(db, 'query', async (_sql, params) => {
    insertedToken = params[0];
    return { rows: [] };
  });
  const { token, expiresInMinutes } = await downloads.issueDownloadToken({
    requestId: 'r1',
    username: 'user1',
    sessionToken: sahteSir('oturum'),
    stagedPath: '/sw/BMW_PORTAL/logs/legacy/x.zip',
    filename: 'x.zip',
    sizeBytes: 100,
    isFallback: false
  });
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(insertedToken, token);
  assert.equal(expiresInMinutes, 15);
});

test("downloads.issueDownloadToken(): iki ardışık çağrı ASLA aynı token'ı üretmez", async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [] }));
  const a = await downloads.issueDownloadToken({
    requestId: 'r1',
    username: 'u',
    sessionToken: sahteSir('oturum'),
    stagedPath: '/x',
    filename: 'x.zip'
  });
  const b = await downloads.issueDownloadToken({
    requestId: 'r1',
    username: 'u',
    sessionToken: sahteSir('oturum'),
    stagedPath: '/x',
    filename: 'x.zip'
  });
  assert.notEqual(a.token, b.token);
});

// ── legacy.cjs searchApps() — DB-down otomatik fallback (kullanici karari §2) ──

test("legacy.searchApps(): Envanter DB erişilemezse son bilinen snapshot'a otomatik düşer", async (t) => {
  const snapshotPath = path.join(__dirname, '..', '..', '..', 'data', 'logx-legacy-snapshot.json');
  const dir = path.dirname(snapshotPath);
  fs.mkdirSync(dir, { recursive: true });
  const hadExisting = fs.existsSync(snapshotPath);
  const backup = hadExisting ? fs.readFileSync(snapshotPath, 'utf-8') : null;
  fs.writeFileSync(
    snapshotPath,
    JSON.stringify({
      apps: ['ORCEPPOSDASHBOARD', 'ORSVCCOMPASS'],
      appHosts: { ORCEPPOSDASHBOARD: ['ORJBOT22'] },
      generatedAt: new Date().toISOString()
    })
  );

  t.mock.method(inventoryDb, 'getPool', async () => {
    throw new Error('MSSQL bağlantısı yok (simüle DB kesintisi).');
  });

  try {
    const result = await legacy.searchApps('COMPASS');
    assert.equal(result.fallbackMode, true);
    assert.deepEqual(result.apps, ['ORSVCCOMPASS']);
  } finally {
    if (hadExisting) {
      fs.writeFileSync(snapshotPath, backup);
    } else {
      fs.rmSync(snapshotPath, { force: true });
    }
  }
});

// ── ocp.cjs — cluster secimi admin verisine karsi dogrulanir ───────────────────

test('ocp.selectClusters(): admin tarafından tanımlanmamış bir cluster reddedilir', async (t) => {
  t.mock.method(admin, 'clusterExists', async () => false);
  const requestRow = { request_id: 'r1' };
  await assert.rejects(
    () => ocp.selectClusters(requestRow, 'dev', 'ark', ['uydurma-cluster']),
    (err) => {
      assert.equal(err.status, 400);
      return true;
    }
  );
});

// Bastion cozumlemesi artik CLUSTER seviyesinde (cluster kolonu > tenant/env yedegi):
// ikisi de yoksa cluster `missing` doner ve istek job launch EDILMEDEN 400 ile reddedilir.
test('ocp.selectClusters(): hicbir jump server cozulemezse job hic launch edilmeden reddedilir', async (t) => {
  t.mock.method(admin, 'clusterExists', async () => true);
  t.mock.method(admin, 'resolveTerminalHosts', async (env, tenant, names) => ({
    hosts: {},
    missing: [...names]
  }));
  const requestRow = { request_id: 'r1' };
  await assert.rejects(
    () => ocp.selectClusters(requestRow, 'dev', 'ark', ['orocptest1']),
    (err) => {
      assert.equal(err.status, 400);
      assert.match(
        err.message,
        /orocptest1/,
        "hangi cluster(lar)in bastion'siz oldugu mesajda gecmeli"
      );
      return true;
    }
  );
});

// ── requests.cjs expireOldRequests() — N+1 UPDATE yerine tek toplu UPDATE ─────

test('requests.expireOldRequests(): 3 suresi dolmus istek icin dosya silme per-row, state UPDATE TEK sorgu', async (t) => {
  const queryMock = t.mock.method(db, 'query', async (sql) => {
    if (/^SELECT/.test(sql)) {
      return {
        rows: [
          { request_id: 'r1', staged_path: '/staging/a.zip' },
          { request_id: 'r2', staged_path: '/staging/b.zip' },
          { request_id: 'r3', staged_path: null }
        ]
      };
    }
    return { rows: [] };
  });
  const deleteCalls = [];
  const count = await requests.expireOldRequests(async (p) => {
    deleteCalls.push(p);
  });

  assert.equal(count, 3);
  assert.deepEqual(
    deleteCalls,
    ['/staging/a.zip', '/staging/b.zip'],
    'yalniz staged_path OLAN satirlar icin silme cagrilir'
  );
  const updateCalls = queryMock.mock.calls.filter((c) => /^UPDATE/.test(c.arguments[0]));
  assert.equal(updateCalls.length, 1, 'state UPDATE TEK sorguda olmali (N+1 degil)');

  // ── KURAL DEGISMEDI, VARSAYIM DEGISTI (2026-09-23) ──────────────────────────
  // Bu bekci eskiden `WHERE expires_at < GETUTCDATE() AND state <> 'expired'`
  // ariyordu — yani UYGULAMA AYRINTISINI (toplu predikat) kilitliyordu, KURALI
  // degil. `SELECT`e tur basina tavan konulunca o predikat SESSIZ BIR VERI
  // KAYBINA donustu: SELECT ilk N'i okur, UPDATE suresi dolmus HEPSINI 'expired'
  // yapar → okunmayan isteklerin staged dosyalari HIC SILINMEDEN yetim kalir ve
  // `state <> 'expired'` artik tutmadigi icin bir daha HIC gorulmezler.
  //
  // Korunan kural AYNI: "N+1 UPDATE degil". Degisen sey, UPDATE'in artik
  // GORULEN satirlari hedeflemesi.
  assert.match(
    updateCalls[0].arguments[0],
    /WHERE request_id IN \(/,
    'UPDATE gorulen satirlari hedeflemiyor — okunmayan isteklerin dosyalari yetim kalir'
  );
  assert.deepEqual(
    updateCalls[0].arguments[1],
    ['r1', 'r2', 'r3'],
    'UPDATE parametreleri SELECT`te gorulen istek kimlikleri olmali'
  );
});

test('requests.expireOldRequests(): hic suresi dolmus istek yoksa UPDATE hic calismaz', async (t) => {
  const queryMock = t.mock.method(db, 'query', async () => ({ rows: [] }));
  const count = await requests.expireOldRequests(async () => {});
  assert.equal(count, 0);
  assert.equal(queryMock.mock.callCount(), 1, 'yalniz SELECT calismali, UPDATE hic tetiklenmemeli');
});

// ── downloads.cjs cleanupExpiredDownloads() — token-hedefli DELETE (TOCTOU fix) ─

test("downloads.cleanupExpiredDownloads(): SELECT ile gorulen token'lar DELETE...IN(...) ile hedeflenir", async (t) => {
  const [birinci, ikinci] = [sahteSir('indirme'), sahteSir('indirme')];
  const queryMock = t.mock.method(db, 'query', async (sql) => {
    if (/^SELECT/.test(sql)) {
      return {
        rows: [
          { token: birinci, staged_path: '/staging/x.zip' },
          { token: ikinci, staged_path: null }
        ]
      };
    }
    return { rowCount: 2 };
  });
  // deleteStagedFile gercek dosya-sistemi cagrisi yapar ama var-olmayan/staging-disi yollar
  // icin sessizce no-op eder (fail-safe) — test icin ayrica mock'lanmasina gerek yok.
  const count = await downloads.cleanupExpiredDownloads();

  assert.equal(count, 2);
  const deleteCall = queryMock.mock.calls.find((c) => /^DELETE/.test(c.arguments[0]));
  assert.ok(deleteCall, 'DELETE sorgusu calismali');
  assert.match(deleteCall.arguments[0], /token IN \(\$1,\$2\)/);
  assert.deepEqual(deleteCall.arguments[1], [birinci, ikinci]);
});

test('downloads.cleanupExpiredDownloads(): hic suresi dolmus indirme yoksa DELETE hic calismaz', async (t) => {
  const queryMock = t.mock.method(db, 'query', async () => ({ rows: [] }));
  const count = await downloads.cleanupExpiredDownloads();
  assert.equal(count, 0);
  assert.equal(queryMock.mock.callCount(), 1);
});

// ── legacy.cjs transfer() — BOS DOSYA KAPISI ───────────────────────────────────
//
// EKRAN BIR SINIR DEGIL. `FileSelectionStep` 0 byte dosyalari `log yok` rozetiyle
// gosterip secimi kapatiyor, ama istemci yolu DOGRUDAN gonderirse anti-TOCTOU
// suzgeci bunu GECIRIR (cift kesif sonucunda gercekten var) ve portal iceriksiz bir
// dosya icin AWX isi acardi. Kapinin sunucuda da olmasi gerekiyor.

test('legacy.transfer(): 0 byte dosya reddedilir, HICBIR job launch edilmez', async (t) => {
  const launchMock = t.mock.method(jobs, 'launchJob', async () => {
    throw new Error('launchJob CAGRILMAMALIYDI');
  });

  const discoveryResult = {
    overall_status: 'success',
    hosts: [
      {
        host: 'ORJBOT22',
        status: 'ok',
        files: [
          { path: '/vhosting8/APP-T.ear/logs/bos.log', size: 0 },
          { path: '/vhosting8/APP-T.ear/logs/dolu.log', size: 1234 }
        ]
      }
    ]
  };
  const requestRow = {
    request_id: 'req-empty',
    discovery_result_json: JSON.stringify(discoveryResult)
  };

  await assert.rejects(
    () =>
      legacy.transfer(requestRow, [
        { host: 'ORJBOT22', path: '/vhosting8/APP-T.ear/logs/bos.log' }
      ]),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.code, 'empty_file');
      return true;
    }
  );
  assert.equal(launchMock.mock.callCount(), 0, 'bos dosyada launchJob asla cagrilmamali');
});

test('legacy.transfer(): boyutu BILINMEYEN dosya engellenmez (eski kesif ciktisi kirilmaz)', async (t) => {
  yedekDizinAyarla(t, YEDEK);
  // `size` alani gelmiyorsa bunu "bos" saymak, calisan bir akisi kirardi: eski kesif
  // sonuclari boyut tasimiyor olabilir. Bilinmeyen boyut GECER.
  let launched = 0;
  t.mock.method(jobs, 'launchJob', async () => {
    launched += 1;
    return { id: 1 };
  });
  t.mock.method(requests, 'updateRequest', async () => {});

  const discoveryResult = {
    overall_status: 'success',
    hosts: [
      { host: 'ORJBOT22', status: 'ok', files: [{ path: '/vhosting/APP.ear/logs/eski.log' }] }
    ]
  };
  const requestRow = {
    request_id: 'req-nosize',
    discovery_result_json: JSON.stringify(discoveryResult)
  };

  await legacy.transfer(requestRow, [
    { host: 'ORJBOT22', path: '/vhosting/APP.ear/logs/eski.log' }
  ]);
  assert.equal(launched, 1, 'boyutu bilinmeyen dosya haksiz yere engellendi');
});
