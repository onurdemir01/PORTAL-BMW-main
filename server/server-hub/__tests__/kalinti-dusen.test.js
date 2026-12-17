// server/server-hub/__tests__/kalinti-dusen.test.js — KD1..KD4 (2026-10-08).
//
// Kullanici (Server Hub > Bulgular, 142 JBoss satiri):
//   * "jboss-cli yok; host XML bulunamadi" (28) ve "was dizine giremiyor" (47) birer CLI SORUNU
//     degil, KULLANILAN KURULUM YOK demek -> JBOSS_KALINTI, JBoss CLI kartinin paydasina girmez.
//   * "artik varolmayan silinmis sunucularin da bilgisi geliyor, onlari ana sayidan dusmemiz
//     lazim" -> son tam taramada gorulmeyen sunucu (taramadanDustu) sayilara/bulgulara girmez.
// KD5..KD7 (2026-12-16) kullanici: "retire olmus sunucular halen Server Hub'da bir sekilde sayilara dahil oluyor
//   olabilir mi? ulasilamayan erisilemeyen sunucular buyuk ihtimalle retire olmus oluyor" -> Kapsama'daki
//   erisilemeyen ve taramadan dusen sunucular, Retirement'ta uygulamasi durdurulmus / silinmis olanlar diye ayrilir
//   (sayilar degismez); Retirement okunamazsa ayrim null (0 denmez).
// KD8 (2026-12-16, ayni soru, 3. oneri): tarama bu gece sunucuya erisemediyse (Ansible yukleyicisi LoadIssues'a
//   HOST_UNREACHABLE / SCAN_NO_OUTPUT yazar) dunku veri o gun taze sayilmaz, eylem uretilmez; metin "erisilemedi".
// KD9 (2026-12-17): Kapsama EVM / PRV sinifini da taranmis sayar; veri gelmeyen her sunucunun sebebi yazilir.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  assess: assessHam,
  flattenFindings,
  jbKalinti,
  retirementSunuculari
} = require('../assess.cjs');

const D = '2026-10-08';
const NOW = Date.parse(`${D}T12:00:00Z`);
const assess = (d) => assessHam(d, { now: NOW });

const KALINTI_YOK =
  'jboss-cli yok (/usr/jboss/AppServer/bin); host XML bulunamadi (/usr/jboss/AppServer/domain/configuration)';
const KALINTI_IZIN =
  "JBoss dizini GORULEMEDI (/usr/jboss/AppServer) - 'was' ust dizinlerden birine giremiyor (izin) - dzdo gerekmez, denenmedi; dizin yok ya da kalinti olabilir";

test('KD1 jbKalinti: iki kalinti bicimi tanınır; gercek CLI sorunlari kalinti SAYILMAZ', () => {
  assert.equal(jbKalinti({ cli: 'SKIP', note: KALINTI_YOK }), true);
  assert.equal(jbKalinti({ cli: 'SKIP', note: KALINTI_IZIN }), true);
  // eski tarayici metni (dzdo reddi) - gercekten dzdo sorunu olabilir, kalinti DENMEZ
  assert.equal(
    jbKalinti({
      cli: 'SKIP',
      note: "JBoss dizini GORULEMEDI (/usr/jboss/AppServer) - dzdo 'test' izni yok"
    }),
    false
  );
  assert.equal(
    jbKalinti({
      cli: 'SKIP',
      note: 'host controller calismiyor, CLI acilmadi; host XML belirsiz: host.xml,host-slave.xml'
    }),
    false
  );
  assert.equal(
    jbKalinti({ cli: 'FAIL', note: KALINTI_YOK }),
    false,
    'yalniz SKIP kalinti olabilir'
  );
  assert.equal(
    jbKalinti({ cli: 'SKIP', note: 'jboss-cli yok (/usr/jboss/AppServer/bin); kaynak: host XML' }),
    false,
    'host XML okunduysa kurulum var'
  );
});

const veri = () => ({
  hosts: [
    { host: 'OREFJAP01', scan_date: D, products: 'JBOSS8' },
    { host: 'ORJBKAL01', scan_date: D, products: 'JBOSS7' },
    { host: 'ORJBOK01', scan_date: D, products: 'JBOSS7' },
    { host: 'ORJTPQ01', scan_date: '2026-09-26', products: 'JBOSS7' }
  ],
  jboss: [
    { host: 'OREFJAP01', gen: 8, host_name: 'primary', host_state: 'running', cli: 'OK', note: '' },
    {
      host: 'OREFJAP01',
      gen: 7,
      host_name: 'master',
      host_state: 'UNKNOWN',
      cli: 'SKIP',
      note: KALINTI_IZIN
    },
    {
      host: 'ORJBKAL01',
      gen: 7,
      host_name: 'master',
      host_state: 'UNKNOWN',
      cli: 'SKIP',
      note: KALINTI_YOK
    },
    { host: 'ORJBOK01', gen: 7, host_name: 'master', host_state: 'running', cli: 'OK', note: '' },
    {
      host: 'ORJTPQ01',
      gen: 7,
      host_name: 'master',
      host_state: 'UNKNOWN',
      cli: 'FAIL',
      note: "cli rc=1 Sorry, user www is not allowed to execute '/bin/bash -lc ...'"
    }
  ],
  jvms: [],
  web: [],
  vhosts: [],
  ips: []
});

test('KD2 kalinti satiri JBOSS_KALINTI bulgusu olur (CLI_SKIP degil); CLI kartinda payda disi', () => {
  const r = assess(veri());
  const ef = r.hosts.find((h) => h.host === 'OREFJAP01');
  assert.ok(ef.findings.some((f) => f.code === 'JBOSS_KALINTI'));
  assert.ok(
    !ef.findings.some((f) => f.code === 'CLI_SKIP'),
    'kalinti hala CLI_SKIP diye raporlaniyor'
  );
  const jc = r.summary.jbossCli;
  // OREFJAP01 (JBoss 8 OK + JBoss 7 kalinti) ve ORJBOK01 OK; ORJBKAL01 yalniz kalinti -> sayilmaz
  assert.equal(jc.hosts, 2, 'yalniz kalinti olan sunucu JBoss CLI paydasinda');
  assert.equal(jc.ok, 2, 'kalinti satiri olan sunucu "okunamadi" sayiliyor');
  assert.equal(jc.skip, 0);
  assert.equal(jc.kalinti, 2);
});

test('KD3 taramadan dusen sunucu: sayilara, sunucu ozetine ve bulgulara GIRMEZ; ayri listelenir', () => {
  const r = assess(veri());
  const td = r.summary.taramadanDusen;
  assert.equal(td.sayi, 1);
  assert.deepEqual(
    td.sunucular.map((s) => [s.host, s.scanDate]),
    [['ORJTPQ01', '2026-09-26']]
  );
  assert.ok(
    !flattenFindings(r.hosts).some((f) => f.host === 'ORJTPQ01'),
    'silinmis sunucunun bulgusu listede'
  );
  assert.equal(r.summary.jbossCli.fail, 0, 'silinmis sunucu CLI hatasi sayiliyor');
});

test('KD4 bir gun geride kalan sunucu ("simdi tara" toleransi) taramadan DUSMUS sayilmaz', () => {
  const v = veri();
  v.hosts.find((h) => h.host === 'ORJTPQ01').scan_date = '2026-10-07';
  const r = assess(v);
  assert.equal(r.summary.taramadanDusen.sayi, 0);
  assert.ok(flattenFindings(r.hosts).some((f) => f.host === 'ORJTPQ01'));
});

test('KD8 erisilemeyen sunucu: onceki tarama o gun taze degil, eylem yok, metin erisilemedi der', () => {
  const dun = '2026-10-07';
  const t0 = new Date(`${dun}T02:00:00Z`);
  const t1 = new Date(`${D}T02:30:00Z`);
  const girdi = (issue, runAt = t1) => {
    const v = veri();
    v.hosts.push({ host: 'ORJERR01', scan_date: dun, products: 'JBOSS7', loaded_at: t0 });
    v.jboss.push({
      host: 'ORJERR01',
      gen: 7,
      host_name: 'master',
      host_state: 'running',
      cli: 'OK',
      note: ''
    });
    v.loadIssues = [
      { host: 'orjerr01.ornek.local', scan_date: D, issue, detail: 'x', run_at: runAt }
    ];
    return v;
  };
  const bul = (r) => r.hosts.find((h) => h.host === 'ORJERR01');
  const le = (h) => h.findings.find((f) => f.code === 'LOAD_EXCLUDED');
  // dunku veri tek basina tazedir (bekci kor degil)
  const temiz = bul(assess({ ...girdi('HOST_UNREACHABLE'), loadIssues: [] }));
  assert.equal(temiz.fresh, true);
  assert.equal(le(temiz), undefined);
  const u = bul(assess(girdi('HOST_UNREACHABLE')));
  assert.equal(u.fresh, false, 'erisilemeyen sunucunun dunku verisi taze sayildi');
  assert.equal(u.taramadanDustu, false, 'ilk gece taramadan dusmus sayilmaz (ertesi gun duser)');
  assert.ok(
    le(u).text.startsWith(
      `Son taramada sunucuya erişilemedi (HOST_UNREACHABLE, ${D}) — gösterilen veri önceki tarama (${dun}); eylem önerilmez`
    ),
    le(u).text
  );
  assert.ok(
    u.findings.every((f) => f.fix == null),
    'erisilemeyen sunucuda eylem onerildi'
  );
  assert.match(
    le(bul(assess(girdi('SCAN_NO_OUTPUT')))).text,
    /^Son taramada sunucudan veri gelmedi \(SCAN_NO_OUTPUT/
  );
  // gercek dislama metni degismez
  assert.match(le(bul(assess(girdi('FORMAT')))).text, /^Son tarama yüklenemedi \(FORMAT: x\)/);
  // karisik (erisim + gercek dislama) -> genel "yuklenemedi" metni
  const karisik = girdi('HOST_UNREACHABLE');
  karisik.loadIssues.push({ ...karisik.loadIssues[0], issue: 'FORMAT' });
  assert.match(le(bul(assess(karisik))).text, /^Son tarama yüklenemedi \(HOST_UNREACHABLE, FORMAT/);
  // ayni gun sonra "simdi tara" yazdiysa (loaded_at > run_at) iz gecersiz
  const sonra = girdi('HOST_UNREACHABLE');
  sonra.hosts.find((h) => h.host === 'ORJERR01').loaded_at = new Date(`${D}T09:00:00Z`);
  sonra.hosts.find((h) => h.host === 'ORJERR01').scan_date = D;
  assert.equal(bul(assess(sonra)).fresh, true);
});

/** capraz-veri.cjs retirementHedefleri() seklinde (iptal edilmis kayitlar SQL'de elenir). */
const hedef = (host, kayit, durum, ek = {}) => ({
  hedef: kayit * 10,
  kayit,
  host,
  uygulama: 'app',
  gen: 7,
  durum,
  silindiMs: null,
  ...ek
});
const retVeri = () => {
  const v = veri();
  v.hosts.push({ host: 'ORJRET01', scan_date: '2026-10-05', products: 'JBOSS7' });
  v.invEnv = [
    { host: 'OREFJAP01' },
    { host: 'ORJBOK01' },
    { host: 'ORJTPQ01.ornek.local' },
    { host: 'ORJRET01' },
    { host: 'ORJYOK01' },
    { host: 'ORJYOK02' }
  ];
  v.capraz = {
    retirement: {
      okunamadi: false,
      hedefler: [
        hedef('orjret01.ornek.local', 12, 'stopped'),
        hedef('ORJRET01', 12, 'deleted'),
        hedef('ORJRET01', 15, 'stopped'),
        hedef('ORJYOK02', 20, 'pending', { silindiMs: Date.parse('2026-10-01T00:00:00Z') }),
        // planli / suren hedef sunucuyu "Retirement'ta" yapmaz
        hedef('ORJYOK01', 21, 'stop_scheduled'),
        hedef('ORJTPQ01', 22, 'stopping')
      ]
    }
  };
  return v;
};

test('KD5 erisilemeyen ve taramadan dusen sunucularda Retirement ayrimi; sayilar degismez', () => {
  const r = assess(retVeri());
  const k = r.summary.scanCoverage.hosts;
  // envanter 6; taranan (genel, dusmemis) OREFJAP01 + ORJBOK01; eksik ORJTPQ01, ORJRET01, ORJYOK01, ORJYOK02
  assert.deepEqual([k.inventory, k.scanned, k.missing], [6, 2, 4]);
  assert.equal(k.missingRetirement, 2);
  assert.deepEqual(k.missingRetirementHosts, ['ORJRET01', 'ORJYOK02']);
  const td = r.summary.taramadanDusen;
  assert.equal(td.sayi, 2);
  assert.equal(td.retirementSayisi, 1);
  // beklenmedik dusen (Retirement'ta degil) ustte, Retirement'taki altta (daha yeni gorulmus olsa da)
  assert.deepEqual(
    td.sunucular.map((x) => [x.host, x.retirement]),
    [
      ['ORJTPQ01', null],
      ['ORJRET01', { kayitlar: [12, 15], uygulama: 3 }]
    ]
  );
  assert.ok(!flattenFindings(r.hosts).some((f) => f.host === 'ORJRET01'));
});

// KD9 (2026-12-17): 113 EVM / PRV sunucusu tarandigi halde "112 erisilemeyen" yaziyordu.
test('KD9 kapsama: ozel sinif taranmis sayilir; veri gelmeyenin sebebi yazilir', () => {
  const v = retVeri();
  v.hosts.push({ host: 'OREVMAP07', scan_date: D, products: 'IHS' });
  v.web = v.web || [];
  v.web.push({ host: 'OREVMAP07', product: 'IHS', syntax: 'OK' });
  v.hosts.push({ host: 'ORJESK01', scan_date: '2026-09-20', products: 'JBOSS7' });
  v.hosts.push({ host: 'ORJDUN01', scan_date: '2026-10-07', products: 'JBOSS7' });
  v.invEnv.push(
    { host: 'OREVMAP07', invProducts: ['IHS'] },
    { host: 'ORJDUN01', env: 'PROD' },
    { host: 'ORJIZ01' }
  );
  v.invEnv.find((x) => x.host === 'ORJBOK01').invProducts = ['IHS'];
  const iz = (host, issue) => ({
    host,
    issue,
    scan_date: D,
    run_at: new Date(NOW).toISOString()
  });
  v.loadIssues = [
    iz('ORJDUN01', 'HOST_UNREACHABLE'),
    iz('ORJYOK01', 'SCAN_NO_OUTPUT'),
    iz('ORJIZ01', 'SEGMENT_MIXED'),
    iz('ORJYOK02', 'DUPLICATE_ROWS_DROPPED')
  ];
  const r = assess(v);
  const k = r.summary.scanCoverage.hosts;
  assert.equal(k.specialScanned, 1);
  assert.deepEqual([k.inventory, k.scanned, k.missing], [9, 3, 6]);
  assert.deepEqual(Object.fromEntries(k.missingDetail.map((x) => [x.host, x.sebep])), {
    ORJDUN01: 'HOST_UNREACHABLE',
    ORJYOK01: 'SCAN_NO_OUTPUT',
    ORJIZ01: 'YUKLENEMEDI',
    ORJYOK02: 'HIC_TARANMADI',
    ORJTPQ01: 'SON_TARAMADA_YOK',
    ORJRET01: 'SON_TARAMADA_YOK'
  });
  const d = Object.fromEntries(k.missingDetail.map((x) => [x.host, x]));
  assert.equal(d.ORJDUN01.env, 'PROD');
  assert.equal(d.ORJIZ01.iz, 'SEGMENT_MIXED');
  assert.equal(d.ORJRET01.sonTarama, '2026-10-05');
  assert.deepEqual(d.ORJRET01.retirement, [12, 15]);
  // taramada cikip envanterde olmayan: sayi = liste; taramadan dusen / erisilemeyen girmez
  assert.equal(k.scannedNotInInventory, k.notInInventoryDetail.length);
  assert.deepEqual(k.notInInventoryDetail, [
    { host: 'ORJBKAL01', products: ['JBOSS7'], sonTarama: D }
  ]);
  const ihs = r.summary.scanCoverage.products.IHS;
  assert.equal(ihs.scanned, 1, 'ozel sinifin web satiri da sayilir');
  assert.deepEqual(ihs.missingDetail, [{ host: 'ORJBOK01', sebep: 'URUN_GORULMEDI' }]);
});

test('KD6 Retirement okunamadi / yok: ayrim null (0 denmez), alanlar yine sekilli', () => {
  const v = retVeri();
  v.capraz.retirement = { okunamadi: true, hata: 'x', hedefler: [] };
  let r = assess(v);
  assert.equal(r.summary.scanCoverage.hosts.missingRetirement, null);
  assert.deepEqual(r.summary.scanCoverage.hosts.missingRetirementHosts, []);
  assert.equal(r.summary.taramadanDusen.retirementSayisi, null);
  assert.ok(r.summary.taramadanDusen.sunucular.every((x) => x.retirement === null));
  delete v.capraz;
  r = assess(v);
  assert.equal(r.summary.scanCoverage.hosts.missingRetirement, null);
  assert.equal(r.summary.scanCoverage.hosts.missing, 4);
  // saf
  assert.equal(retirementSunuculari(null), null);
  assert.equal(retirementSunuculari({ okunamadi: true, hedefler: [] }), null);
  assert.deepEqual([...retirementSunuculari({ okunamadi: false, hedefler: [] })], []);
  assert.deepEqual(
    [
      ...retirementSunuculari({
        okunamadi: false,
        hedefler: [hedef('a.b', 3, 'deleted'), hedef('A', 1, 'stopped'), hedef('', 2, 'stopped')]
      })
    ],
    [['A', { kayitlar: [1, 3], uygulama: 2 }]]
  );
});

test('KD7 Retirement yasam dongusu: uygulamasi durmus durumlar sayilir, planli / geri acilan sayilmaz', () => {
  const DUR = Date.parse('2026-10-01T00:00:00Z');
  const say = (durum, ek = {}) =>
    retirementSunuculari({ okunamadi: false, hedefler: [hedef('X', 1, durum, ek)] }).has('X');
  // durmus: durduruldu, silme suruyor / basarisiz (stopped_at dolu), silindi, geri alma basarisiz
  for (const d of ['stopped', 'deleting', 'deleted', 'rollback_failed']) {
    assert.equal(say(d, { durdurulduMs: DUR }), true, d);
  }
  assert.equal(say('failed', { durdurulduMs: DUR }), true, 'silme basarisiz: uygulama durmus');
  // durmamis: planli / suren durdurma, durdurma basarisiz, geri aciliyor, geri alindi
  for (const d of ['pending', 'planned', 'stop_scheduled', 'stopping', 'failed']) {
    assert.equal(say(d), false, d);
  }
  assert.equal(say('rolling_back', { durdurulduMs: DUR }), false, 'geri aciliyor');
  assert.equal(say('active', { durdurulduMs: DUR }), false, 'geri alindi (stopped_at eski)');
});
