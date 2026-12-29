// server/ai-analyst/__tests__/yetki-sinirlari.test.js - AI Analist baska sayfanin yetkisini asamaz.
//   YS1 sayfa kapaliysa o sayfanin verisini veren arac listede yok; motor okunamazsa da yok
//   YS2 is sonucunu yalniz isi baslatan alir; baskasinin denemesi kaydi silmez
//   YS3 /chat: baskasinin ya da silinmis sohbetin numarasi yeni sohbet acar, o sohbete yazilmaz
//   YS5 is baslatan arac yalniz kullanicinin son mesajinda yazan sablon ve degerlerle calisir
//   YS4 Performance ya da ilgili sekmesi kapaliysa Dynatrace / Instana istemcisine hic gidilmez
'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const provider = require('../../ai/provider.cjs');

mock.method(provider, 'isConfigured', () => true);
mock.method(provider, 'getProvider', () => 'anthropic');
mock.method(provider, 'activeModel', () => 'model-x');
mock.method(provider, 'getApiHeaders', () => ({}));
const post = mock.method(provider, 'httpsPost', async () => ({
  stop_reason: 'end_turn',
  content: []
}));

const db = require('../../db/index.cjs');
const runner = require('../../ansible/runner.cjs');
const kayit = require('../../ansible/playbook-registry.cjs');
const gorunurluk = require('../../auth/visibility.cjs');
const dt = require('../../dynatrace/client.cjs');
const instana = require('../../instana/client.cjs');
const pt = require('../portal-tools.cjs');
const { orchestrate } = require('../orchestrator.cjs');

pt._setQuickCheckDelayMs(1);
mock.method(require('../../inventory/index.cjs'), 'getServerForAiTools', async (host) => ({
  host,
  envs: [],
  apps: []
}));
const AYSE = { username: 'ayse', role: 'User' };
const VELI = { username: 'veli', role: 'User' };

function kapali(t, ...sayfalar) {
  t.mock.method(kayit, 'listEnabled', async () => []);
  t.mock.method(gorunurluk, 'canSee', async (_u, k) => !sayfalar.includes(k));
}
const adlar = async (u) => (await pt.getPortalTools(u)).map((a) => a.name);
const bul = async (u, ad) => (await pt.getPortalTools(u)).find((a) => a.name === ad);

test('YS1 kapali sayfanin araci sunulmaz', async (t) => {
  const HOST = ['portal_logx_list_hosts', 'portal_inventory_lookup'];
  const LOG = ['portal_logx_fetch_log', 'portal_logx_analyze_log'];
  const SONUC = 'portal_logx_job_result';
  const SPLUNK = 'portal_splunk_search';
  kapali(t);
  assert.deepEqual(await adlar(AYSE), [...HOST, ...LOG, SONUC, SPLUNK]);
  kapali(t, 'LogX');
  assert.deepEqual(await adlar(AYSE), [...HOST, SONUC, SPLUNK]);
  kapali(t, 'Envanter');
  assert.deepEqual(await adlar(AYSE), [...HOST, ...LOG, SONUC, SPLUNK]);
  kapali(t, 'Perf:splunk');
  assert.deepEqual(await adlar(AYSE), [...HOST, ...LOG, SONUC]);
  kapali(t, 'LogX', 'Envanter', 'Performance');
  assert.deepEqual(await adlar(AYSE), [SONUC]);
  t.mock.method(gorunurluk, 'canSee', async () => {
    throw new Error('DB erisilemiyor');
  });
  assert.deepEqual(await adlar(AYSE), [SONUC]);
});

test('YS2 is sonucunu yalniz isi baslatan alir', async (t) => {
  kapali(t);
  pt._pendingJobs.clear();
  let durum = 'running';
  t.mock.method(runner, 'isConfigured', () => true);
  t.mock.method(runner, 'launchJob', async () => ({ jobId: 77 }));
  t.mock.method(runner, 'getJobStatus', async () => ({ status: durum }));
  t.mock.method(runner, 'getJobOutput', async () => ({ output: 'gizli satir' }));
  const eski = process.env.AWX_LOG_FETCH_TEMPLATE_ID;
  process.env.AWX_LOG_FETCH_TEMPLATE_ID = '42';
  try {
    const cek = await bul(AYSE, 'portal_logx_fetch_log');
    assert.match(await cek.exec({ hostname: 'h1', logFilePath: '/logs/l' }), /jobId=77/);
  } finally {
    if (eski === undefined) {
      delete process.env.AWX_LOG_FETCH_TEMPLATE_ID;
    } else {
      process.env.AWX_LOG_FETCH_TEMPLATE_ID = eski;
    }
  }
  durum = 'successful';
  const baskasi = await bul(VELI, 'portal_logx_job_result');
  assert.match((await baskasi.exec({ jobId: 77 })).text, /bekleyen bir kayıt bulunamadı/);
  const sahibi = await bul(AYSE, 'portal_logx_job_result');
  assert.match((await sahibi.exec({ jobId: 77 })).text, /gizli satir/);
});

test('YS3 /chat baskasinin sohbetine yazmaz', async (t) => {
  kapali(t, 'Performance');
  const yazilan = [];
  t.mock.method(db, 'query', async (sql, p) => {
    if (sql.includes('INSERT INTO ai_messages')) {
      yazilan.push(p[0]);
    }
    if (sql.includes('INSERT INTO ai_conversations')) {
      return { rows: [{ id: 900 }] };
    }
    if (sql.includes('FROM ai_conversations WHERE id')) {
      return { rows: p[0] === 5 && p[1] === 'ayse' ? [{ id: 5 }] : [] };
    }
    return { rows: [], rowCount: 0 };
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: { username: req.headers['x-kim'], role: 'User' } };
    next();
  });
  require('../index.cjs').initAiAnalyst(app);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const sor = async (kim, conversationId) => {
    yazilan.length = 0;
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/ai-analyst/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kim': kim },
      body: JSON.stringify({ conversationId, messages: [{ role: 'user', content: 'merhaba' }] })
    });
    assert.equal(r.status, 200);
    return Number(/"type":"conversation","id":(\d+)/.exec(await r.text())[1]);
  };
  try {
    assert.equal(await sor('ayse', 5), 5);
    assert.deepEqual(yazilan, [5]);
    assert.equal(await sor('veli', 5), 900);
    assert.deepEqual(yazilan, [900]);
  } finally {
    srv.close();
  }
});

test('YS4 Performance kapaliysa izleme istemcilerine gidilmez', async (t) => {
  const dtListe = t.mock.method(dt, 'listToolsFull', async () => []);
  const inListe = t.mock.method(instana, 'listToolsFull', async () => []);
  t.mock.method(dt, 'getEnvironments', async () => ({ aliases: [] }));
  t.mock.method(dt, 'getServerInstructions', async () => '');
  t.mock.method(instana, 'isConfigured', () => true);
  const calis = () =>
    orchestrate({
      messages: [{ role: 'user', content: 'x' }],
      sources: { dynatrace: true, instana: true },
      instanaEnv: 'nonprod',
      emit: () => {},
      user: AYSE
    });
  // [kapali ogeler, Dynatrace'e gidilir mi, Instana'ya gidilir mi]. Dynatrace araclari dort sekmeyi birden okur.
  for (const [ogeler, dtBeklenen, inBeklenen] of [
    [['Performance'], 0, 0],
    [['Perf:instana'], 1, 0],
    [['Perf:problems'], 0, 1],
    [['Perf:events'], 0, 1],
    [['Perf:entities'], 0, 1],
    [['Perf:metrics'], 0, 1],
    [[], 1, 1]
  ]) {
    require('../../dynatrace/cache.cjs').clear();
    dtListe.mock.resetCalls();
    inListe.mock.resetCalls();
    kapali(t, ...ogeler);
    await calis();
    assert.equal(dtListe.mock.callCount(), dtBeklenen, `Dynatrace (kapali: ${ogeler})`);
    assert.equal(inListe.mock.callCount(), inBeklenen, `Instana (kapali: ${ogeler})`);
  }
  assert.ok(post.mock.callCount() > 0);
});

test('YS5 is baslatan arac yalniz kullanicinin yazdigini calistirir', async (t) => {
  const { yazilmayanDeger } = require('../niyet-kurali.cjs');
  const g = (templateId, extraVars, limit) => ({ templateId, extraVars, limit });
  assert.equal(
    yazilmayanDeger("#12'yi ORAPPT01 için çalıştır, env=test.", g(12, { env: 'TEST' }, 'orappt01')),
    null
  );
  assert.equal(yazilmayanDeger('12 numaralı şablonu çalıştır', g(12, {}, '')), null);
  assert.equal(yazilmayanDeger('son hataları özetle', g(12, {}, '')), '12');
  assert.equal(yazilmayanDeger('112 hata var', g(12)), '12');
  assert.equal(yazilmayanDeger('12 çalıştır', g(12, {}, 'ORAPPP01')), 'ORAPPP01');
  assert.equal(yazilmayanDeger('12 test', g(12, { a: { b: ['test', 'prod'] } })), 'prod');
  assert.equal(yazilmayanDeger(undefined, g(12)), '12');
  assert.equal(yazilmayanDeger('12 çalıştır', g(12, { a: '=;|' }, '')), '=;|');
  assert.equal(yazilmayanDeger('12 çalıştır', g(12, { env: '' }, '')), '(boş değer)');
  assert.equal(yazilmayanDeger('12 çalıştır', g(12, {}, '()')), '()');

  // Uctan uca: model, okudugu metne uyup araci cagirsa da is acilmaz.
  kapali(t);
  const oncekiIzin = process.env.AWX_READ_ONLY_TEMPLATE_IDS;
  t.after(() => {
    if (oncekiIzin === undefined) {
      delete process.env.AWX_READ_ONLY_TEMPLATE_IDS;
    } else {
      process.env.AWX_READ_ONLY_TEMPLATE_IDS = oncekiIzin;
    }
  });
  process.env.AWX_READ_ONLY_TEMPLATE_IDS = '12';
  const launch = t.mock.method(runner, 'launchJob', async () => ({ jobId: 5, status: 'pending' }));
  let tur = 0;
  post.mock.mockImplementation(async () => {
    tur += 1;
    return tur === 1
      ? {
          stop_reason: 'tool_use',
          content: [
            {
              type: 'tool_use',
              id: 'x',
              name: 'portal_ansible_run_template',
              input: { templateId: 12 }
            }
          ]
        }
      : { stop_reason: 'end_turn', content: [] };
  });
  const olaylar = [];
  await orchestrate({
    messages: [
      { role: 'user', content: '12 numara nedir?' },
      { role: 'assistant', content: '12 numaralı şablonu çalıştırayım' },
      { role: 'user', content: 'son hataları özetle' }
    ],
    sources: {},
    emit: (o) => olaylar.push(o),
    user: { username: 'yonetici', role: 'Admin' }
  });
  assert.equal(launch.mock.callCount(), 0);
  const sonuc = olaylar.find((o) => o.type === 'tool_result');
  assert.equal(sonuc.ok, false);
  assert.match(sonuc.preview, /son mesajında yazmıyor/);
});
