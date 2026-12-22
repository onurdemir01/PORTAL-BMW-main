// server/audit/__tests__/veri-isleri.test.js - Veri Isleri: sablon kesfi, kosu ozeti, tazelik, tetik ve yetki.
//   VS1 playbook eslesmesi: segment sinirinda sonek (en az iki segment); proje kokunde dosya adi; yarim ad degil
//   VS2 kosu ozeti: calisan, son basarili, yeniden baslatilacak TAM kosu (zamanlanmis ya da hedefsiz; secimli ve
//       relaunch kosusu aday DEGIL, calisan aday degil)
//   VS3 tazelik: esik icinde taze, esik asilinca bayat, esik / zaman yoksa bilinmiyor
//   VS4 sablon cozumu sirasi: sabit > Playbook Kayitlari > kesif; birden cok aday belirsiz; hic aday yok bulunamadi;
//       sablon listesi okunamayan sunucu varken aday yoksa okunamadi (bulunamadi DEGIL)
//   VS5 tetik: modul 400, tarama olmayan 409, calisan varken 409 (yeniden baslatma YOK), tam kosu yoksa 409; basari
//       yolunda son TAM kosu relaunch edilir (extra_vars gonderilmez), kaynak ve denetim yazilir
//   VS6 router: Admin olmayan tetikleyemez (403, relaunch yok); okuma Admin olmayana sablon kimligi / aday vermez
//   VS7 sablon sabitleme: playbook eslesmezse 400 (yazilmaz); eslesirse kaydedilir; bos govde sabiti kaldirir
//   VS8 hedef karari (runner kosuHedefli): bos target_hosts (survey'in bos sorusu) tam kosudur; dolu deger, limit ve
//       ayrisamayan extra_vars hedeflidir
//   VS9 gece kosusu sayfadan itilince: son kosularin hepsi secimliyse son ZAMANLANMIS kosu ayrica okunur ve tetik
//       onu yeniden baslatir; tam kosu ilk sayfadaysa ikinci okuma yapilmaz

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const {
  createVeriIsleri,
  routerKur,
  playbookEslesir,
  kosuOzeti,
  tazelik,
  herkeseAcik
} = require('../veri-isleri.cjs');

const SAAT = 60 * 60 * 1000;
const SIMDI = Date.parse('2026-12-09T12:00:00Z');

const IS_AWX = {
  id: 'nginx_audit',
  ad: 'Nginx Audit',
  alan: 'Nginx Denetim',
  playbooklar: ['bmw_nginx/nginx_audit/nginx_audit.yml'],
  tablolar: ['TBMWANS.Nginx_Audit_Hosts'],
  ekranlar: [{ ad: 'Denetim', yol: '/denetim' }],
  zamanlama: 'Günde bir',
  bayatSaat: 36,
  tetik: { tur: 'awx' },
  onay: 'Tüm filo.'
};
const IS_KAYIT = {
  ...IS_AWX,
  id: 'nginx_cis_scan',
  kayitAnahtari: 'nginx_cis_scan',
  playbooklar: ['bmw_nginx/nginx_cis/nginx_cis_scan.yml']
};
const IS_MODUL = {
  ...IS_AWX,
  id: 'server_hub_ear_envanter',
  tetik: { tur: 'modul', ekran: '/server-hub', not: 'Koşu başlat' }
};
const IS_YOK = { ...IS_AWX, id: 'certificate_db_updater', tetik: { tur: 'yok', sebep: 'survey' } };

const kosu = (id, status, launchType, hedefli, finished = '2026-12-09T02:00:00Z') => ({
  id,
  status,
  launchType,
  started: finished,
  finished,
  hedefli
});

function sahte({
  isler = [IS_AWX],
  sablonlar = [[{ id: 41, name: 'Nginx Audit', playbook: 'nginx_audit/nginx_audit.yml' }]],
  okunamayan = [],
  kosular = [kosu(900, 'successful', 'scheduled', false)],
  zamanli = [],
  zamanliHata = null,
  sabit = null,
  kayit = { templateId: null, serverId: null },
  ozet = { playbook: 'nginx_audit/nginx_audit.yml', name: 'Nginx Audit' }
} = {}) {
  const cagri = { relaunch: [], ayar: [], sil: [], denetim: [], kosuOku: [] };
  const sunucular = sablonlar.map((_, i) => ({ id: i + 1, name: `awx${i + 1}` }));
  const runner = {
    getServers: () => sunucular,
    listTemplatesForServer: async (s) => {
      if (okunamayan.includes(s.id)) {
        throw new Error('baglanti yok');
      }
      return sablonlar[s.id - 1];
    },
    listTemplateRunsOnServer: async (_s, _t, opts = {}) => {
      cagri.kosuOku.push(opts.launchType || null);
      if (opts.launchType === 'scheduled' && zamanliHata) {
        throw new Error(zamanliHata);
      }
      return opts.launchType === 'scheduled' ? zamanli : kosular;
    },
    relaunchJobOnServer: async (serverId, jobId, opts) => {
      cagri.relaunch.push({ serverId, jobId, opts });
      return { jobId: 1001, status: 'pending' };
    },
    getJobStatusOnServer: async () => ({ status: 'running' }),
    getTemplateSummaryOnServer: async () => ozet
  };
  const vi = createVeriIsleri({
    katalog: () => isler,
    runner,
    ayarlar: {
      getSettingStrict: async () => (sabit ? JSON.stringify(sabit) : null),
      setSetting: async (k, v) => cagri.ayar.push([k, v]),
      deleteSetting: async (k) => cagri.sil.push(k)
    },
    kayit: async () => kayit,
    kullanici: (req) => req.kullanici,
    denetim: (req, eylem, ayrinti) => cagri.denetim.push({ eylem, ayrinti }),
    simdi: () => SIMDI
  });
  return { vi, cagri };
}

const istek = (rol = 'Admin') => ({ kullanici: { username: 'u1', role: rol } });

test('VS1 playbook eslesmesi', () => {
  const k = 'bmw_nginx/nginx_audit/nginx_audit.yml';
  assert.equal(playbookEslesir('nginx_audit/nginx_audit.yml', k), true);
  assert.equal(playbookEslesir('bmw_nginx/nginx_audit/nginx_audit.yml', k), true);
  assert.equal(playbookEslesir('./nginx_audit/nginx_audit.yml', k), true);
  assert.equal(playbookEslesir('nginx_audit.yml', k), true, 'proje kokunde dosya adi');
  assert.equal(playbookEslesir('baska/nginx_audit.yml', k), false, 'farkli dizin');
  assert.equal(playbookEslesir('x_nginx_audit/nginx_audit.yml', k), false, 'yarim segment');
  assert.equal(playbookEslesir('', k), false);
});

test('VS2 kosu ozeti: calisan, son basarili, yeniden baslatilacak tam kosu', () => {
  const o = kosuOzeti([
    kosu(10, 'running', 'manual', false, null),
    kosu(9, 'successful', 'manual', true),
    kosu(8, 'failed', 'relaunch', false),
    kosu(7, 'successful', 'scheduled', false),
    kosu(6, 'successful', 'manual', false)
  ]);
  assert.equal(o.calisan.id, 10);
  assert.equal(o.son.id, 10);
  assert.equal(o.sonBasarili.id, 9);
  assert.equal(o.yenidenCalistirilacak.id, 7, 'secimli (9) ve relaunch (8) aday degil');
  const elle = kosuOzeti([kosu(5, 'failed', 'manual', false)]);
  assert.equal(elle.yenidenCalistirilacak.id, 5, 'hedefsiz elle kosu da tam kosudur');
  assert.equal(kosuOzeti([kosu(4, 'successful', 'manual', true)]).yenidenCalistirilacak, null);
  assert.equal(kosuOzeti([]).son, null);
});

test('VS3 tazelik', () => {
  assert.equal(tazelik('2026-12-09T02:00:00Z', 36, SIMDI), 'taze');
  assert.equal(tazelik('2026-12-07T02:00:00Z', 36, SIMDI), 'bayat');
  assert.equal(tazelik('2026-12-09T02:00:00Z', null, SIMDI), 'bilinmiyor');
  assert.equal(tazelik(null, 36, SIMDI), 'bilinmiyor');
  assert.equal(tazelik('2026-12-09T00:00:00Z', 12, SIMDI), 'taze');
  assert.equal(tazelik(new Date(SIMDI - 13 * SAAT).toISOString(), 12, SIMDI), 'bayat');
});

test('VS4 sablon cozumu sirasi ve durumlari', async () => {
  assert.deepEqual(await sahte({ sabit: { serverId: 2, templateId: 77 } }).vi.sablonCoz(IS_AWX), {
    durum: 'hazir',
    kaynak: 'sabit',
    serverId: 2,
    templateId: 77
  });
  const kayitli = await sahte({ kayit: { templateId: 55, serverId: 1 } }).vi.sablonCoz(IS_KAYIT);
  assert.equal(kayitli.kaynak, 'kayit');
  assert.equal(kayitli.templateId, 55);
  const kesif = await sahte().vi.sablonCoz(IS_AWX);
  assert.equal(kesif.kaynak, 'kesif');
  assert.equal(kesif.templateId, 41);
  const iki = await sahte({
    sablonlar: [
      [{ id: 41, name: 'A', playbook: 'nginx_audit/nginx_audit.yml' }],
      [{ id: 42, name: 'B', playbook: 'bmw_nginx/nginx_audit/nginx_audit.yml' }]
    ]
  }).vi.sablonCoz(IS_AWX);
  assert.equal(iki.durum, 'belirsiz');
  assert.deepEqual(
    iki.adaylar.map((a) => a.templateId),
    [41, 42]
  );
  const yok = await sahte({
    sablonlar: [[{ id: 1, name: 'x', playbook: 'baska/x.yml' }]]
  }).vi.sablonCoz(IS_AWX);
  assert.equal(yok.durum, 'bulunamadi');
  const okunamadi = await sahte({
    sablonlar: [[{ id: 1, name: 'x', playbook: 'baska/x.yml' }], []],
    okunamayan: [2]
  }).vi.sablonCoz(IS_AWX);
  assert.equal(
    okunamadi.durum,
    'okunamadi',
    'okunamayan sunucu varken aday yoksa "bulunamadi" denmez'
  );
});

test('VS5 tetik kurallari', async () => {
  const durum = async (o, is, kod) => {
    const { vi, cagri } = sahte(o);
    await assert.rejects(vi.calistir(is.id, istek()), (e) => e.status === kod);
    assert.equal(cagri.relaunch.length, 0, 'reddedilen tetik AWX e gitti');
  };
  await durum({ isler: [IS_MODUL] }, IS_MODUL, 400);
  await durum({ isler: [IS_YOK] }, IS_YOK, 409);
  await durum(
    {
      kosular: [
        kosu(11, 'running', 'manual', false, null),
        kosu(10, 'successful', 'scheduled', false)
      ]
    },
    IS_AWX,
    409
  );
  await durum({ kosular: [kosu(10, 'successful', 'manual', true)] }, IS_AWX, 409);
  await durum({ sablonlar: [[]] }, IS_AWX, 409);

  const { vi, cagri } = sahte({
    kosular: [kosu(12, 'successful', 'manual', true), kosu(10, 'successful', 'scheduled', false)]
  });
  const r = await vi.calistir('nginx_audit', istek());
  assert.equal(r.jobId, 1001);
  assert.equal(cagri.relaunch.length, 1);
  assert.equal(cagri.relaunch[0].jobId, 10, 'secimli kosu degil, son tam kosu yeniden baslatildi');
  assert.equal(cagri.relaunch[0].opts.kaynak, 'Veri İşleri › Nginx Audit');
  assert.equal(cagri.relaunch[0].opts.kullanici.username, 'u1');
  assert.equal(
    Object.hasOwn(cagri.relaunch[0].opts, 'extraVars'),
    false,
    'istemci degiskeni AWX e gitmez'
  );
  assert.deepEqual(
    cagri.denetim.map((d) => d.eylem),
    ['veri_isi_calistir']
  );
});

async function sunucu(vi) {
  const app = express();
  app.use((req, _res, next) => {
    req.kullanici = { username: 'u1', role: req.get('x-rol') || 'User' };
    next();
  });
  app.use(
    '/api/veri-isleri',
    routerKur(vi, {
      requireAuth: (_req, _res, next) => next(),
      requireAdmin: (req, res, next) =>
        req.kullanici.role === 'Admin' ? next() : res.status(403).json({ ok: false }),
      kullanici: (req) => req.kullanici
    })
  );
  const s = http.createServer(app);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}/api/veri-isleri`, kapat: () => s.close() };
}

test('VS6 router: Admin olmayan tetikleyemez; okuma sablon kimligi vermez', async (t) => {
  const { vi, cagri } = sahte();
  const s = await sunucu(vi);
  t.after(s.kapat);
  const r = await fetch(`${s.url}/nginx_audit/calistir`, {
    method: 'POST',
    headers: { 'x-rol': 'User' }
  });
  assert.equal(r.status, 403);
  assert.equal(cagri.relaunch.length, 0);
  const kullanici = await (await fetch(s.url, { headers: { 'x-rol': 'User' } })).json();
  assert.equal(kullanici.admin, false);
  assert.deepEqual(kullanici.isler[0].sablon, { durum: 'hazir' });
  const admin = await (await fetch(s.url, { headers: { 'x-rol': 'Admin' } })).json();
  assert.equal(admin.isler[0].sablon.templateId, 41);
  assert.equal(admin.isler[0].tazelik, 'taze');
  const tetik = await fetch(`${s.url}/nginx_audit/calistir`, {
    method: 'POST',
    headers: { 'x-rol': 'Admin' }
  });
  assert.equal(tetik.status, 200);
  assert.equal(cagri.relaunch.length, 1);
});

test('VS7 sablon sabitleme', async () => {
  const yanlis = sahte({ ozet: { playbook: 'baska/x.yml', name: 'X' } });
  await assert.rejects(
    yanlis.vi.sablonSabitle('nginx_audit', { serverId: 1, templateId: 9 }, istek()),
    (e) => e.status === 400
  );
  assert.equal(yanlis.cagri.ayar.length, 0);
  const dogru = sahte();
  await dogru.vi.sablonSabitle('nginx_audit', { serverId: 1, templateId: 9 }, istek());
  assert.deepEqual(dogru.cagri.ayar, [
    ['veri_isi_sablon:nginx_audit', '{"serverId":1,"templateId":9}']
  ]);
  await dogru.vi.sablonSabitle('nginx_audit', null, istek());
  assert.deepEqual(dogru.cagri.sil, ['veri_isi_sablon:nginx_audit']);
  await assert.rejects(
    dogru.vi.sablonSabitle('nginx_audit', { serverId: 'x', templateId: 9 }, istek()),
    (e) => e.status === 400
  );
});

test('VS8 hedef karari: bos target_hosts tam kosudur', () => {
  const { _kosuHedefli: hedefli } = require('../../ansible/runner.cjs');
  assert.equal(hedefli('', { target_hosts: '', rc_faz: 'once' }), false, 'bos survey sorusu');
  assert.equal(hedefli(null, '{"target_hosts": "  "}'), false, 'bosluk');
  assert.equal(hedefli(null, { target_hosts: [] }), false, 'bos dizi');
  assert.equal(hedefli(null, { target_hosts: null }), false);
  assert.equal(hedefli(null, ''), false);
  assert.equal(hedefli(null, null), false);
  assert.equal(hedefli(null, { target_hosts: 'h1,h2' }), true);
  assert.equal(hedefli(null, '{"hostname": "h1"}'), true);
  assert.equal(hedefli(null, { hosts: ['h1'] }), true);
  assert.equal(hedefli('h1', {}), true, 'limit');
  assert.equal(hedefli(null, '{bozuk'), true, 'ayrisamayan hedefli sayilir');
  assert.equal(hedefli(null, '[1]'), true);
});

test('VS9 gece kosusu sayfadan itilince zamanlanmis kosu ayrica okunur', async () => {
  const secimli = [
    kosu(30, 'successful', 'manual', true),
    kosu(29, 'successful', 'relaunch', false),
    kosu(28, 'failed', 'manual', true)
  ];
  const s1 = sahte({ kosular: secimli, zamanli: [kosu(12, 'successful', 'scheduled', false)] });
  const r = await s1.vi.calistir('nginx_audit', istek());
  assert.equal(r.yenidenBaslatilan.id, 12);
  assert.equal(s1.cagri.relaunch[0].jobId, 12);
  assert.deepEqual(s1.cagri.kosuOku, [null, 'scheduled']);
  const s2 = sahte({ kosular: secimli });
  await assert.rejects(
    s2.vi.calistir('nginx_audit', istek()),
    (e) => e.status === 409 && e.kod === 'tam_kosu_yok'
  );
  const s3 = sahte();
  await s3.vi.calistir('nginx_audit', istek());
  assert.deepEqual(s3.cagri.kosuOku, [null], 'tam kosu ilk sayfada: ikinci okuma yok');
});

// VS10 (2026-12-17): zamanlanmis kosu okumasi ikinci bir istektir; dusmesi ilk listeyi "okunamadi" yapmaz.
test('VS10 zamanlanmis kosu okunamazsa satir dusmez, sebep soylenir', async () => {
  const s = sahte({
    kosular: [kosu(30, 'successful', 'manual', true)],
    zamanliHata: 'AWX zaman asimi'
  });
  const [satir] = await s.vi.liste({ taze: true });
  assert.equal(satir.kosuOkunamadi, undefined);
  assert.equal(satir.kosu.sonBasarili.id, 30);
  assert.equal(satir.zamanliOkunamadi, 'AWX zaman asimi');
  await assert.rejects(
    s.vi.calistir('nginx_audit', istek()),
    (e) => e.status === 409 && e.kod === 'zamanli_okunamadi' && /AWX zaman asimi/.test(e.message)
  );
  assert.equal(s.cagri.relaunch.length, 0);
});

// VS11 (2026-12-22): ham AWX hatasi Admin olmayana gitmez, ama ekran "kosu yok" da dememeli (SonKosu bu alana bakar).
test('VS11 Admin olmayana giden satirda ham AWX hatasi yok, "okunamadi" bilgisi var', () => {
  const satir = { id: 'nginx_audit', kosu: null, tazelik: 'bilinmiyor' };
  const hazir = { ...satir, sablon: { durum: 'hazir', serverId: 1, templateId: 41 } };
  assert.deepEqual(
    herkeseAcik({ ...hazir, kosuOkunamadi: 'ham hata', zamanliOkunamadi: 'ham hata' }),
    {
      ...satir,
      sablon: { durum: 'hazir' },
      kosuOkunamadi: 'AWX hatası'
    }
  );
  assert.deepEqual(herkeseAcik(hazir), { ...satir, sablon: { durum: 'hazir' } });
});
