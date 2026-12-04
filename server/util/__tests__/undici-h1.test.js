// server/util/__tests__/undici-h1.test.js — undici 8 dispatcher'lari HTTP/1.1 ile (server/util/undici-h1.cjs).
//
//   UH1 agent(): gercek undici Agent, allowH2 false; verilen secenekler korunur, allowH2 ezilemez
//   UH2 bekci: sunucu / betik kodunda undici Agent / ProxyAgent YALNIZ bu yardimcidan kurulur
//   UH3 proxyAgent(): gercek ProxyAgent; ic Agent'in secenegi de allowH2 false (tunel icindeki istek)
//   UH4 bekci: `dispatcher` verilen fetch genel fetch OLAMAZ (Node 22 yerlesik fetch'i undici 8 Agent'ini tasimaz)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const undici = require('undici');
const h1 = require('../undici-h1.cjs');

const KOK = path.join(__dirname, '..', '..', '..');
const sembol = (o, ad) => Object.getOwnPropertySymbols(o).find((s) => s.description === ad);

test('UH1 agent(): gercek Agent, HTTP/2 kapali, secenekler korunur', async () => {
  const a = h1.agent({
    connect: { rejectUnauthorized: true },
    keepAliveTimeout: 1234,
    allowH2: true
  });
  try {
    assert.ok(a instanceof undici.Agent);
    const s = a[sembol(a, 'options')];
    assert.equal(s.allowH2, false, 'allowH2 cagiran tarafindan acilamaz');
    assert.equal(s.keepAliveTimeout, 1234);
    assert.deepEqual(h1.HTTP1, { allowH2: false });
    assert.ok(Object.isFrozen(h1.HTTP1));
  } finally {
    await a.close();
  }
});

test('UH2 bekci: undici Agent / ProxyAgent yalniz server/util/undici-h1.cjs icinde kurulur', () => {
  const dosyalar = execFileSync('git', ['ls-files', 'server', 'scripts'], {
    cwd: KOK,
    encoding: 'utf8'
  })
    .split('\n')
    .filter((f) => /\.(c?js|mjs)$/.test(f) && !/__tests__\//.test(f));
  const ihlal = [];
  for (const f of dosyalar) {
    if (f === 'server/util/undici-h1.cjs') {
      continue;
    }
    const metin = fs.readFileSync(path.join(KOK, f), 'utf8');
    if (/\bnew\s+(?:Proxy)?Agent\s*\(/.test(metin)) {
      ihlal.push(f);
    }
  }
  assert.deepEqual(ihlal, [], 'undici dispatcher HTTP/1.1 yardimcisi disinda kuruldu');
  // Bekci kor degil: kural ornegi yakalar.
  assert.ok(/\bnew\s+(?:Proxy)?Agent\s*\(/.test('return new ProxyAgent({ uri })'));
  assert.ok(!/\bnew\s+(?:Proxy)?Agent\s*\(/.test('new https.Agent({ keepAlive: true })'));
});

test('UH3 proxyAgent(): gercek ProxyAgent, ic Agent de HTTP/1.1', async () => {
  const p = h1.proxyAgent({
    uri: 'http://vekil.ornek.invalid:3128',
    requestTls: { servername: 'x' }
  });
  try {
    assert.ok(p instanceof undici.ProxyAgent);
    const ic = p[sembol(p, 'proxy agent')];
    assert.ok(ic instanceof undici.Agent, 'ic Agent bulunamadi');
    assert.equal(ic[sembol(ic, 'options')].allowH2, false);
  } finally {
    await p.close();
  }
});

test('UH4 bekci: dispatcher verilen fetch npm undici fetch (yerlesik fetch degil)', () => {
  const dosyalar = execFileSync('git', ['ls-files', 'server', 'scripts'], {
    cwd: KOK,
    encoding: 'utf8'
  })
    .split('\n')
    .filter((f) => /\.(c?js|mjs)$/.test(f) && !/__tests__\//.test(f));
  const ihlal = [];
  for (const f of dosyalar) {
    const metin = fs.readFileSync(path.join(KOK, f), 'utf8');
    // Nokta ya da harf ile baslamayan `fetch(` = yerlesik genel fetch.
    for (const m of metin.matchAll(/(?<![.\w$])fetch\(/g)) {
      const satirBasi = metin.lastIndexOf('\n', m.index) + 1;
      if (/^\s*(\/\/|\*|\/\*)/.test(metin.slice(satirBasi, m.index))) {
        continue; // yorum satiri
      }
      const parca = metin.slice(m.index, m.index + 600);
      const kapanis = parca.indexOf('\n  });');
      if (/\bdispatcher\b/.test(kapanis > 0 ? parca.slice(0, kapanis) : parca)) {
        ihlal.push(`${f}:${metin.slice(0, m.index).split('\n').length}`);
      }
    }
  }
  assert.deepEqual(ihlal, [], 'undici 8 dispatcher yerlesik fetch e verildi');
  assert.equal(typeof h1.fetch, 'function');
});
