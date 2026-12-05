// server/__tests__/kayit-okunamadi-bekcisi.test.js - Playbook Kayitlari: okunamadi != tanimsiz (2026-12-05).
//
// Eskiden 14 modulde ~27 yer `getByKey(...).catch(() => null)` yaziyordu: veritabani okunamayinca ekran "Template ID
// girilmeli" diyor; Retirement sonuc poller'i sunucu numarasini 0 sanip isi yanlis AWX'ten okuyabiliyordu. Artik
// ansible/kayit-kesin.cjs kayitKesin (424 kayit_okunamadi, expose) kullanilir.
//   KO1 bekci: server/ altinda (testler haric) `getByKey(...)` reddi .catch ile yutulmaz; tarayici kendi
//       orneklerini (tek satir, cok satir, ic ice parantez, getByKeyKesin) yakalar, yorum satirini yakalamaz
//   KO2 kayitKesin: kayit / null aynen; okuma hatasi 424 + code kayit_okunamadi + expose, metin veritabani
//       ayrintisi (sunucu adi) TASIMAZ
//   KO3 genel hata ara katmani: expose'lu 4xx metni uretimde de gosterilir; expose'suz ya da 5xx gizli kalir
//   KO4 LogX playbook hazirligi: kayit okunamazsa satir kayitOkunamadi (devre disi / template yok DEGIL);
//       sihirbazda fail-open HAZIR (modulun kurali: bilinmiyor hazir sayilir)
//   KO5 App Hub resolveByKey (OCP canli okuma, JVM parametresi, SPA paket kurulumu): okuma hatasi 424, "tanimsiz"
//       sonucu (templateId null) DONMEZ
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const KOK = path.join(__dirname, '..', '..');
const REG_YOLU = require.resolve('../ansible/playbook-registry.cjs');

/** Metindeki `getByKey(...)` / `getByKeyKesin(...)` + `.catch(` yazimlarinin satir numaralari (yorum satiri haric). */
function ihlaller(metin) {
  const re = /\.getByKey(?:Kesin)?\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*\.catch\s*\(/g;
  const out = [];
  for (const m of metin.matchAll(re)) {
    const satirBasi = metin.lastIndexOf('\n', m.index) + 1;
    const satir = metin.slice(satirBasi, metin.indexOf('\n', m.index) + 1 || undefined).trim();
    if (satir.startsWith('//') || satir.startsWith('*')) {
      continue;
    }
    out.push(metin.slice(0, m.index).split('\n').length);
  }
  return out;
}

function sunucuDosyalari(dizin, out = []) {
  for (const g of fs.readdirSync(dizin, { withFileTypes: true })) {
    const tam = path.join(dizin, g.name);
    if (g.isDirectory()) {
      if (g.name !== '__tests__' && g.name !== 'node_modules') {
        sunucuDosyalari(tam, out);
      }
    } else if (/\.c?js$/.test(g.name)) {
      out.push(tam);
    }
  }
  return out;
}

function sahteKayit(getByKey) {
  delete require.cache[require.resolve('../ansible/kayit-kesin.cjs')];
  require.cache[REG_YOLU] = {
    id: REG_YOLU,
    filename: REG_YOLU,
    loaded: true,
    exports: { getByKey, getEffectiveTemplateId: (r) => r?.awxTemplateId || null }
  };
}

const DB_HATASI = () => {
  throw new Error('Failed to connect to VERITABANI-SUNUCUSU:1433');
};

test('KO1 bekci: getByKey reddi .catch ile yutulmaz (server/, testler haric)', () => {
  // Tarayicinin kendi ornekleri (korluk sinamasi).
  assert.deepEqual(ihlaller('const r = await reg.getByKey(k).catch(() => null);'), [1]);
  assert.deepEqual(
    ihlaller("x;\nconst r = await reg\n  .getByKey(require('./p.cjs').KEY)\n  .catch(() => null);"),
    [3]
  );
  assert.deepEqual(ihlaller('a.getByKey( f(g(1)) ) .catch((e) => {})'), [1]);
  assert.deepEqual(ihlaller('a.getByKeyKesin(k).catch(() => null)'), [1]);
  assert.deepEqual(ihlaller('// eskiden reg.getByKey(k).catch(() => null) yaziliyordu'), []);
  assert.deepEqual(ihlaller(' * `getByKey(...).catch(() => null)` desenine bakin'), []);
  assert.deepEqual(ihlaller('a.getByKey(k).then((r) => r)'), []);
  assert.deepEqual(ihlaller('kayitKesin(k).catch(() => null)'), []);

  const dosyalar = sunucuDosyalari(path.join(KOK, 'server'));
  assert.ok(dosyalar.length > 200, `tarama kor: ${dosyalar.length} dosya`);
  const bulgular = [];
  for (const f of dosyalar) {
    for (const s of ihlaller(fs.readFileSync(f, 'utf8'))) {
      bulgular.push(`${path.relative(KOK, f)}:${s}`);
    }
  }
  assert.deepEqual(
    bulgular,
    [],
    "kayit okuma hatasi 'tanimsiz' sayiliyor: server/ansible/kayit-kesin.cjs kayitKesin kullanin"
  );
});

test('KO2 kayitKesin: satir / null aynen; okuma hatasi 424 kayit_okunamadi, metinde DB ayrintisi yok', async () => {
  try {
    sahteKayit(async (k) => (k === 'var' ? { keyName: 'var', enabled: true } : null));
    const { kayitKesin } = require('../ansible/kayit-kesin.cjs');
    assert.deepEqual(await kayitKesin('var'), { keyName: 'var', enabled: true });
    assert.equal(await kayitKesin('yok'), null);
    sahteKayit(async () => DB_HATASI());
    const K = require('../ansible/kayit-kesin.cjs');
    const asilHata = console.error;
    const gunluk = [];
    console.error = (...a) => gunluk.push(a.join(' '));
    try {
      await assert.rejects(K.kayitKesin('server_hub_fix'), (e) => {
        assert.deepEqual([e.status, e.code, e.expose], [424, 'kayit_okunamadi', true]);
        assert.match(e.message, /"server_hub_fix" playbook kaydı okunamadı/);
        assert.match(e.message, /tanımsız sayılmadı/);
        assert.doesNotMatch(e.message, /VERITABANI-SUNUCUSU/);
        return true;
      });
    } finally {
      console.error = asilHata;
    }
    assert.ok(
      gunluk.some((s) => /VERITABANI-SUNUCUSU/.test(s)),
      'ayrinti sunucu gunlugune yazilmadi'
    );
  } finally {
    delete require.cache[REG_YOLU];
    delete require.cache[require.resolve('../ansible/kayit-kesin.cjs')];
  }
});

test("KO3 genel hata ara katmani: expose'lu 4xx metni uretimde gorunur, digerleri gizli", () => {
  const { formatGlobalError } = require('../util/guvenlik-yardimci.cjs');
  const ac = (status, expose) =>
    Object.assign(new Error('"x" playbook kaydı okunamadı'), { status, expose });
  const p = (e) => formatGlobalError(e, { isProd: true, correlationId: 'c' });
  assert.deepEqual(p(ac(424, true)), {
    status: 424,
    correlationId: 'c',
    body: { ok: false, error: '"x" playbook kaydı okunamadı', correlationId: 'c' }
  });
  assert.equal(p(ac(424, false)).body.error, 'Sunucu hatası');
  assert.equal(p(ac(500, true)).body.error, 'Sunucu hatası', '5xx metni expose ile de gizli');
  assert.equal(p(ac(424, true)).body.detail, undefined);
});

test('KO4 LogX hazirlik: kayit okunamazsa kayitOkunamadi (devre disi DEGIL), sihirbazda hazir', async () => {
  const runnerYolu = require.resolve('../ansible/runner.cjs');
  const asilRunner = require.cache[runnerYolu];
  require.cache[runnerYolu] = {
    id: runnerYolu,
    filename: runnerYolu,
    loaded: true,
    exports: { getTemplateSummaryOnServer: async () => ({ askVariablesOnLaunch: true }) }
  };
  try {
    sahteKayit(async () => DB_HATASI());
    const R = require('../logx/v2/playbook-readiness.cjs');
    const asilHata = console.error;
    console.error = () => {};
    let satirlar;
    try {
      satirlar = await R.getRows(['logx_a']);
    } finally {
      console.error = asilHata;
    }
    assert.equal(satirlar[0].kayitOkunamadi, true);
    assert.deepEqual(R.toPublic(satirlar), [{ keyName: 'logx_a', ready: true, reason: null }]);
    sahteKayit(async () => null);
    const yok = await R.getRows(['logx_a']);
    assert.equal(yok[0].kayitOkunamadi, false);
    assert.deepEqual(R.toPublic(yok), [{ keyName: 'logx_a', ready: false, reason: 'disabled' }]);
  } finally {
    delete require.cache[REG_YOLU];
    delete require.cache[require.resolve('../ansible/kayit-kesin.cjs')];
    if (asilRunner) {
      require.cache[runnerYolu] = asilRunner;
    } else {
      delete require.cache[runnerYolu];
    }
  }
});

test('KO5 App Hub resolveByKey: okuma hatasi 424 (templateId null "tanimsiz" sonucu donmez)', async () => {
  try {
    sahteKayit(async () => DB_HATASI());
    const { resolveByKey } = require('../app-hub/index.cjs');
    const asilHata = console.error;
    console.error = () => {};
    try {
      await assert.rejects(
        resolveByKey('spa_package_install'),
        (e) => e.status === 424 && e.code === 'kayit_okunamadi'
      );
    } finally {
      console.error = asilHata;
    }
    sahteKayit(async () => null);
    assert.deepEqual(await resolveByKey('spa_package_install'), {
      templateId: null,
      serverId: null,
      keyName: 'spa_package_install'
    });
  } finally {
    delete require.cache[REG_YOLU];
    delete require.cache[require.resolve('../ansible/kayit-kesin.cjs')];
  }
});
