// server/__tests__/gorunurluk-yok.test.js — gorunurluk motoru yuklenemezse sayfa uclari KAPALI (O1, 2026-12-04).
//   GY1 yardimci: 503 + acik ileti, gunluge modul adi ve hata bir kez yazilir
//   GY2 Telnet (app.use kapisi): motor yuklenemezse uclar 503, rota govdesi hic calismaz
//   GY3 Linkler (router.use kapisi): okuma ve yazma uclari 503 (SPA Raporu modulu 2026-12-04'te kalkti)
//   GY4 bekci: `try` icinde visibility.cjs yukleyen her yerin catch'i ya kapali kapi kurar ya da gerekceli
//       kapali-tasarim listesinde; `return true` / bos catch (fail-open) yok
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const express = require('express');

const KOK = path.join(__dirname, '..', '..');
const GORUNURLUK = require.resolve('../auth/visibility.cjs');

/** require.cache'e yer tutucu: require edilince hata firlatir (motor yuklenemedi). */
function motoruBoz(yedek) {
  if (!yedek.has(GORUNURLUK)) {
    yedek.set(GORUNURLUK, require.cache[GORUNURLUK] || null);
  }
  require.cache[GORUNURLUK] = {
    id: GORUNURLUK,
    filename: GORUNURLUK,
    loaded: true,
    get exports() {
      throw new Error('deneme: gorunurluk motoru yuklenemedi');
    }
  };
}

function sahte(rel, exportsObj, yedek) {
  const abs = require.resolve(rel);
  if (!yedek.has(abs)) {
    yedek.set(abs, require.cache[abs] || null);
  }
  require.cache[abs] = { id: abs, filename: abs, loaded: true, exports: exportsObj };
}

function geriYukle(yedek, moduller) {
  for (const rel of moduller) {
    delete require.cache[require.resolve(rel)];
  }
  for (const [abs, onceki] of yedek.entries()) {
    if (onceki) {
      require.cache[abs] = onceki;
    } else {
      delete require.cache[abs];
    }
  }
}

const AUTH = {
  requireAuth: (req, _res, next) => {
    req.session = { user: { username: 'deneme', role: 'user' } };
    next();
  },
  requireAdmin: (_req, res) => res.status(403).json({ ok: false }),
  getRequestUser: (req) => req.session?.user || null
};

async function sunucu(t, kur) {
  const app = express();
  app.use(express.json());
  kur(app);
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => {
    srv.closeAllConnections?.();
    srv.close();
  });
  return `http://127.0.0.1:${srv.address().port}`;
}

function sessizHata(t) {
  const satirlar = [];
  const eski = console.error;
  console.error = (...a) => satirlar.push(a.join(' '));
  t.after(() => {
    console.error = eski;
  });
  return satirlar;
}

test('GY1 yardimci: 503, acik ileti, gunluge bir kez', async (t) => {
  const satirlar = sessizHata(t);
  const { gorunurlukYok } = require('../auth/gorunurluk-yok.cjs');
  const kapi = gorunurlukYok('Deneme Sayfasi', new Error('motor patladi'));
  assert.equal(satirlar.length, 1);
  assert.match(satirlar[0], /Deneme Sayfasi/);
  assert.match(satirlar[0], /motor patladi/);
  const base = await sunucu(t, (app) => {
    app.use('/api/deneme', kapi);
    app.get('/api/deneme/x', (_req, res) => res.json({ ok: true, sizdi: true }));
  });
  const r = await fetch(`${base}/api/deneme/x`);
  assert.equal(r.status, 503);
  const g = await r.json();
  assert.equal(g.ok, false);
  assert.match(g.message, /Deneme Sayfasi/);
  assert.equal(g.sizdi, undefined, 'rota govdesi calisti');
});

test('GY2 Telnet: gorunurluk motoru yuklenemezse uclar 503', async (t) => {
  sessizHata(t);
  const yedek = new Map();
  motoruBoz(yedek);
  sahte('../auth/index.cjs', AUTH, yedek);
  sahte('../audit/index.cjs', { auditPortal: () => {} }, yedek);
  t.after(() => geriYukle(yedek, ['../telnet/index.cjs']));
  delete require.cache[require.resolve('../telnet/index.cjs')];
  const { initTelnet } = require('../telnet/index.cjs');
  const base = await sunucu(t, (app) => initTelnet(app));
  for (const yol of [
    '/api/telnet/apps?search=x',
    '/api/telnet/hosts?app=x',
    '/api/telnet/clusters'
  ]) {
    assert.equal((await fetch(base + yol)).status, 503, yol);
  }
});

test('GY3 Linkler (router.use kapisi): okuma ve yazma uclari 503', async (t) => {
  sessizHata(t);
  const yedek = new Map();
  motoruBoz(yedek);
  sahte('../auth/index.cjs', AUTH, yedek);
  t.after(() => geriYukle(yedek, ['../links/index.cjs']));
  delete require.cache[require.resolve('../links/index.cjs')];
  const { initLinks } = require('../links/index.cjs');
  const base = await sunucu(t, (app) => initLinks(app));
  assert.equal((await fetch(`${base}/api/links/`)).status, 503);
  const yaz = await fetch(`${base}/api/links/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'x', url: 'https://ornek.invalid' })
  });
  assert.equal(yaz.status, 503);
});

// Kapali tasarim (motor yoksa zaten reddeder) ya da kapsam disi: dosya + o satirdaki kullanim + gerekce.
// Muafiyet SATIRA baglidir (ayni dosyadaki baska bir kapi muaf olmaz); liste buyuyemez.
const KAPALI_TASARIM = [
  {
    dosya: 'server/nginx-console/index.cjs',
    satir: /requireVisiblePrefix, requireVisible/,
    neden: 'adminOkumaKapisi hazir(): motor kurulmadiysa Admin olmayan gecemez'
  },
  {
    dosya: 'server/nginx-cis/index.cjs',
    satir: /requireVisiblePrefix, requireVisible/,
    neden: 'hazir() false kalir; Admin olmayan hicbir uca gecemez'
  },
  {
    dosya: 'server/nginx-loadtest/index.cjs',
    satir: /const gor = /,
    neden: 'hazir() false kalir; Admin olmayan hicbir uca gecemez'
  },
  {
    dosya: 'server/logx/v2/index.cjs',
    satir: /explainVisibility/,
    neden: 'yalniz tani metni uretir (izin vermez); hata adim olarak yazilir'
  },
  {
    dosya: 'server/opsx/index.cjs',
    satir: /requireVisiblePrefix/,
    neden: "OpsX baska ekibin alani (yalniz incelenir); ayni duzeltme PR'da oneri olarak yazili"
  }
];

test('GY4 bekci: visibility.cjs yukleyen catch fail-open degil', () => {
  const dosyalar = execFileSync('git', ['ls-files', 'server'], { cwd: KOK, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f.endsWith('.cjs') && !f.includes('__tests__') && !f.startsWith('server/auth/'));
  const acik = [];
  for (const f of dosyalar) {
    const satir = fs.readFileSync(path.join(KOK, f), 'utf8').split('\n');
    satir.forEach((s, i) => {
      if (!/require\('(?:\.\.\/)+auth\/visibility\.cjs'\)/.test(s)) {
        return;
      }
      // Bu require bir try icinde mi? Yukari dogru en yakin `try {` ile ayni girintide catch'i bul.
      let t = i;
      while (t >= 0 && !/^\s*try \{\s*$/.test(satir[t])) {
        t -= 1;
      }
      if (t < 0 || i - t > 12) {
        return;
      } // try disinda: yukleme hatasi baslatmayi dusurur (kapali)
      const girinti = satir[t].match(/^\s*/)[0];
      let c = i;
      while (c < satir.length && !new RegExp(`^${girinti}\\} catch`).test(satir[c])) {
        c += 1;
      }
      // catch govdesinin TAMAMI (bicimleyici cagriyi satirlara bolebilir).
      let son = c + 1;
      while (son < satir.length && satir[son] !== `${girinti}}`) {
        son += 1;
      }
      const govde = satir.slice(c, son + 1).join('\n');
      if (/gorunurlukYok\(/.test(govde) || /return (false|new Set\(\))/.test(govde)) {
        return;
      }
      if (KAPALI_TASARIM.some((k) => k.dosya === f && k.satir.test(s))) {
        return;
      }
      acik.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(acik, [], 'gorunurluk motoru yuklenemezse acik kalan uclar');
  assert.ok(KAPALI_TASARIM.length <= 5, 'kapali-tasarim listesi buyudu');
  for (const k of KAPALI_TASARIM) {
    assert.ok(k.neden.length > 20, `${k.dosya}: gerekce yok`);
  }
});
