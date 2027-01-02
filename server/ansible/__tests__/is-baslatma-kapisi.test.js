// server/ansible/__tests__/is-baslatma-kapisi.test.js — is baslatma yollari uctan uca (2026-12-29).
//
// Gercek portal sureci + is sayan sahte AWX (fixtures/is-tezgahi.cjs). Olcut yanit kodu degil, AWX'te acilan is
// sayisidir.
//   IK1 Self Servis: yalniz kayitli, acik ve kullaniciya acik servis baslar
//   IK2 OCO: ortam alani ve hedef sunucularin envanterdeki ortami birlikte bakilir
//   IK3 Portal alanlari ve servis adi istekten alinmaz
//   IK4 Onay geldiginde servis ve talep edenin yetkisi yeniden sorulur
//   IK5 Okunamayan bagimlilikta is baslamaz; ayni istek tek is acar
//   IK6 Giris: kisi hesabi girer, servis hesabi girmez; acik oturum dizinle guncel kalir
//   IK8 OpsX: ortami bos sunucu production sayilir; WAS talebi WAS adimlarindan gecer
//   IK9 Onay beklerken ekibe ayrilan uygulama / namespace
//   IK10 Onay geldiginde veritabani kapaliysa onay kaybolmaz: duzelince TEK is baslar
//   IK11 Servis ayarlari okunamadan acilan portal OCO / Smart kapisi olmadan is baslatmaz
//   IK7 Hicbir uc sayfa yetkisi olmayan ya da oturumsuz istekle is acmaz
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { tezgahAc } = require('../../__tests__/fixtures/is-tezgahi.cjs');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const { _ELEMENT_SEED } = require('../../db/mssql-setup.cjs');

const TABAN = 'DC=ornek,DC=invalid';
const EKIP = `CN=Ekip-A,OU=Gruplar,${TABAN}`;
const sifre = sahteSir('dizin');
const hesap = (ad, ek = {}) => ({
  dn: `CN=${ad},OU=Kisiler,${TABAN}`,
  sAMAccountName: ad,
  mail: `${ad}@ornek.invalid`,
  memberOf: [EKIP],
  objectClass: ['person', 'user'],
  userAccountControl: '512',
  sifre,
  ...ek
});
const DIZIN = [
  hesap('ali'),
  hesap('servisci'),
  hesap('makine$', { objectClass: ['user', 'computer'] }),
  hesap('guven', { userAccountControl: String(0x1000) }),
  hesap('ornksvc_yedek'),
  hesap('robot', { dn: `CN=robot,OU=Ornek Servis Hesaplari,${TABAN}` }),
  hesap('botlar', { memberOf: `CN=Ornek-Servis-Hesaplari,OU=Gruplar,${TABAN}` })
];
const degistir = (ad, ek) => DIZIN.map((k) => (k.sAMAccountName === ad ? { ...k, ...ek } : k));

const ortam = {
  variable: 'env',
  question_name: 'Ortam',
  type: 'multiplechoice',
  choices: ['test', 'prod'],
  required: true
};
const hedef = { variable: 'hostlar', question_name: 'Sunucular', type: 'text', required: true };
const servis = (no, ek = {}) => ({
  id: `s${no}`,
  title: `Servis ${no}`,
  awx_server_id: 1,
  awx_template_id: no,
  enabled: 1,
  access_mode: 'herkes',
  ...ek
});
const ayar = (no, data) => ({ awx_server_id: 1, template_id: no, data: JSON.stringify(data) });
const SMART = { enabled: true, flowKey: 'akis', metadataFields: 'KONU: {{templateName}}' };
const OCO = { enabled: true };

const ali = { username: 'ali', groups: [EKIP] };
const veli = { username: 'veli', groups: [], authSource: 'yok' };
const yonetici = { username: 'yonetici', role: 'Admin', authSource: 'local' };
const WAS_ISI = {
  appName: 'ornek',
  host: 'ORWASP01',
  cell: 'c',
  node: 'n',
  server: 'ornek',
  operation: 'stop',
  tpl: { serverId: 1, templateId: 30 },
  extraVars: {},
  requestId: 'x'
};
let t;
const KATALOG = {
  sablonlar: {
    10: { survey: [ortam, hedef], ask_limit_on_launch: true },
    11: { survey: [hedef] },
    12: { survey: [hedef] },
    13: { survey: [{ ...ortam, type: 'multiselect' }, hedef] },
    14: {},
    15: { survey: [hedef] },
    30: { survey_enabled: false }
  },
  servisler: [
    servis(10),
    servis(11, { access_mode: 'ekipler', access_groups: JSON.stringify([EKIP]) }),
    servis(12, { enabled: 0 }),
    servis(13),
    servis(14)
  ],
  ayarlar: [
    ayar(10, { ocoCheck: OCO }),
    ayar(11, { smartApproval: SMART }),
    ayar(13, { ocoCheck: OCO }),
    ayar(14, { ocoCheck: OCO })
  ]
};

before(async () => {
  t = await tezgahAc({
    ...KATALOG,
    envanter: [
      { host: 'ORAPPP01', env: 'Production', ip: '10.0.0.1' },
      { host: 'orappp02.ornek.invalid', env: 'PROD' },
      { host: 'ORAPPT01', env: 'Test', ip: '10.0.0.9' }
    ],
    uygulamalar: [
      { app: 'ornek', host: 'ORAPPP01', env: 'Production', jboss_version: '7.4' },
      { app: 'ornek', host: 'ORAPPP09', env: '', jboss_version: '7.4' }
    ],
    herPlaybook: 30,
    dizin: DIZIN,
    gorunurluk: {
      ogeler: _ELEMENT_SEED.map((o) => ({
        ...o,
        enabled: 1,
        default_visible: 1,
        metadata: o.metadata ? JSON.stringify(o.metadata) : null
      })),
      kurallar: _ELEMENT_SEED
        .map((o) => ({
          element_key: o.element_key,
          principal_type: 'user',
          principal_id: 'sayfasiz',
          allow: 0
        }))
        .concat({
          element_key: 'cryptohub:node:degistir',
          principal_type: 'user',
          principal_id: 'ali',
          allow: 0
        })
    }
  });
});
after(() => t?.kapat());

/** Istegi yollar; AWX'te kac is acildigini da dondurur. */
async function dene(kisi, no, extraVars, ek = {}) {
  const once = t.isler.length;
  const r = await t.istek(kisi, 'POST', `/api/ansible/launch-ss/1/${no}`, { extraVars, ...ek });
  return { ...r, is: t.isler.length - once };
}

test('IK1 yalniz kayitli, acik ve kullaniciya acik servis baslar', async () => {
  const v = { hostlar: 'yeni1' };
  assert.equal((await dene(ali, 10, { ...v, env: 'test' })).is, 1, 'mesru istek');
  assert.equal((await dene(yonetici, 12, v)).is, 1, 'Admin kapali servisi deneyebilir');
  for (const [ad, kisi, no] of [
    ['oturumsuz', null, 10],
    ['kapali servis', ali, 12],
    ['kayitsiz sablon', ali, 15],
    ['kayitsiz sablon, Admin', yonetici, 15],
    ['ekip disi', veli, 11]
  ]) {
    const r = await dene(kisi, no, v, { role: 'Admin', templateId: 15 });
    assert.equal(r.is, 0, ad);
    assert.ok(r.kod >= 400, ad);
  }
  const eski = await t.istek(yonetici, 'POST', '/api/ansible/run', { templateId: 15 });
  assert.match(eski.metin, /not_found/, 'sablon numarasiyla dogrudan baslatma ucu yok');
});

test('IK2 OCO ortam alanina ve hedefin envanterdeki ortamina bakar', async () => {
  for (const [ad, no, v, ek] of [
    ['prod', 10, { env: 'prod', hostlar: 'yeni2' }],
    ['form test, sunucu prod', 10, { env: 'test', hostlar: 'ORAPPP01' }],
    ['karisik liste', 10, { env: 'test', hostlar: 'orappt01; orappp01.ornek.invalid' }],
    ['IP ile', 10, { env: 'test', hostlar: '10.0.0.1' }],
    ['kalip', 10, { env: 'test', hostlar: 'ORAPPP*' }],
    ['aralik', 10, { env: 'test', hostlar: 'ORAPPP[01:02]' }],
    ['limit ile', 10, { env: 'test', hostlar: 'yeni3' }, { limit: 'all' }],
    ['coklu secim', 13, { env: ['test', 'prod'], hostlar: 'yeni4' }]
  ]) {
    const r = await dene(ali, no, v, ek);
    assert.equal(r.is, 0, ad);
    assert.equal(r.json.ocoRequired, true, `${ad}: ${r.metin}`);
  }
  assert.equal((await dene(ali, 10, { env: 'test', hostlar: 'ORAPPT01' })).is, 1, 'test sunucusu');
  const gecerli = { env: 'test', hostlar: 'ORAPPP01' };
  assert.equal((await dene(ali, 10, gecerli, { ocoNumber: '123' })).is, 1, 'gecerli OCO');
  const yeni = await dene(ali, 10, { env: 'test', hostlar: 'YOKSUNUCU01' });
  assert.equal(yeni.is, 1);
  assert.match(yeni.json.uyari, /YOKSUNUCU01/);
});

test('IK3 portal alanlari ve servis adi istekten alinmaz', async () => {
  const r = await dene(ali, 14, { OCO_Number: '999', requester_email: 'x@y.invalid', deger: 'a' });
  assert.equal(r.is, 1, r.metin);
  const giden = JSON.parse(t.isler.at(-1).govde.extra_vars);
  assert.equal(giden.deger, 'a');
  assert.ok(!('OCO_Number' in giden));
  assert.notEqual(giden.requester_email, 'x@y.invalid');
  await dene(ali, 11, { hostlar: 'ad' }, { templateName: 'Baska ad' });
  assert.match(JSON.stringify(t.smart.acilan.at(-1)), /Servis 11/);
});

test('IK4 onay geldiginde yetki yeniden sorulur', async () => {
  const erisim = (govde) =>
    t.istek(yonetici, 'POST', '/api/ansible/ss/items/s11/access', govde).then((r) => {
      assert.equal(r.kod, 200, r.metin);
    });
  let sira = 0;
  async function onayla(arada, beklenen, ad) {
    t.smart.durum = '50';
    sira += 1;
    const { json } = await dene(ali, 11, { hostlar: `onay${sira}` });
    await arada();
    t.smart.durum = '1000';
    const talep = await t.talepBekle(json.ticketId);
    // Yalniz bu talebin isi sayilir: onceki testten bekleyen talep de ayni yoklamada onaylanir.
    const acilan = t.isler.filter((i) => String(i.govde.extra_vars).includes(`"onay${sira}"`));
    assert.equal(acilan.length, beklenen, `${ad}: ${talep.status} ${talep.errorMessage}`);
    await t.ayarla({ ayar: { dizin: DIZIN, dizinKapali: false } });
    return talep;
  }
  const dizin = (ek) => () => t.ayarla({ ayar: ek });
  await onayla(() => {}, 1, 'yetki suruyor');
  await onayla(dizin({ dizinKapali: true }), 1, 'dizin okunamiyor: talep anindaki yetki');
  await onayla(dizin({ dizin: degistir('ali', { memberOf: [] }) }), 0, 'ekipten cikti');
  const kapali = degistir('ali', { userAccountControl: '514' });
  const talep = await onayla(dizin({ dizin: kapali }), 0, 'hesap kapandi');
  assert.match(talep.errorMessage, /başlatılmadı/);
  await onayla(() => erisim({ mode: 'kapali' }), 0, 'servis kapandi');
  await erisim({ mode: 'ekipler', groups: [EKIP] });
});

test('IK9 onay beklerken uygulama, namespace ya da islem yetkisi kalktiysa is baslamaz', async () => {
  const kisit = (anahtar) => ({ id: 1, anahtar, username: 'baskasi', group_dn: null });
  const ocp = { env: 'prod', tenant: 'kume', clusters: ['k1'], namespaces: ['ns-a'] };
  const durumlar = [
    [{ uygulama: 'ornek' }, null, 1],
    [{ uygulama: 'ornek' }, kisit('ornek'), 0],
    [{ ocp }, null, 1],
    [{ ocp }, kisit('kume/prod/k1/ns-a'), 0],
    [{ ocp: { ...ocp, apps: ['a1', 'a2'] } }, kisit('kume/prod/k1/ns-a/a3'), 1],
    [{ ocp: { ...ocp, apps: ['a1', 'a2'] } }, kisit('kume/prod/k1/ns-a/a2'), 0],
    [{ ssServis: false, sayfa: ['CryptoHub'] }, null, 1],
    [{ ssServis: false, sayfa: ['CryptoHub', 'cryptohub:node:degistir'] }, null, 0]
  ];
  let sira = 0;
  for (const [kaynak, kural, beklenen] of durumlar) {
    t.smart.durum = '50';
    sira += 1;
    const { json } = await dene(ali, 11, { hostlar: `kisit${sira}` });
    const { pendingLaunch } = (await t.ayarla()).talepler.find((x) => x.id === json.ticketId);
    pendingLaunch.talepEden = { ...pendingLaunch.talepEden, ...kaynak };
    await t.ayarla({
      ayar: { kisitlar: kural ? [kural] : [] },
      talep: json.ticketId,
      alanlar: { pendingLaunch }
    });
    t.smart.durum = '1000';
    const talep = await t.talepBekle(json.ticketId);
    const acilan = t.isler.filter((i) => String(i.govde.extra_vars).includes(`"kisit${sira}"`));
    assert.equal(acilan.length, beklenen, `${sira}: ${talep.status} ${talep.errorMessage}`);
    if (!beklenen) {
      assert.match(talep.errorMessage, /Onay geldi ama iş başlatılmadı/);
    }
  }
  await t.ayarla({ ayar: { kisitlar: [] } });
});

test('IK8 OpsX: ortami bos sunucu onaya duser; WAS talebi kendi baslatma adimlarindan gecer', async () => {
  const once = t.isler.length;
  const r = await t.istek(ali, 'POST', '/api/opsx/run', {
    platform: 'legacy',
    operation: 'restart',
    application: 'ornek',
    hosts: ['ORAPPP09'],
    serverConfigMap: { ORAPPP09: [{ name: 'ornek-1', jbossMajor: '7' }] }
  });
  assert.match(r.json.reason || '', /ortamı boş/, r.metin);
  assert.equal(t.isler.length, once);

  // Kilit tablosu bu tezgahta yok: WAS yolu kilitsiz is BASLATMAMALI (genel yol baslatirdi).
  t.smart.durum = '50';
  const { json } = await dene(ali, 11, { hostlar: 'wasyolu' });
  const talep = (await t.ayarla()).talepler.find((x) => x.id === json.ticketId);
  await t.ayarla({
    talep: json.ticketId,
    alanlar: {
      pendingLaunch: { ...talep.pendingLaunch, launchOncesi: 'opsx_was', wasIsi: WAS_ISI }
    }
  });
  t.smart.durum = '1000';
  // Kilit yazilamadi: is kesin baslamadi, talep acik kalir ve yeniden denenir.
  const son = await t.talepBekle(json.ticketId, (x) => /kilidi alınamadı/.test(x.errorMessage));
  assert.match(son.errorMessage, /^Onay alındı/);
  await t.ayarla({ talep: json.ticketId, alanlar: { status: 'CANCELLED' } });
  assert.equal(t.isler.length, once);
});

test('IK10 onay geldiginde veritabani kapaliysa onay kaybolmaz', async () => {
  t.smart.durum = '50';
  const { json } = await dene(ali, 11, { hostlar: 'dbkapali' });
  const { pendingLaunch } = (await t.ayarla()).talepler.find((x) => x.id === json.ticketId);
  // Uygulama yetkisi her baslatmada veritabanindan okunur.
  Object.assign(pendingLaunch.talepEden, { uygulama: 'ornek' });
  await t.ayarla({
    ayar: { dbKapali: true },
    talep: json.ticketId,
    alanlar: { pendingLaunch }
  });
  t.smart.durum = '1000';
  const acilan = () => t.isler.filter((i) => String(i.govde.extra_vars).includes('"dbkapali"'));
  const bekleyen = await t.talepBekle(json.ticketId, (x) => x.errorMessage);
  assert.match(bekleyen.errorMessage, /^Onay alındı, iş henüz başlatılamadı/);
  assert.equal(acilan().length, 0);
  await t.ayarla({ ayar: { dbKapali: false } });
  assert.equal((await t.talepBekle(json.ticketId)).status, 'LAUNCHED');
  assert.equal(acilan().length, 1);
});

test('IK11 servis ayarlari okunamadan is baslamaz; okununca bekleyen onayli talep TEK is acar', async () => {
  t.smart.durum = '50';
  const { json } = await dene(ali, 11, { hostlar: 'bekleyen' });
  const { id, ...talep } = (await t.ayarla()).talepler.find((x) => x.id === json.ticketId);
  const talepler = [talep, { ...talep, awxServerId: 2 }];
  const k = await tezgahAc({ ...KATALOG, envanter: [], ayarKapali: true, talepler });
  try {
    for (const no of [10, 11]) {
      const extraVars = { env: 'test', hostlar: 'k1' };
      const r = await k.istek(yonetici, 'POST', `/api/ansible/launch-ss/1/${no}`, { extraVars });
      assert.equal(r.kod, 424, r.metin);
      assert.match(r.json.error, /henüz okunamadı/);
    }
    // Form da "OCO ve Smart gerekmez" demez.
    assert.equal((await k.istek(yonetici, 'GET', '/api/ansible/survey/1/10')).kod, 424);
    k.smart.durum = '1000';
    const bekleyen = (await k.talepBekle(1, (x) => x.errorMessage)).errorMessage;
    assert.match(bekleyen, /yeniden denenecek: .*Self Servis listesi okunamadı/);
    // 2 numarali sunucu yalniz veritabaninda tanimli ve o da okunamadi.
    const sunucusuz = await k.talepBekle(2, (x) => x.errorMessage);
    assert.match(sunucusuz.errorMessage, /yeniden denenecek: /);
    assert.equal(k.isler.length, 0);
    await k.ayarla({ ayar: { ayarKapali: false } });
    assert.equal((await k.talepBekle(1)).status, 'LAUNCHED');
    assert.equal(k.isler.length, 1);
  } finally {
    await k.kapat();
  }
});

test('IK5 okunamayan bagimlilikta is baslamaz; ayni istek tek is acar', async () => {
  t.oco.bozuk = true;
  assert.equal((await dene(ali, 10, { env: 'prod', hostlar: 'k1' }, { ocoNumber: '124' })).is, 0);
  t.oco.bozuk = false;
  t.smart.bozuk = true;
  assert.equal((await dene(ali, 11, { hostlar: 'k2' })).is, 0);
  t.smart.bozuk = false;
  t.awxDurum.is = 'running';
  const once = t.isler.length;
  const v = { env: 'test', hostlar: 'k3' };
  await Promise.all(Array.from({ length: 20 }, () => dene(ali, 10, v)));
  assert.equal(t.isler.length - once, 1);
  t.awxDurum.is = 'successful';
});

test('IK6 kisi hesabi girer, servis hesabi girmez; acik oturum dizinle guncel kalir', async () => {
  const gir = (username) => t.istek(null, 'POST', '/api/auth/login', { username, password: sifre });
  for (const k of DIZIN) {
    const kisi = ['ali', 'servisci'].includes(k.sAMAccountName);
    assert.equal((await gir(k.sAMAccountName)).kod, kisi ? 200 : 401, k.sAMAccountName);
  }
  const cookie = (await gir('ali')).cerez.map((c) => c.split(';')[0]).join('; ');
  const ben = () => t.istek(null, 'GET', '/api/auth/me', undefined, { cookie });
  assert.deepEqual((await ben()).json.user.groups, [EKIP]);
  await t.ayarla({ ayar: { dizin: degistir('ali', { memberOf: [] }) } });
  assert.deepEqual((await ben()).json.user.groups, []);
  await t.ayarla({ ayar: { dizinKapali: true } });
  assert.equal((await ben()).kod, 200, 'dizine ulasilamazsa kimse atilmaz');
  const kapali = degistir('ali', { userAccountControl: '514' });
  await t.ayarla({ ayar: { dizin: kapali, dizinKapali: false } });
  assert.equal((await ben()).kod, 401);
  await t.ayarla({ ayar: { dizin: DIZIN } });
  assert.equal((await ben()).kod, 401, 'kapanan oturum geri gelmez');
});

test('IK7 sayfa yetkisi olmayan ya da oturumsuz istek hicbir uctan is acmaz', async () => {
  const govde = {
    platform: 'legacy',
    application: 'ornek',
    uygulama: 'ornek',
    hosts: ['ORAPPP01'],
    host: 'ORAPPP01',
    ip: '10.0.0.1',
    port: '443',
    templateId: 30,
    serverId: 1,
    env: 'test',
    all: true,
    consent: true,
    role: 'Admin'
  };
  const yazan = t.uclar.filter((u) => !['GET', 'HEAD'].includes(u.yontem));
  assert.ok(yazan.length > 200, `uc sayisi: ${yazan.length}`);
  const once = t.isler.length;
  const sayfasiz = { username: 'sayfasiz', authSource: 'yok' };
  for (const u of yazan) {
    const yol = u.yol.replaceAll(/:\w+\??/g, '1').replaceAll(/\*\w*|[{}]/g, '');
    await Promise.all([null, sayfasiz].map((k) => t.istek(k, u.yontem, yol, govde)));
    assert.equal(t.isler.length, once, `${u.yontem} ${u.yol} is acti`);
  }
  const yetkili = await t.istek(
    { username: 'yetkili', authSource: 'yok' },
    'POST',
    '/api/telnet/run',
    govde
  );
  assert.equal(t.isler.length, once + 1, `ters yon: ${yetkili.metin}`);
});
