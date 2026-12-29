'use strict';
// UC-YETKI MATRISI — portalin HER ucu oturumsuz cagrida reddediliyor mu (dinamik).
//
// route-auth-order.test.js kaynak metnine bakar: `router.use(requireAuth)` satirindan once
// tanimlanan ucu yakalar. Ama bir modulun hic kapisi yoksa, kapi bir kosula baglanmissa ya da
// uc baska bir yerden baglanmissa metin bekcisi bunu goremez. Bu bekci davranisi olcer:
//   * sunucu GERCEK bir alt surecte, DB'siz ve tum modulleriyle acilir (acilis-on.cjs);
//   * Express yigininden butun uclar cikarilir (uc-listesi-on.cjs);
//   * her uc oturumsuz cagrilir. Ret = 401, 403 ya da nginx-red'in 409'u (upstreamStatus 401/403).
//     Ret DISINDA yanit veren her uc ANONIM_IZINLI'da adiyla ve gerekcesiyle yazili olmali.
// Origin basligi gonderilmez: CSRF koken kontrolu (origin-kontrolu.cjs) basliksiz istegi gecirir,
// yani 403 koken kontrolunden gelemez; ret kimlik kapisinindir.
//   UY1 sunucu tum modulleriyle acilir, uc listesi kor degil (taban sayi + farkli baglama bicimleri)
//   UY2 her uc oturumsuz reddedilir ya da izin listesindedir
//   UY3 izin listesi bayat degil: her girdi var ve gercekten oturumsuz yanit veriyor
//   UY4 oturumu olan ama HICBIR sayfa yetkisi olmayan User: yanit veren her uc YETKISIZ_IZINLI'dadir
//   UY5 sekmeli sayfada (Performance, Nginx Hub, Denetim, Server Hub) sekmesi kapali kullanici sekmenin verisini
//       alamaz; her sekme en az bir uc acar. Yalniz ekranda gizlenen sekme kapi degildir
//   UY6 kapi fazla siki degil: yalniz ilgili sayfasi / sekmesi acik kullanici, o ekranin cagirdigi uca ulasir
//   UY7 hicbir okuma ucu iki ayri yetki istemez (verilen sayfa ya da sekme tek basina calisir)
// UY4-7'de gorunurluk motoru calisir: ogeler gercek kayittan (ELEMENT_SEED), hepsi varsayilan KAPALI, izinler
// sinama kullanicilarina kural olarak verilir (gorunurluk-on.cjs). Boylece kayitsiz ogeye bagli, hic kapanmayan
// bir kapi da yakalanir (kayitsiz oge GORUNUR sayilir).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { _ELEMENT_SEED } = require('../db/mssql-setup.cjs');

const KOK = path.join(__dirname, '..', '..');
const ACILIS_SURESI_MS = 90_000;
const GECEN = ['PATH', 'HOME', 'TMPDIR', 'SystemRoot', 'NODE_V8_COVERAGE'];

// Oturumsuz cagrida ret disinda yanit verebilen uclar. Yeni bir uc buraya ancak gerekcesiyle girer.
const ANONIM_IZINLI = new Map([
  ['GET /api/health', 'yoklama (yuk dengeleyici / izleme); ayrinti vermez'],
  ['GET /api/ansible/health', 'yoklama; oturumsuz yalniz {ok, service} (saglik-yaniti SY5)'],
  ['GET /api/inventory/health', 'yoklama; oturumsuz yalniz {ok, service} (saglik-yaniti SY1)'],
  ['GET /api/logx/health', 'yoklama; oturumsuz yalniz {ok, service} (saglik-yaniti SY5)'],
  ['GET /api/selfservice/health', 'yoklama; sabit {ok, service}'],
  ['GET /api/auth/session-policy', 'giris ekrani oturum suresi kuralini oturumdan once okur'],
  ['POST /api/auth/login', 'giris'],
  ['POST /api/auth/logout', 'cikis; oturumsuz cagri hicbir sey degistirmez'],
  ['GET /api/branding/favicon', 'giris ekrani markasi (index.html <link rel="icon">)'],
  ['GET /api/branding/logo', 'giris ekrani markasi (PortalLogo); yoksa 404'],
  ['GET /api/branding/meta', 'giris ekrani markasi: hangi slot ozel (icerik yok)']
]);

// Hicbir sayfa yetkisi olmadan da (yalniz oturumla) yanit verebilen uclar. Yeni bir uc buraya ancak gerekcesiyle
// girer; gerekce islevin KODUNDAN ve ucu cagiran ekrandan dogrulanir.
const SAGLIK = 'yapilandirma durumu; adres ve sir yok';
const KENDI = 'yalniz kendi kaydi; "Taleplerim" paneli her ekranda acik';
const OTURUM = 'yalniz kendi oturumu';
const YETKISIZ_IZINLI = new Map([
  ['GET /api/auth/me', OTURUM],
  ['GET /api/auth/session', OTURUM],
  ['POST /api/auth/session/extend', OTURUM],
  ['GET /api/auth/sessions', OTURUM],
  ['DELETE /api/auth/sessions', OTURUM],
  ['DELETE /api/auth/sessions/:id', OTURUM],
  ['GET /api/auth/prefs', 'yalniz kendi tercihleri'],
  ['PUT /api/auth/prefs', "yalniz kendi tercihleri; 'guvenlik.' onekli anahtar yazilmaz"],
  ['GET /api/users/online', 'ust cubuktaki cevrimici listesi; her ekranda'],
  ['GET /api/users/avatar/:username', 'ust cubuktaki fotograf; her ekranda'],
  ['GET /api/ai-analyst/health', SAGLIK],
  ['GET /api/dynatrace/health', SAGLIK],
  ['GET /api/instana/health', SAGLIK],
  ['GET /api/splunk/health', SAGLIK],
  ['GET /api/ansible/history', 'yalniz kendi isleri (kullanici adi sorguda)'],
  ['GET /api/ansible/ss/job-status/:serverId/:jobId', 'yalniz kendi isi (is-sahipligi.cjs)'],
  ['GET /api/ansible/ss/smart-ticket/:id/detail', KENDI],
  ['GET /api/ansible/ss/smart-ticket/:id/status', KENDI],
  ['POST /api/ansible/ss/smart-ticket/:id/cancel', KENDI],
  ['GET /api/ansible/ss/smart-tickets/mine', KENDI],
  [
    'GET /api/veri-isleri',
    'ekranlarin veri tazeligi; Admin olmayana sablon / sunucu / ham hata yok (VS11)'
  ],
  ['GET /api/visibility/explain', 'yalniz kendi erisimi; baskasi ve kural listesi Admin (VR5)'],
  ['GET /api/visibility/nav-groups', 'menu yapisi'],
  ['GET /api/visibility/resolved', 'yalniz kendi gorunurlugu'],
  ['GET /api/visibility/version', 'menu tazeligi']
]);

// Sekmeli bir sayfanin YALNIZ sayfa yetkisiyle (hicbir sekme yokken) yanit veren uclari.
const SEKMESIZ_IZINLI = new Map([
  ['GET /api/dynatrace/environments', 'Performance: dort sekmenin ortak ortam listesi'],
  ['GET /api/nginx-console/hosts', 'Nginx Hub: sekmelerin ortak sunucu listesi']
]);

// Kendi basina uc acmayan sekmeler. Bunlarin disinda bir sekme hicbir ucu acmiyorsa yalniz ekranda gizleniyordur.
const SERVER_HUB = 'Server Hub uclari yalniz Admin';
const UCSUZ_SEKMELER = new Map([
  ['tab:serverhub:topluautostart', SERVER_HUB],
  ['tab:serverhub:toplurestart', SERVER_HUB],
  ['tab:serverhub:eartemizlik', SERVER_HUB],
  ['tab:serverhub:kopyadurumu', SERVER_HUB],
  ['tab:nginx:dashboard', 'verisi sayfa duzeyi sunucu listesi (/hosts)'],
  ['tab:nginx:instances', 'verisi sayfa duzeyi sunucu listesi (/hosts)']
]);

// Kapi FAZLA siki da olmasin: yalniz bu sayfasi / sekmesi olan kullanici, ekranin cagirdigi uca ulasir.
const SAYFA_UCLARI = [
  ['Nöbet', 'GET /api/nobetci/list'],
  ['Nöbet', 'GET /api/nobetci/today'],
  ['Nöbet', 'GET /api/links'],
  ['Self Service', 'GET /api/nobetci/today'],
  ['Self Service', 'GET /api/ansible/ss/items'],
  ['Self Service', 'GET /api/ansible/survey/:serverId/:templateId'],
  ['Self Service', 'POST /api/ansible/launch-ss/:serverId/:templateId'],
  ['Self Service', 'POST /api/ansible/ss/oco/validate'],
  ['CryptoHub', 'POST /api/ansible/ss/oco/validate'],
  ['Ansible', 'GET /api/ansible/servers'],
  ['Ansible', 'GET /api/ansible/awx/recent-jobs'],
  ['tab:nginx:envanter', 'GET /api/denetim/nginx-inventory'],
  ['tab:nginx:audit', 'GET /api/denetim/nginx-audit'],
  ['tab:nginx:api', 'GET /api/denetim/nginx-api'],
  ['tab:nginx:rvpsecim', 'GET /api/nginx-console/rvp-alt-aglari'],
  ['tab:denetim:degisim', 'GET /api/inventory/history/tables']
];

// Sinama kullanicilari: motorun gercek kurallariyla (kullanici kurali) yalniz bir ogeyi ve onun ust ogelerini gorur.
const HICBIRI = 'gorur-hicbiri';
const HEPSI = 'gorur-hepsi';
const yalnizGoren = (oge) => `gorur-${Buffer.from(oge).toString('hex')}`;
const OGELER = new Map(_ELEMENT_SEED.map((o) => [o.element_key, o]));

function gorunurlukVerisi() {
  const kurallar = [];
  const ver = (kim, oge) =>
    kurallar.push({ element_key: oge, principal_type: 'user', principal_id: kim, allow: 1 });
  for (const { element_key: oge } of _ELEMENT_SEED) {
    ver(HEPSI, oge);
    for (let k = oge; OGELER.has(k); k = OGELER.get(k).parent_key) {
      ver(yalnizGoren(oge), k);
    }
  }
  const ogeler = _ELEMENT_SEED.map((o) => ({
    ...o,
    enabled: 1,
    default_visible: 0,
    metadata: o.metadata ? JSON.stringify(o.metadata) : null
  }));
  return { ogeler, kurallar };
}

// Kor kalma korumasi (boyut kapisi degil): yigin gezintisi bozulursa test bos gecmesin.
const EN_AZ_UC = 500;
// Farkli baglama bicimleri: dogrudan app, modul yonlendiricisi, ic ice alt yonlendirici.
const NOBETCI_UCLAR = ['GET /api/health', 'GET /api/admin/system-config', 'GET /api/auth/me'];

const durum = { port: null, uclar: [], cikti: '', cocuk: null, bitti: null };

test.before(async () => {
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'uc-yetki-'));
  const listeDosyasi = path.join(gecici, 'uclar.json');
  const gorunurlukDosyasi = path.join(gecici, 'gorunurluk.json');
  fs.writeFileSync(gorunurlukDosyasi, JSON.stringify(gorunurlukVerisi()));
  const ortam = {
    SESSION_STORE: 'memory',
    PORT: '0',
    NODE_ENV: 'development',
    LOG_DIR: path.join(gecici, 'log'),
    API_RATE_LIMIT_PER_MIN: '100000',
    KURUM_AYAR_DOSYASI: path.join(KOK, 'deploy', 'kurum-ayari.ornek.json'),
    UC_LISTESI_DOSYA: listeDosyasi,
    GORUNURLUK_DOSYA: gorunurlukDosyasi
  };
  for (const ad of GECEN.filter((a) => process.env[a] !== undefined)) {
    ortam[ad] = process.env[ad];
  }
  const onYukler = [
    'acilis-on.cjs',
    'oturum-on.cjs',
    'gorunurluk-on.cjs',
    'uc-listesi-on.cjs'
  ].flatMap((f) => ['-r', path.join(__dirname, 'fixtures', f)]);
  durum.cocuk = spawn(process.execPath, [...onYukler, path.join(KOK, 'server', 'index.cjs')], {
    cwd: KOK,
    env: ortam,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  durum.bitti = new Promise((resolve) => durum.cocuk.on('exit', resolve));
  await new Promise((resolve, reject) => {
    const sure = setTimeout(
      () => reject(new Error(`sunucu acilmadi:\n${durum.cikti}`)),
      ACILIS_SURESI_MS
    );
    const bak = (parca) => {
      durum.cikti += parca;
      const port = /\[acilis-on\] port (\d+)/.exec(durum.cikti);
      if (port && /\[uc-listesi\] \d+/.test(durum.cikti)) {
        clearTimeout(sure);
        durum.port = Number(port[1]);
        resolve();
      }
    };
    durum.cocuk.stdout.setEncoding('utf8').on('data', bak);
    durum.cocuk.stderr.setEncoding('utf8').on('data', bak);
    durum.bitti.then(() => {
      clearTimeout(sure);
      reject(new Error(`sunucu kapandi:\n${durum.cikti}`));
    });
  });
  durum.uclar = JSON.parse(fs.readFileSync(listeDosyasi, 'utf8'));
  fs.rmSync(gecici, { recursive: true, force: true });
});

test.after(async () => {
  if (durum.cocuk && durum.cocuk.exitCode === null) {
    durum.cocuk.kill('SIGTERM');
    await durum.bitti;
  }
});

const anahtar = (u) => `${u.yontem} ${u.yol}`;

function somutla(yol) {
  return yol
    .replaceAll(/:(\w+)\??/g, (_, ad) => (/id|no|num|sira/i.test(ad) ? '1' : 'x'))
    .replaceAll(/\*\w*/g, 'x')
    .replaceAll(/[{}]/g, '');
}

async function cagir(u, basliklar = {}) {
  const govdeli = !['GET', 'HEAD'].includes(u.yontem);
  const r = await fetch(`http://127.0.0.1:${durum.port}${somutla(u.yol)}`, {
    method: u.yontem,
    redirect: 'manual',
    headers: { ...basliklar, ...(govdeli ? { 'Content-Type': 'application/json' } : {}) },
    body: govdeli ? '{}' : undefined,
    signal: AbortSignal.timeout(10_000)
  });
  const metin = await r.text();
  let ust = null;
  try {
    ust = JSON.parse(metin)?.upstreamStatus ?? null;
  } catch {
    ust = null;
  }
  return { kod: r.status, ust, motorYok: metin.includes('Görünürlük servisi') };
}

const oturumsuzCagir = (u) => cagir(u);
const kisiCagir = (kim, u) =>
  cagir(u, {
    'x-sinama-oturum': Buffer.from(JSON.stringify({ username: kim })).toString('base64url')
  });

/** Bu kullaniciya yanit veren uclar. Motor okunamazsa kapali SAYILMAZ, test duser (kapi sinanmamis olur). */
async function acikUclar(kim, uclar) {
  const acik = [];
  for (const u of uclar) {
    const y = await kisiCagir(kim, u);
    assert.equal(y.motorYok, false, `${anahtar(u)}: gorunurluk motoru okunamadi, kapi sinanamadi`);
    if (!reddedildi(y)) {
      acik.push(anahtar(u));
    }
  }
  return acik;
}

function reddedildi({ kod, ust }) {
  return kod === 401 || kod === 403 || (kod === 409 && (ust === 401 || ust === 403));
}

test('UY1 sunucu tum modulleriyle acilir, uc listesi kor degil', (t) => {
  t.diagnostic(`uc sayisi: ${durum.uclar.length}`);
  assert.doesNotMatch(durum.cikti, /baslatilamadi \(atlandi\)/, 'atlanan modulun uclari sinanmaz');
  assert.ok(
    durum.uclar.length >= EN_AZ_UC,
    `uc sayisi ${durum.uclar.length} < ${EN_AZ_UC}: yigin gezintisi kor`
  );
  const listede = new Set(durum.uclar.map(anahtar));
  for (const n of NOBETCI_UCLAR) {
    assert.ok(listede.has(n), `${n} uc listesinde yok`);
  }
});

test('UY2 her uc oturumsuz reddedilir ya da gerekceli izin listesindedir', async (t) => {
  const ihlaller = [];
  let sayac = 0;
  for (const u of durum.uclar) {
    if (ANONIM_IZINLI.has(anahtar(u))) {
      continue;
    }
    const y = await oturumsuzCagir(u);
    sayac += 1;
    if (!reddedildi(y)) {
      ihlaller.push(`${anahtar(u)} -> ${y.kod}${y.ust ? '/' + y.ust : ''}`);
    }
  }
  t.diagnostic(`oturumsuz cagrilan: ${sayac}`);
  assert.deepEqual(
    ihlaller,
    [],
    'oturumsuz yanit veren uclar (kimlik kapisi ekle ya da gerekceyle izin listesine yaz)'
  );
});

test('UY3 izin listesi bayat degil: her girdi var ve oturumsuz yanit veriyor', async () => {
  const uclar = new Map(durum.uclar.map((u) => [anahtar(u), u]));
  for (const ad of ANONIM_IZINLI.keys()) {
    assert.ok(uclar.has(ad), `${ad} artik yok: izin listesinden cikar`);
    const y = await oturumsuzCagir(uclar.get(ad));
    assert.ok(!reddedildi(y), `${ad} artik oturum istiyor (${y.kod}): izin listesinden cikar`);
  }
});

const korumali = () => durum.uclar.filter((u) => !ANONIM_IZINLI.has(anahtar(u)));

test('UY4 sayfa yetkisi olmayan oturum: yanit veren uc gerekceli listededir, liste bayat degil', async (t) => {
  const ben = await kisiCagir(HICBIRI, { yontem: 'GET', yol: '/api/visibility/resolved' });
  assert.equal(ben.kod, 200, 'sinama oturumu kurulamadi: test kor');
  const acik = await acikUclar(HICBIRI, korumali());
  t.diagnostic(`acik: ${acik.length} / ${korumali().length}`);
  assert.deepEqual(
    acik.filter((a) => !YETKISIZ_IZINLI.has(a)),
    [],
    'yalniz oturumla yanit veren uclar (sayfa / Admin kapisi ekle ya da gerekceyle listeye yaz)'
  );
  assert.deepEqual(
    [...YETKISIZ_IZINLI.keys()].filter((a) => !acik.includes(a)),
    [],
    'artik kapali ya da yok: listeden cikar'
  );
});

test('UY5 sekme sunucuda da kapanir: sekmesi kapali kullaniciya sayfanin sekme verisi acilmaz', async (t) => {
  const sekmeler = _ELEMENT_SEED.filter((o) => o.element_type === 'tab');
  const okuyan = korumali().filter((u) => u.yontem === 'GET');
  const hepsi = new Set(await acikUclar(HEPSI, okuyan));
  const sekmesiz = [];
  const ucsuz = [];
  for (const sayfa of new Set(sekmeler.map((o) => o.parent_key))) {
    const sayfayla = (await acikUclar(yalnizGoren(sayfa), korumali())).filter(
      (a) => !YETKISIZ_IZINLI.has(a)
    );
    sekmesiz.push(...sayfayla);
    const sekmeyle = okuyan.filter((u) => hepsi.has(anahtar(u)) && !sayfayla.includes(anahtar(u)));
    for (const { element_key: sekme } of sekmeler.filter((o) => o.parent_key === sayfa)) {
      const acilan = (await acikUclar(yalnizGoren(sekme), sekmeyle)).filter(
        (a) => !YETKISIZ_IZINLI.has(a)
      );
      if (acilan.length === 0) {
        ucsuz.push(sekme);
      }
    }
  }
  t.diagnostic(`sekme: ${sekmeler.length}, uc acmayan: ${ucsuz.length}`);
  assert.deepEqual(
    sekmesiz.toSorted(),
    [...SEKMESIZ_IZINLI.keys()].toSorted(),
    'sekme yetkisi istemeyen uclar (sekme kapisi ekle ya da gerekceyle SEKMESIZ_IZINLI listesine yaz)'
  );
  assert.deepEqual(
    ucsuz.toSorted(),
    [...UCSUZ_SEKMELER.keys()].toSorted(),
    'hicbir ucu acmayan sekmeler (yalniz ekranda gizleniyor: sunucu kapisi ekle ya da gerekceyle listeye yaz)'
  );
});

test('UY6 kapi fazla siki degil: ekrani acik kullanici, ekranin cagirdigi uca ulasir', async () => {
  const uclar = new Map(durum.uclar.map((u) => [anahtar(u), u]));
  for (const [oge, ad] of SAYFA_UCLARI) {
    assert.ok(uclar.has(ad), `${ad} artik yok`);
    assert.deepEqual(
      await acikUclar(yalnizGoren(oge), [uclar.get(ad)]),
      [ad],
      `${oge} acik ama ${ad} kapali`
    );
  }
  // Baska sayfanin ucunu okuyan sekme, o sayfanin kalanini acmaz. (diff / series tablo gorunurlugunu de sorar;
  // burada veritabani yok, kural okunamaz ve 503 doner: ekran yetkisi gecilmistir.)
  assert.deepEqual(
    (
      await acikUclar(
        yalnizGoren('tab:denetim:degisim'),
        korumali().filter((u) => u.yol.startsWith('/api/inventory/'))
      )
    ).sort((a, b) => a.localeCompare(b)),
    ['diff', 'runs', 'series', 'tables'].map((ad) => `GET /api/inventory/history/${ad}`)
  );
});

test('UY7 hicbir okuma ucu iki ayri yetki istemez: verilen sayfa ya da sekme tek basina calisir', async (t) => {
  let kalan = korumali().filter((u) => u.yontem === 'GET');
  const hepsi = new Set(await acikUclar(HEPSI, kalan));
  kalan = kalan.filter((u) => hepsi.has(anahtar(u)));
  t.diagnostic(`butun yetkilerle acik: ${kalan.length}`);
  for (const { element_key: oge } of _ELEMENT_SEED) {
    const acilan = new Set(await acikUclar(yalnizGoren(oge), kalan));
    kalan = kalan.filter((u) => !acilan.has(anahtar(u)));
  }
  assert.deepEqual(
    kalan.map(anahtar),
    [],
    'tek bir oge verilerek ulasilamayan uclar (yetki verilse de ekran 403 alir)'
  );
});
