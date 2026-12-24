// server/logx/v2/__tests__/ocp-runtime-config.test.js — OCP calisma zamani ayarlari.
// Bu ayarlar playbook'a extra_vars olarak gider ve oradan KOMUT SATIRINA dusebilir;
// bu yuzden normalize()'in gecersiz/tehlikeli girdileri elemesi kritik.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const cfg = require('../ocp-runtime-config.cjs');
const { buildOcpRuntimeVars } = require('../ocp.cjs');

test('normalize(): bos girdi varsayilanlara duser', () => {
  const c = cfg.normalize({});
  assert.equal(c.ocBinary, '');
  assert.deepEqual(c.ocBinaryCandidates, cfg.DEFAULTS.ocBinaryCandidates);
  assert.equal(c.ocAsyncTimeout, 120);
  assert.equal(c.ocLogTimeout, 300);
});

test('normalize(): mutlak olmayan / kabuk metakarakterli yollar REDDEDILIR', () => {
  const c = cfg.normalize({
    ocBinary: 'oc; rm -rf /',
    ocBinaryCandidates: ['relative/oc', '/ok/oc', '/bad/oc$(whoami)', '/tmp/oc`id`']
  });
  assert.equal(c.ocBinary, '', 'gecersiz override bos birakilmali (kesif devreye girsin)');
  assert.deepEqual(c.ocBinaryCandidates, ['/ok/oc'], 'yalniz gecerli mutlak yol kalmali');
});

test('normalize(): aday listesi tekillestirilir ve 10 ile sinirlanir', () => {
  const many = Array.from({ length: 15 }, (_, i) => `/opt/p${i}/oc`);
  const c = cfg.normalize({ ocBinaryCandidates: ['/bin/oc', '/bin/oc', ...many] });
  assert.equal(c.ocBinaryCandidates.length, 10);
  assert.equal(c.ocBinaryCandidates[0], '/bin/oc');
  assert.equal(new Set(c.ocBinaryCandidates).size, c.ocBinaryCandidates.length);
});

test('normalize(): aday listesi tamamen gecersizse varsayilanlara doner (bos liste ASLA)', () => {
  const c = cfg.normalize({ ocBinaryCandidates: ['bad', '../x'] });
  assert.deepEqual(c.ocBinaryCandidates, cfg.DEFAULTS.ocBinaryCandidates);
});

test('normalize(): zaman asimlari 10-3600 araligina kirpilir, sayi olmayan varsayilana duser', () => {
  const c = cfg.normalize({ ocAsyncTimeout: 1, ocListTimeout: 99999, ocLogTimeout: 'abc' });
  assert.equal(c.ocAsyncTimeout, 10);
  assert.equal(c.ocListTimeout, 3600);
  assert.equal(c.ocLogTimeout, cfg.DEFAULTS.ocLogTimeout);
});

// ── extra_vars aktarimi ────────────────────────────────────────────────────────

test('buildOcpRuntimeVars(): ocBinary BOSSA oc_binary anahtari HIC gonderilmez (kesif calissin)', () => {
  const vars = buildOcpRuntimeVars(cfg.normalize({}));
  assert.ok(!('oc_binary' in vars), 'bos override playbook kesfini ezmemeli');
  assert.deepEqual(vars.oc_binary_candidates, cfg.DEFAULTS.ocBinaryCandidates);
  assert.equal(vars.oc_async_timeout, 120);
});

test('buildOcpRuntimeVars(): ocBinary DOLUYSA oc_binary gonderilir (kesfin onune gecer)', () => {
  const vars = buildOcpRuntimeVars(cfg.normalize({ ocBinary: '/bin/oc' }));
  assert.equal(vars.oc_binary, '/bin/oc');
});

test('buildOcpRuntimeVars(): bos/yok config ile cagrilirsa hicbir anahtar uretmez (guvenli)', () => {
  assert.deepEqual(buildOcpRuntimeVars(null), {});
  assert.deepEqual(buildOcpRuntimeVars({}), {});
});

// ── Okuma: "okunamadi" ile "kayit yok" ayri (2026-12-24) ───────────────────────
function sahteDbIle(is) {
  const dbYolu = require.resolve('../../../db/index.cjs');
  const eskiDb = require.cache[dbYolu];
  const durum = { data: JSON.stringify({ ocBinary: '/opt/oc', ocLogTimeout: 900 }), hata: null };
  require.cache[dbYolu] = {
    id: dbYolu,
    filename: dbYolu,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        if (/^\s*UPDATE/i.test(sql)) {
          durum.data = params[0];
          return { rows: [], rowCount: 1 };
        }
        if (durum.hata) {
          throw new Error(durum.hata);
        }
        const { data, bekle } = durum;
        await bekle;
        return { rows: data == null ? [] : [{ data }] };
      }
    }
  };
  const eskiWarn = console.warn;
  console.warn = () => {};
  cfg.invalidate();
  return Promise.resolve(is(durum)).finally(() => {
    console.warn = eskiWarn;
    cfg.invalidate();
    if (eskiDb) {
      require.cache[dbYolu] = eskiDb;
    } else {
      delete require.cache[dbYolu];
    }
  });
}

test('getConfig(): DB hatasinda is varsayilanla surer ama varsayilan ONBELLEGE ALINMAZ', () =>
  sahteDbIle(async (durum) => {
    durum.hata = 'baglanti koptu';
    assert.equal((await cfg.getConfig()).ocBinary, '');
    durum.hata = null;
    const c = await cfg.getConfig();
    assert.equal(c.ocBinary, '/opt/oc', 'bir anlik hata varsayilani kalici yapti');
    assert.equal(c.ocLogTimeout, 900);
    durum.hata = 'baglanti koptu';
    assert.equal(await cfg.getConfig(), c, 'basarili okuma onbellege alinmadi');
  }));

test('okuKesin(): yonetim ekrani okunamayan ayari varsayilan degerlerle GORMEZ', () =>
  sahteDbIle(async (durum) => {
    durum.hata = 'baglanti koptu';
    await assert.rejects(cfg.okuKesin(), /baglanti koptu/);
    durum.hata = null;
    durum.data = null;
    assert.equal((await cfg.okuKesin()).ocBinary, '', 'kayit yoksa varsayilan');
    cfg.invalidate();
    durum.data = '{bozuk';
    assert.equal((await cfg.okuKesin()).ocLogTimeout, cfg.DEFAULTS.ocLogTimeout);
    const rota = require('node:fs').readFileSync(require.resolve('../index.cjs'), 'utf8');
    assert.match(rota, /config: await cfg\.okuKesin\(\)/, 'yonetim ucu hatayi yutuyor');
  }));

test('getConfig(): okuma surerken yapilan kayit ya da sifirlama, gec gelen eski degerle ezilmez', async () => {
  const YENI = JSON.stringify({ ocBinary: '/yeni/oc' });
  for (const [ad, degistir] of [
    ['kayit', () => cfg.saveConfig({ ocBinary: '/yeni/oc' })],
    [
      'sifirlama',
      (durum) => {
        durum.data = YENI;
        cfg.invalidate();
      }
    ]
  ]) {
    await sahteDbIle(async (durum) => {
      let coz;
      durum.bekle = new Promise((r) => {
        coz = r;
      });
      const eskiOkuma = cfg.getConfig();
      durum.bekle = null;
      await degistir(durum);
      coz();
      assert.equal((await eskiOkuma).ocBinary, '/opt/oc', `${ad}: deneme eski degeri okumadi`);
      assert.equal((await cfg.getConfig()).ocBinary, '/yeni/oc', ad);
    });
  }
});
