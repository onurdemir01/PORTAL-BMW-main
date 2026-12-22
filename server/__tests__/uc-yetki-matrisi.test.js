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
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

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

// Kor kalma korumasi (boyut kapisi degil): yigin gezintisi bozulursa test bos gecmesin.
const EN_AZ_UC = 500;
// Farkli baglama bicimleri: dogrudan app, modul yonlendiricisi, ic ice alt yonlendirici.
const NOBETCI_UCLAR = ['GET /api/health', 'GET /api/admin/system-config', 'GET /api/auth/me'];

const durum = { port: null, uclar: [], cikti: '', cocuk: null, bitti: null };

test.before(async () => {
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'uc-yetki-'));
  const listeDosyasi = path.join(gecici, 'uclar.json');
  const ortam = {
    SESSION_STORE: 'memory',
    PORT: '0',
    NODE_ENV: 'development',
    LOG_DIR: path.join(gecici, 'log'),
    API_RATE_LIMIT_PER_MIN: '100000',
    KURUM_AYAR_DOSYASI: path.join(KOK, 'deploy', 'kurum-ayari.ornek.json'),
    UC_LISTESI_DOSYA: listeDosyasi
  };
  for (const ad of GECEN.filter((a) => process.env[a] !== undefined)) {
    ortam[ad] = process.env[ad];
  }
  const onYukler = ['acilis-on.cjs', 'uc-listesi-on.cjs'].flatMap((f) => [
    '-r',
    path.join(__dirname, 'fixtures', f)
  ]);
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

async function oturumsuzCagir(u) {
  const govdeli = !['GET', 'HEAD'].includes(u.yontem);
  const r = await fetch(`http://127.0.0.1:${durum.port}${somutla(u.yol)}`, {
    method: u.yontem,
    redirect: 'manual',
    headers: govdeli ? { 'Content-Type': 'application/json' } : {},
    body: govdeli ? '{}' : undefined,
    signal: AbortSignal.timeout(10_000)
  });
  let ust = null;
  try {
    ust = JSON.parse(await r.text())?.upstreamStatus ?? null;
  } catch {
    ust = null;
  }
  return { kod: r.status, ust };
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
