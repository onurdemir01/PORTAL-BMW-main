// server/scalex/__tests__/scalex-finalize-verified.test.js
// GERI ALMA KARARI: "uygulandi mi" ile "OK mi" AYNI SORU DEGIL.
//
// URETIM (2026-09-17, AWX is #3326330). Kullanicinin cumlesi: "dedi ama ayakta
// aslinda" ve "sanki backend job ile ui anlasamadi".
//
//   * Betik: `STATE;OK;Deleted restore state ConfigMap ... after successful restore`
//   * Cluster: DeploymentConfig replicas=1, readyReplicas=1, pod Running
//   * Portal: "geri alinamadi", deneme sayaci +1, satir listede ASILI kaldi
//
// SEBEP: PR #98 ile acmada pod'un hazir olmasi butceyi gecince betik UYARIP isi
// BASARILI sayiyor (kullanici karari). O hedef `WARN` doner ve `finalizeOperation`
// `t.status !== 'OK'` diye bakip `recordRestoreFailure` cagiriyordu.
//
// BU TEST `finalizeOperation`I GERCEKTEN CAGIRIR. Kaynak taramasi bu sinifi
// gormezdi: kosul dogru yazilip YANLIS alani okuyabilir.
//
// Modul taklidi yerine require ONBELLEGI yamanir: `index.cjs` `db` ve `state`i NESNE olarak tutuyor (sonradan
// yamanabilir), `auditPortal`i ise DESTRUCTURE ediyor — o yuzden index.cjs YUKLENMEDEN ONCE yamanmali.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const calls = { cleared: [], failed: [], stopped: [], audit: [] };

const audit = require('../../audit/index.cjs');
audit.auditPortal = (_req, action, p) => calls.audit.push({ action, ...p });

const db = require('../../db/index.cjs');
// `satir`: isin islem kaydinin durumu; `kapanis`: FINISHED yazimlari.
const kayit = { satir: 'RUNNING', kapanis: 0 };
db.query = async (sqlText) => {
  if (/SET status = 'FINISHED'/.test(String(sqlText))) {
    kayit.satir = 'FINISHED';
    kayit.kapanis += 1;
    return { rows: [], rowCount: 1 };
  }
  if (String(sqlText).includes('SELECT * FROM scalex_operations')) {
    return {
      rows: [
        {
          id: 11,
          status: kayit.satir,
          username: 'svcac',
          username_groups: null,
          env: 'test',
          tenant: 'ark',
          namespace: 'ark-server-push-test',
          cluster_name: 'orocptest1',
          action: 'restore',
          execution_mode: 'apply'
        }
      ]
    };
  }
  return { rows: [], rowCount: 0 };
};

const state = require('../state.cjs');
// `arizali`: bu uygulamanin durum kaydi yazilamiyor (veritabani hatasi).
let arizali = null;
const yazici = (liste) => async (a) => {
  await new Promise((r) => setImmediate(r));
  if (a.appName === arizali) {
    throw new Error('baglanti koptu (test)');
  }
  calls[liste].push(a);
};
state.clearRestored = yazici('cleared');
state.recordRestoreFailure = yazici('failed');
state.upsertStopped = yazici('stopped');

const { finalizeOperation } = require('../index.cjs');

function target(over = {}) {
  return {
    cluster: 'orocptest1',
    app: 'server-push-reg-ch-v0',
    kind: 'DeploymentConfig',
    status: 'OK',
    detail: '',
    verified: true,
    ...over
  };
}

async function run(targets, action = 'restore', mode = 'apply') {
  await finalizeOperation({
    serverId: 1,
    jobId: 3326330,
    status: { status: 'successful', finished: true },
    parsed: {
      mode,
      action,
      overallStatus: 'WARN',
      counts: {},
      targets
    }
  });
}

beforeEach(() => {
  arizali = null;
  Object.assign(kayit, { satir: 'RUNNING', kapanis: 0 });
  calls.cleared.length = 0;
  calls.failed.length = 0;
  calls.stopped.length = 0;
  calls.audit.length = 0;
});

// FZ1 — ASIL DUZELTME. Bu tam olarak is #3326330'un hedef satiri.
test('FZ1 WARN ama `verified` olan geri alma BASARILI sayilir', async () => {
  await run([
    target({
      status: 'WARN',
      verified: true,
      detail:
        'Replica değişikliği uygulandı, pod hazır olmayı sürdürüyor. applied=yes aciliyor, 0/1'
    })
  ]);
  assert.equal(calls.failed.length, 0, 'ayakta olan uygulama "geri alinamadi" yazildi');
  assert.equal(calls.cleared.length, 1, 'ayna satiri temizlenmedi — liste asili kalir');
  assert.equal(calls.cleared[0].appName, 'server-push-reg-ch-v0');
});

// FZ2 — GEVSEMEDIGINI KANITLA. Gercek bir basarisizlik hala basarisiz.
test('FZ2 FAIL ve `verified: false` hala geri alma HATASI', async () => {
  await run([target({ status: 'FAIL', verified: false, detail: '0 olmasi 10 dk gecti' })]);
  assert.equal(calls.cleared.length, 0, 'basarisiz geri alma ayna satirini SILDI');
  assert.equal(calls.failed.length, 1, 'basarisizlik kaydedilmedi');
  assert.match(calls.failed[0].error, /10 dk/, 'sebep kaydedilmedi');
});

// FZ3 — BELIRTECSIZ WARN de hata. Kural "her WARN'i gecerli say" DEGIL.
test('FZ3 `verified: false` olan WARN hala geri alma HATASI', async () => {
  await run([target({ status: 'WARN', verified: false, detail: 'HPA pin failed' })]);
  assert.equal(calls.failed.length, 1, 'dogrulanmamis WARN basarili sayildi');
  assert.equal(calls.cleared.length, 0);
});

// FZ4 — GERIYE UYUM. Paket 7 `verified` GONDERMEZ; eski davranis surmeli, yoksa
// AWX'e yeni paket kopyalanana kadar her WARN "basarili" sayilirdi.
test('FZ4 `verified` alani HIC gelmezse eski davranis (yalniz status)', async () => {
  const t = target({ status: 'WARN', detail: 'eski paket' });
  delete t.verified;
  await run([t]);
  assert.equal(calls.failed.length, 1, 'alan yokken WARN basarili sayildi — paket 7 ile tehlikeli');
  assert.equal(calls.cleared.length, 0);
});

// FZ5 — DURDURMA YOLU. Dogrulanmis bir durdurma WARN dahi olsa aynaya YAZILMALI;
// yoksa gercekten durmus bir uygulama listede HIC gorunmez ve geri ALINAMAZ.
test('FZ5 dogrulanmis WARN durdurma aynaya yazilir', async () => {
  await run([target({ status: 'WARN', verified: true, detail: 'HPA pin failed hpa=x' })], 'stop');
  assert.equal(calls.stopped.length, 1, 'durmus uygulama aynaya yazilmadi — geri alinamaz');
  assert.equal(calls.stopped[0].appName, 'server-push-reg-ch-v0');
});

// FZ6 — IZDE AYRIM. "OK" ile "uyarili" ayni sey degil; denetim kaydi hangisinin
// yasandigini soylemeli.
test('FZ6 uyarili geri alma denetim izinde AYIRT EDILIYOR', async () => {
  await run([target({ status: 'WARN', verified: true })]);
  const ev = calls.audit.find((a) => a.action === 'scalex_mirror_update');
  assert.ok(ev, 'ayna guncelleme izi yok');
  assert.match(JSON.parse(ev.detail).restored[0], /\(uyarili\)/, 'iz OK ile uyariliyi ayirmiyor');
});

// FZ7 - TEK VERITABANI HATASI "DURDURULDU" KAYDINI KAYBETTIRMEZ. Eskiden satir once FINISHED yapiliyordu: aynaya
// yazilamayan hedef bir daha denenmiyor, duran uygulama "Su an durdurulmus"a hic girmiyordu.
test('FZ7 yazilamayan hedef: is acik kalir, sonraki tur YALNIZ eksigi yazar ve isi kapatir', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const hedefler = ['a', 'b', 'c'].map((app) => target({ app }));
  arizali = 'b';
  await run(hedefler, 'stop');
  const adlar = () => calls.stopped.map((x) => x.appName);
  assert.deepEqual(adlar(), ['a', 'c'], 'bir hedefin hatasi digerlerini de durdurdu');
  assert.equal(kayit.satir, 'RUNNING', 'eksik kayitla "bitti" yazildi: bir daha denenmez');
  assert.equal(calls.audit.length, 0, 'bitmemis is denetime bitti diye yazildi');

  arizali = null;
  await run(hedefler, 'stop');
  assert.deepEqual(adlar(), ['a', 'c', 'b'], 'eksik hedef yazilmadi ya da yazilmis olan yinelendi');
  assert.equal(kayit.satir, 'FINISHED');
  const iz = calls.audit.filter((a) => a.action === 'scalex_mirror_update');
  assert.equal(iz.length, 1);
  assert.deepEqual(
    JSON.parse(iz[0].detail).stopped.map((x) => x.split('/')[1]),
    ['a', 'c', 'b'],
    'denetim izi onceki turda yazilanlari saymiyor'
  );
});

// FZ8 - KALICI HATA ISI SONSUZA DEK ACIK TUTMAZ.
test('FZ8 hedef hic yazilamiyorsa is on turdan sonra yine de kapanir', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const hata = t.mock.method(console, 'error', () => {});
  arizali = 'b';
  const hedefler = [target({ app: 'a' }), target({ app: 'b' })];
  for (let i = 1; i < 10; i += 1) {
    await run(hedefler, 'stop');
    assert.equal(kayit.satir, 'RUNNING', `${i}. turda vazgecildi`);
  }
  await run(hedefler, 'stop');
  assert.equal(kayit.satir, 'FINISHED', 'is sonsuza dek acik kaldi');
  assert.match(
    hata.mock.calls[0].arguments[0],
    /orocptest1\/b/,
    'hangi hedefin eksik kaldigi yazmiyor'
  );
  assert.equal(calls.stopped.length, 1);
});

// FZ9 - DENETIM: on kontrolun sonucu da yazilir (yalniz `apply` degil); ayna izi yalniz `apply`da.
test('FZ9 on kontrolun sonucu denetime yazilir, aynaya dokunulmaz', async () => {
  await run([target()], 'stop', 'dry_run');
  assert.deepEqual(
    calls.audit.map((a) => a.action),
    ['scalex_finalize']
  );
  assert.equal(JSON.parse(calls.audit[0].detail).mode, 'dry_run');
  assert.equal(calls.stopped.length, 0, 'on kontrol "durduruldu" diye yazildi');
  assert.equal(kayit.satir, 'FINISHED');
});

// FZ10 - TARAYICI YOKLAMASI ILE UZLASTIRICI AYNI ANDA: is bir kez islenir.
test('FZ10 ayni ana denk gelen iki yoklama isi BIR kez sonuclandirir', async () => {
  const hedefler = [target({ app: 'a' }), target({ app: 'b' })];
  await Promise.all([run(hedefler, 'stop'), run(hedefler, 'stop')]);
  assert.equal(calls.stopped.length, 2, 'her hedef iki kez yazildi');
  assert.equal(kayit.kapanis, 1);
  assert.equal(calls.audit.filter((a) => a.action === 'scalex_finalize').length, 1);
});
