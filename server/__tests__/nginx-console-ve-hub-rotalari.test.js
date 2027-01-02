'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');

let acilanIs = 0;

function setMockModule(relFromThisFile, exportsObj, backups) {
  const abs = require.resolve(relFromThisFile);
  if (!backups.has(abs)) {
    backups.set(abs, require.cache[abs] || null);
  }
  require.cache[abs] = { id: abs, filename: abs, loaded: true, exports: exportsObj };
  return abs;
}

function restoreModules(backups, targetRels = []) {
  for (const rel of targetRels) {
    try {
      delete require.cache[require.resolve(rel)];
    } catch {
      /* ignore */
    }
  }
  for (const [abs, prev] of backups.entries()) {
    if (prev) {
      require.cache[abs] = prev;
    } else {
      delete require.cache[abs];
    }
  }
}

test('server/nginx-console/index: HTTP endpoints /hosts, /tree, /file, /compare, /certs, /ratelimit, /drift, /orphans, /refresh, /push, /history, /changes, /blob, /job-status', async (t) => {
  const backups = new Map();
  const origEnv = { ...process.env };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ngxhub-'));
  const rawPath = path.join(tmpDir, 'raw');
  fs.mkdirSync(rawPath, { recursive: true });

  const conf1 = 'server { listen 80; }\n';
  const sha1 = crypto.createHash('sha256').update(conf1).digest('hex');
  const conf2 = 'server { listen 8080; }\n';
  const sha2 = crypto.createHash('sha256').update(conf2).digest('hex');
  const unusedConf = '# unused\n';
  const shaUnused = crypto.createHash('sha256').update(unusedConf).digest('hex');

  const mkDump = (host, mainContent, mainSha, extraUnused = false) =>
    [
      `@@HOST ${host}`,
      '@@TIME 2026-11-10T10:00:00Z',
      '@@PREFIX /usr/nginx',
      '@@NGINX_T ok',
      'nginx: configuration file /usr/nginx/conf/nginx.conf test is successful',
      '@@END',
      '@@LOADED',
      '/usr/nginx/conf/nginx.conf',
      ...(!extraUnused ? [`/usr/nginx/conf.d/${host}-local.conf`] : []),
      '@@END',
      '@@TREE',
      `${mainContent.length}\t2026-11-10T10:00:00Z\t${mainSha}\twww\t/usr/nginx/conf/nginx.conf`,
      ...(extraUnused
        ? [
            `${unusedConf.length}\t2026-11-10T10:00:00Z\t${shaUnused}\twww\t/usr/nginx/conf.d/unused.conf`
          ]
        : [
            `${unusedConf.length}\t2026-11-10T10:00:00Z\t${shaUnused}\twww\t/usr/nginx/conf.d/${host}-local.conf`
          ]),
      '@@END',
      `@@FILE /usr/nginx/conf/nginx.conf ${mainSha} ${mainContent.length}`,
      mainContent.trimEnd(),
      '@@END',
      ...(extraUnused
        ? [
            `@@FILE /usr/nginx/conf.d/unused.conf ${shaUnused} ${unusedConf.length}`,
            unusedConf.trimEnd(),
            '@@END'
          ]
        : [
            `@@FILE /usr/nginx/conf.d/${host}-local.conf ${shaUnused} ${unusedConf.length}`,
            unusedConf.trimEnd(),
            '@@END'
          ]),
      '@@CERT /usr/nginx/ssl/site.crt',
      'exists=1',
      'notAfter=Nov 10 10:00:00 2027 GMT',
      'subject=CN=site.example.internal',
      '@@END'
    ].join('\n');

  fs.writeFileSync(path.join(rawPath, 'WEB01.txt'), mkDump('WEB01', conf1, sha1, true), 'utf8');
  fs.writeFileSync(path.join(rawPath, 'WEB02.txt'), mkDump('WEB02', conf2, sha2, false), 'utf8');
  process.env.NGINX_CONSOLE_DIR = tmpDir;

  setMockModule(
    '../auth/index.cjs',
    {
      requireAuth: (req, _res, next) => {
        req.session = {
          user: {
            username: req.headers['x-user'] || 'alice',
            role: req.headers['x-role'] || 'Admin'
          }
        };
        next();
      },
      requireAdmin: (req, res, next) =>
        req.headers['x-role'] === 'User' ? res.status(403).json({ ok: false }) : next()
    },
    backups
  );
  setMockModule(
    '../auth/visibility.cjs',
    {
      requireVisiblePrefix: () => (_req, _res, next) => next(),
      requireVisible: () => (_req, _res, next) => next()
    },
    backups
  );
  setMockModule(
    '../audit/nginx-host-labels.cjs',
    {
      etiketHaritasi: async () => ({ m: new Map(), hata: null }),
      etiketleriUygula: (row) => row,
      degisinceHaberVer: () => {}
    },
    backups
  );
  // OpenShift envanteri (Konfigurasyon agacindaki proxy uygulamalari).
  let ocpOku = async (metin) => {
    throw new Error(`beklenmeyen sorgu: ${metin}`);
  };
  setMockModule(
    '../inventory/mssql.cjs',
    {
      query: async (sqlText) => {
        if (/dbo\.(BMW_Openshift_Route|Openshift)_Inventory/.test(sqlText)) {
          return ocpOku(sqlText);
        }
        if (sqlText.includes('dbo.nginx_inventory')) {
          return {
            recordset: [
              {
                hostname: 'WEB01',
                env: 'prod',
                location: 'IST',
                service: 'Portal',
                services: 'Portal',
                nginx_version: '1.24',
                nginx_prefix: '/usr/nginx',
                config_count: 2,
                ip: '198.51.100.10'
              },
              {
                hostname: 'WEB02',
                env: 'prod',
                location: 'IST',
                service: 'Portal',
                services: 'Portal',
                nginx_version: '1.24',
                nginx_prefix: '/usr/nginx',
                config_count: 2,
                ip: '198.51.100.11'
              }
            ]
          };
        }
        if (sqlText.includes('FROM dbo.Inventory') || sqlText.includes('Inventory')) {
          return {
            recordset: [
              {
                host: 'WEB01',
                env: 'prod',
                location: 'IST',
                site: 'dc1',
                cpu: 4,
                memory_gb: 16,
                os: 'RHEL',
                service: 'Portal',
                nginx_version: '1.24',
                prefix: '/usr/nginx',
                config_count: 2,
                ip: '198.51.100.10'
              }
            ]
          };
        }
        return { recordset: [] };
      },
      sql: { NVarChar: () => 'nvarchar' }
    },
    backups
  );
  setMockModule(
    '../db/index.cjs',
    {
      query: async () => ({ rows: [] })
    },
    backups
  );
  setMockModule('../audit/index.cjs', { auditPortal: () => {} }, backups);
  setMockModule(
    '../nginx-console/eski-sunucu.cjs',
    {
      suzgec: async () => ({
        ayir: (rows) => rows,
        bilgi: () => ({ sayi: 0, hostlar: [], gun: 14 })
      }),
      adaylar: async () => ({ adaylar: [], gun: 14 }),
      temizle: async () => ({ hosts: [], toplamSatir: 0, butceDoldu: false, kalanVar: false })
    },
    backups
  );
  setMockModule(
    '../nginx-console/ratelimit.cjs',
    {
      loadRateLimits: async () => ({
        ok: true,
        hosts: [{ host: 'WEB01', env: 'prod', zones: [{ name: 'api', rate: '10r/s' }] }],
        summary: { hostCount: 1 },
        availableDates: ['2026-11-10'],
        scanDate: '2026-11-10'
      }),
      toCsv: () => '\ufeffhost;zone\r\nWEB01;api\r\n'
    },
    backups
  );
  setMockModule(
    '../ansible/playbook-registry.cjs',
    {
      getByKey: async (k) => ({ key: k, enabled: true, awxServerId: 0 }),
      getEffectiveTemplateId: () => 501
    },
    backups
  );
  setMockModule(
    '../ansible/template-preflight.cjs',
    {
      assertTemplateAcceptsExtraVars: async () => {}
    },
    backups
  );
  setMockModule(
    '../ansible/runner.cjs',
    {
      launchJobOnServer: async () => {
        acilanIs += 1;
        return { jobId: 8801, status: 'pending' };
      },
      getJobStatusOnServer: async () => ({
        status: 'successful',
        artifacts: { nginx_console_push_result: { ok: true, changed: true } }
      }),
      getJobOutputOnServer: async () => ({ output: 'OK' })
    },
    backups
  );

  delete require.cache[require.resolve('../nginx-console/history.cjs')];
  delete require.cache[require.resolve('../nginx-console/index.cjs')];
  const { initNginxConsole, _proxyUygulamalari } = require('../nginx-console/index.cjs');

  const app = express();
  initNginxConsole(app);
  const srv = http.createServer(app);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    srv.closeAllConnections?.();
    srv.close();
    process.env = origEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    restoreModules(backups, ['../nginx-console/index.cjs', '../nginx-console/history.cjs']);
  });
  const base = `http://127.0.0.1:${srv.address().port}`;

  // Admin gate vs non-admin readonly gate
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/refresh`, {
        method: 'POST',
        headers: { 'x-role': 'User', 'content-type': 'application/json' },
        body: JSON.stringify({ hosts: ['WEB01'] })
      })
    ).status,
    403
  );
  assert.equal(
    (await fetch(`${base}/api/nginx-console/hosts`, { headers: { 'x-role': 'User' } })).status,
    200
  );
  const hostsRes = await (await fetch(`${base}/api/nginx-console/hosts`)).json();
  assert.equal(hostsRes.ok, true);
  assert.equal(hostsRes.hosts.length, 2);

  // Tree, file, compare, certs, ratelimit, ratelimit.csv, drift, orphans
  const treeRes = await (await fetch(`${base}/api/nginx-console/tree/WEB01`)).json();
  assert.equal(treeRes.fileCount, 2);
  assert.ok(treeRes.tree && typeof treeRes.tree === 'object');
  assert.equal(
    (
      await (
        await fetch(`${base}/api/nginx-console/file/WEB01?path=/usr/nginx/conf/nginx.conf`)
      ).json()
    ).sha256,
    sha1
  );
  assert.equal(
    (
      await (
        await fetch(`${base}/api/nginx-console/compare?path=/usr/nginx/conf/nginx.conf`)
      ).json()
    ).variants,
    2
  );
  const fullCerts = await (await fetch(`${base}/api/nginx-console/certs`)).json();
  assert.equal(fullCerts.certs.length, 2);
  const pagedCerts = await (
    await fetch(`${base}/api/nginx-console/certs?limit=1&offset=0&sort=daysLeft`)
  ).json();
  assert.equal(pagedCerts.certs.length, 1);
  assert.equal(pagedCerts.totalCerts, 2);
  assert.equal(pagedCerts.hasMore, true);
  assert.equal(pagedCerts.summary.total, 2);
  assert.equal((await (await fetch(`${base}/api/nginx-console/ratelimit`)).json()).hosts.length, 1);
  const csvRes = await fetch(`${base}/api/nginx-console/ratelimit.csv`);
  assert.equal(csvRes.status, 200);
  assert.match(await csvRes.text(), /WEB01;api/);
  const fullDrift = await (await fetch(`${base}/api/nginx-console/drift`)).json();
  assert.equal(fullDrift.ok, true);
  assert.ok(fullDrift.totalGroups >= 1);
  assert.equal(
    fullDrift.groups[0].files.some((f) => f.status === 'local'),
    true
  );
  const filteredDrift = await (
    await fetch(`${base}/api/nginx-console/drift?includeLocal=0&limit=1&offset=0`)
  ).json();
  assert.equal(filteredDrift.ok, true);
  assert.ok(filteredDrift.totalGroups >= 1);
  assert.ok(filteredDrift.groups.length <= 1);
  assert.ok(filteredDrift.groups[0].counts.local >= 1);
  for (const g of filteredDrift.groups) {
    assert.equal(
      (g.files || []).some((f) => f.status === 'local'),
      false
    );
  }
  const orp = await (await fetch(`${base}/api/nginx-console/orphans`)).json();
  assert.equal(orp.ok, true);
  assert.equal(orp.summary.unloaded, 1);

  // Refresh & orphans cleanup (validation + launch)
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({})
      })
    ).status,
    400
  );
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hosts: ['WEB01'] })
      })
    ).status,
    200
  );
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/orphans/cleanup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ host: 'WEB01', mode: 'plan', paths: ['/etc/passwd'] })
      })
    ).status,
    400
  );
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/orphans/cleanup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          host: 'WEB01',
          mode: 'plan',
          paths: ['/usr/nginx/conf/nginx.conf']
        })
      })
    ).status,
    409
  );
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/orphans/cleanup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          host: 'WEB01',
          mode: 'plan',
          paths: ['/usr/nginx/conf.d/unused.conf']
        })
      })
    ).status,
    200
  );

  // Push (validation + conflict + valid + blob)
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/push`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hosts: ['WEB01'], path: '/etc/shadow', content: 'x' })
      })
    ).status,
    400
  );
  assert.equal(
    (
      await fetch(`${base}/api/nginx-console/push`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          hosts: ['WEB01'],
          path: '/usr/nginx/conf/nginx.conf',
          content: 'server { listen 8081; }',
          expectedSha: { WEB01: '0000' }
        })
      })
    ).status,
    409
  );
  // Icerik saklanamiyorsa (disk dolu) is HIC acilmaz; acildiktan sonra "baslatilamadi" denmez.
  const oncekiIs = acilanIs;
  const disk = t.mock.method(fs, 'writeFileSync', () => {
    throw new Error('disk dolu');
  });
  const diskDolu = await fetch(`${base}/api/nginx-console/push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      hosts: ['WEB01'],
      path: '/usr/nginx/conf/nginx.conf',
      content: 'server { listen 8082; }\n',
      expectedSha: { WEB01: sha1 }
    })
  });
  disk.mock.restore();
  assert.equal(diskDolu.status, 500);
  assert.equal((await diskDolu.json()).message, 'disk dolu');
  assert.equal(acilanIs, oncekiIs);
  const pushOk = await (
    await fetch(`${base}/api/nginx-console/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        hosts: ['WEB01'],
        path: '/usr/nginx/conf/nginx.conf',
        content: 'server { listen 8081; }\n',
        expectedSha: { WEB01: sha1 }
      })
    })
  ).json();
  assert.equal(pushOk.ok, true);
  assert.equal(acilanIs, oncekiIs + 1);

  // History, changes, blob, eski-sunucular, job-status
  assert.equal(
    (await fetch(`${base}/api/nginx-console/history/WEB01?path=/usr/nginx/conf/nginx.conf`)).status,
    200
  );
  assert.equal((await fetch(`${base}/api/nginx-console/changes`)).status, 200);
  assert.equal((await fetch(`${base}/api/nginx-console/blob/${pushOk.newSha256}`)).status, 200);
  assert.equal((await fetch(`${base}/api/nginx-console/eski-sunucular`)).status, 200);
  assert.equal(
    (await (await fetch(`${base}/api/nginx-console/job-status/0/8801`)).json()).result.changed,
    true
  );

  // Konfigurasyon > sunucu > namespace > uygulama: agac ucu uygulamanin conf dosyalarini da verir.
  const vhost = '/usr/nginx/conf.d/PORTAL-PROD.conf';
  const uygConf = '/usr/nginx/conf.d/application-confs/portal-uyg-ns-prod.conf';
  const spaDokum = (app, { ek = '', host = 'SPA01', yuklu = [vhost] } = {}) => {
    const dosyalar = [
      [vhost, `server { location /uyg/ { include ${uygConf}; } ${ek} }`],
      [uygConf, `alias /usr/nginx/applications/ns-prod/${app}/;`]
    ];
    return [
      `@@HOST ${host}`,
      '@@TIME 2026-11-10T10:00:00Z',
      '@@PREFIX /usr/nginx',
      '@@NGINX_T ok',
      '@@END',
      '@@LOADED',
      ...yuklu,
      '@@END',
      '@@TREE',
      ...dosyalar.map(([yol, m]) => `${m.length}\t2026-11-10T10:00:00Z\t${sha1}\twww\t${yol}`),
      '@@END',
      ...dosyalar.flatMap(([yol, m]) => [`@@FILE ${yol} ${sha1} ${m.length}`, m, '@@END'])
    ].join('\n');
  };
  const spaYol = path.join(rawPath, 'SPA01.txt');
  const agac = async (host) => (await fetch(`${base}/api/nginx-console/tree/${host}`)).json();
  fs.writeFileSync(spaYol, spaDokum('uyg'), 'utf8');
  const spa = await agac('spa01');
  assert.deepEqual(spa.uygulamalar, { 'ns-prod/uyg': [uygConf, vhost] });
  assert.equal(spa.uygulamaHata, null);
  const spaConfd = spa.tree.dirs[0];
  assert.equal(spaConfd.files[0].yuklenmiyor, undefined);
  assert.equal(spaConfd.dirs[0].files[0].yuklenmiyor, true, "nginx -T'nin yuklemedigi conf");
  // Uygulamasi olmayan sunucu: olculmus bos.
  assert.deepEqual((await agac('WEB01')).uygulamalar, {});
  // Yenilenen dokum: eski uygulama kalmaz.
  fs.writeFileSync(spaYol, spaDokum('yeni'), 'utf8');
  fs.utimesSync(spaYol, new Date(), new Date(Date.now() + 5000));
  assert.deepEqual(Object.keys((await agac('SPA01')).uygulamalar), ['ns-prod/yeni']);
  // Tavani asan dokum: agac ozetten, uygulamalar yalniz yuklenen dosyalardan; istenen dosya acilir.
  const dolgu = `${'x'.repeat(4095)}\n`.repeat(6200);
  let saniye = 5;
  const buyukAgac = (yuklu, son = '') => {
    saniye += 5;
    fs.writeFileSync(spaYol, `${spaDokum('uyg', { yuklu })}\n${dolgu}${son}`, 'utf8');
    fs.utimesSync(spaYol, new Date(), new Date(Date.now() + saniye * 1000));
    return agac('SPA01');
  };
  const buyuk = await buyukAgac([vhost, uygConf]);
  assert.deepEqual([buyuk.fileCount, buyuk.buyukDokum, spa.buyukDokum], [2, true, false]);
  assert.deepEqual(buyuk.uygulamalar, { 'ns-prod/uyg': [uygConf, vhost] });
  assert.equal(buyuk.proxyHata, null, 'aranacak hedef yok: envanter sorulmaz');
  // Yuklenen listesi yok ya da yuklenenler de tavani asiyor: "yok" degil okunamadi.
  const dev = `@@FILE ${vhost} ${sha1} ${25 * 1024 * 1024}\nx\n@@END\n`;
  for (const okunamayan of [await buyukAgac([]), await buyukAgac([vhost, uygConf], dev)]) {
    assert.equal(okunamayan.fileCount, 2);
    assert.equal(okunamayan.uygulamalar, null);
    assert.match(okunamayan.uygulamaHata, /çok büyük/);
  }
  // Istenen dosya yine acilir: otekiler okunmaz, tavana sayilmaz.
  const ac = await fetch(
    `${base}/api/nginx-console/file/SPA01?path=${encodeURIComponent(uygConf)}`
  );
  assert.equal((await ac.json()).content, 'alias /usr/nginx/applications/ns-prod/uyg/;');

  // proxy_pass ile giden uygulamalar ayni gorunumde; "-prod" eki yalniz PROD sunucuda denenir.
  const proxyler =
    'location /k/ { proxy_pass https://kart-ns/; } location /e/ { proxy_pass https://eski.invalid/; }' +
    ' location /u/ { proxy_pass https://uyg-ns-prod.apps.ornek.invalid/; }';
  for (const host of ['ORNGXP09', 'ORNGXT09']) {
    fs.writeFileSync(
      path.join(rawPath, `${host}.txt`),
      spaDokum('uyg', { ek: proxyler, host }),
      'utf8'
    );
  }
  ocpOku = async (metin) => ({
    recordset: metin.includes('Route')
      ? [
          { route_address: 'kart-ns-prod.apps.ornek.invalid', namespace_name: 'ns-prod' },
          { route_address: 'uyg-ns-prod.apps.ornek.invalid', namespace_name: 'ns-prod' }
        ]
      : []
  });
  const prod = await agac('ORNGXP09');
  assert.deepEqual(prod.uygulamalar, {
    'ns-prod/kart': [vhost],
    'ns-prod/uyg': [uygConf, vhost]
  });
  assert.deepEqual(prod.proxyler, {
    'ns-prod/kart': { hedefler: ['kart-ns'], ekli: true },
    'ns-prod/uyg': { hedefler: ['uyg-ns-prod.apps.ornek.invalid'], ekli: false }
  });
  assert.deepEqual(prod.baglanamayan, [{ hedef: 'eski.invalid', belirsiz: [], dosyalar: [vhost] }]);
  assert.equal(prod.proxyHata, null);
  const test1 = await agac('ORNGXT09');
  assert.deepEqual(Object.keys(test1.uygulamalar), ['ns-prod/uyg']);
  assert.deepEqual(
    test1.baglanamayan.map((x) => x.hedef),
    ['eski.invalid', 'kart-ns']
  );
  // Envanter okunamadi: agac ve SPA'lar gelir, sebep yazilir, hedefler "baglanamadi" sayilmaz.
  ocpOku = async () => {
    throw new Error('envanter düştü');
  };
  const dusen = await agac('ORNGXP09');
  assert.deepEqual(dusen.uygulamalar, { 'ns-prod/uyg': [uygConf, vhost] });
  assert.equal(dusen.proxyHata, 'envanter düştü');
  assert.deepEqual([dusen.proxyler, dusen.baglanamayan], [{}, []]);
  assert.equal(dusen.fileCount, 2);
  // Yanit vermeyen envanter agaci bekletmez.
  ocpOku = () => new Promise(() => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bekleyen = _proxyUygulamalari('ORNGXP09', [
    { hedef: 'kart-ns', adaylar: [['kart-ns']], dosyalar: [vhost] }
  ]);
  t.mock.timers.tick(8000);
  assert.equal((await bekleyen).hata, 'OpenShift envanteri: 8 sn içinde yanıt gelmedi');
});
