// server/retirement/__tests__/tek-dugme.test.js — TD1..TD8 (2026-10-08); TD9/TD9b simdi calistir OCO'suz (2026-12-16).
//
// Kullanici istekleri (ayni gun):
//   - "plan ve akis butonlari bir garip" -> tek dugmeli akis (on kontrol -> onay); sunucu
//     kapilari burada, ekran mantigi src/components/server_hub/__tests__/retirement-adim.test.ts
//   - "admin olarak bekleme asamasinin duzgun calistigini anlayabilmek icin direkt tetikleme
//     asamasina gecmek istiyorum" -> /delete-now: tarihi BUGUNE ceker, DELETE'i zamanlayici baslatir
//   - "ORSVCVOICEORDER'in Apache konfigurasyonu olmasina ragmen kesfedememis" -> Server Hub
//     ikinci web kaynagi, SIKI eslesme
//   - "uygulama ismi soneksiz listelendigi icin hangi ortamin silindigini anlayamayacak" ->
//     listede ortam kirilimi
'use strict';

const { esnek, iceriyor, konum } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const IDX = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
const { buildTargets } = require('../discover.cjs');

const ucDilimi = (bas, son) => {
  const i = IDX.indexOf(bas);
  assert.ok(i > 0, `uc bulunamadi: ${bas}`);
  const j = IDX.indexOf(son, i + bas.length);
  return IDX.slice(i, j > i ? j : undefined);
};

test('TD1 onayli STOP YALNIZ on kontrolu basariyla donmus hedefte (kapi ekranda degil SUNUCUDA)', () => {
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/stop'",
    "router.post('/:id/targets/:tid/rollback'"
  );
  const kapi = ep.indexOf("if (confirmed && t.status !== 'planned')");
  assert.ok(
    kapi > 0,
    "onayli STOP 'planned' sartina bagli degil - dogrudan istek on kontrolu atlar"
  );
  assert.ok(kapi < ep.indexOf('await launch('), 'kapi is baslatildiktan SONRA - ise yaramaz');
  assert.ok(
    kapi < ep.indexOf('ocoClient.getChangeOrder'),
    'kapi OCO zamanlamasindan sonra - zamanlama kapisiz yazilabilir'
  );
});

test('TD2 ZAMANLANMIS hedefte on kontrol REDDEDILIR (zamanlanmis STOP sessizce duserdi)', () => {
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/stop'",
    "router.post('/:id/targets/:tid/rollback'"
  );
  const kapi = ep.indexOf("if (!confirmed && t.status === 'stop_scheduled')");
  assert.ok(kapi > 0, 'stop_scheduled hedefte on kontrol reddedilmiyor');
  assert.ok(
    kapi < ep.indexOf('status = $1, last_job_id'),
    "red, hedefi 'planning'e ceken yazimdan SONRA"
  );
  // gecis durumunda ikinci is de yok
  assert.match(ep, /\['planning', 'stopping', 'deleting', 'rolling_back'\]\.includes\(t\.status\)/);
});

test('TD3 /delete-now DELETE BASLATMAZ; yalniz tarihi bugune ceker (bekleme yolu sinanir)', () => {
  const ep = ucDilimi("router.post('/:id/delete-now'", "router.post('/:id/note'");
  assert.ok(
    !/launch\(|_launch\(|deleteTick\(/.test(ep),
    'uc DELETE isini kendisi baslatiyor - zamanlayici yolu atlanir'
  );
  assert.match(ep, /SET planned_delete_at = GETUTCDATE\(\)/, 'silme tarihi bugune cekilmiyor');
  // 23:00 kurali (schedule.cjs madde 3) bu bayrakla atlanir; yazilmazsa admin gece
  // 23:00'e kadar bekler ama ekran "ilk turda baslar" der.
  assert.match(
    ep,
    /delete_now_at = GETUTCDATE\(\)/,
    "beklemeyi atla delete_now_at'i doldurmuyor - 23:00 beklenir"
  );
  assert.match(
    ep,
    /status NOT IN \('cancelled', 'deleted'\)/,
    'iptal edilmis kayitta da tarih cekilebiliyor'
  );
});

test('TD4 /delete-now onaysiz ve hazir hedefsiz CALISMAZ; onceki tarih olaya yazilir', () => {
  const ep = ucDilimi("router.post('/:id/delete-now'", "router.post('/:id/note'");
  const ad = ep.indexOf("String(req.body?.confirmApp ?? '').trim() !== rec.app");
  const hazir = ep.indexOf("t.status === 'stopped' && !t.deletedAt");
  const yazim = ep.indexOf('UPDATE retirement_records');
  assert.ok(ad > 0, 'uygulama adi onayi yok - yanlis kayitta tek tikla silme tetiklenir');
  assert.ok(hazir > 0, 'durdurulmus hedef kontrolu yok');
  assert.ok(ad < yazim, 'kontroller yazimdan SONRA');
  assert.ok(hazir < yazim, 'kontroller yazimdan SONRA');
  assert.match(
    ep,
    /silme tarihi \$\{onceki \|\| 'belirsiz'\} -> bugun/,
    'onceki tarih olaya yazilmiyor ("acan belirledi" kaybolur)'
  );
});

test("TD9 SIMDI CALISTIR OCO'ya HIC gitmez; OCO yalniz zamanlama yolunda", () => {
  // Kullanici (2026-12-16): "simdi calistir dendigi zaman asla ve asla OCO ile baglantimiz olmamali ve
  // sorulmamaliydi". Eski kural (2026-10-08, admin icin yalniz SAAT kisiti kalkar, OCO yine okunur) kalkti.
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/stop'",
    "router.post('/:id/targets/:tid/rollback'"
  );
  const simdi = ep.indexOf(
    'const simdi = confirmed && isAdmin(req) && req.body?.simdiCalistir === true;'
  );
  assert.ok(simdi > 0, 'simdi secimi (yalniz onayli STOP, yalniz Admin, acik secim) tanimli degil');
  const blok = ep.indexOf("if (confirmed && !simdi && t.env === 'PROD') {");
  const cagri = ep.indexOf('ocoClient.getChangeOrder');
  assert.ok(blok > simdi, 'OCO blogu simdi secimine bakmiyor');
  assert.ok(cagri > blok, 'OCO kaydi zamanlama blogunun DISINDA okunuyor');
  assert.equal(ep.split('getChangeOrder').length, 2, 'uc OCO kaydini birden fazla yerde okuyor');
  // OCO numarasi yalniz zamanlama yolunda sart; on kontrol ve simdi kosu OCO istemez.
  assert.match(ep, esnek(/if \(confirmed && !simdi && t\.env === 'PROD' && !rec\.ocoNo\)/));
  assert.ok(!/if \(t\.env === 'PROD' && !rec\.ocoNo\)/.test(ep), 'OCO numarasi kosulsuz isteniyor');
  assert.ok(
    ep.indexOf('&& !rec.ocoNo)') > simdi,
    'OCO numarasi kontrolu simdi seciminden ONCE (simdi kosuyu da reddeder)'
  );
  // Admin saat istisnasi kalkti: zamanlama yolunda pencere kurallari herkes icin.
  assert.ok(!/adminSaatsiz|oco_saatsiz/.test(ep), 'eski "OCO oku, saatini yok say" dali duruyor');
  assert.match(ep, esnek(/if \(plan\.mode === 'none'\)/));
  assert.match(ep, esnek(/if \(plan\.mode === 'schedule'\)/));
  // Simdi kosu iz birakir ve "kostu" degil "baslatiliyor" der (launch dusebilir).
  const iz = ep.slice(ep.indexOf("if (simdi && t.env === 'PROD') {"));
  assert.ok(iz.length < ep.length, 'simdi kosu dali yok');
  assert.match(iz, /'simdi_calistir'/, 'simdi kosu olaya yazilmiyor');
  assert.match(iz, /OCO'ya bakilmadi; STOP simdi baslatiliyor/);
  assert.ok(iz.indexOf("'simdi_calistir'") < iz.indexOf('await launch('), 'iz launch SONRASI');
});

test('TD9b kayit acarken OCO sorulmaz (istege bagli; yalniz zamanlama icin)', () => {
  const ep = ucDilimi("router.post('/',", "router.post('/:id/cancel'");
  assert.ok(!/OCO numarası zorunlu/.test(ep), 'PROD kaydinda OCO hala zorunlu');
  assert.match(ep, /if \(ocoNo && !SAFE_ID\.test\(ocoNo\)\)/, 'verilen OCO numarasi dogrulanmiyor');
});

test('TD10 on kontrol web sunucularinda Server Hub taramasi baslatir; DUSERSE on kontrol DUSMEZ', () => {
  // Kullanici (2026-10-08): "uygulama stop edilmeden once plan asamasinda Apache loglarini
  // okuyabilir miyiz?"
  assert.match(IDX, /const TRAFIK_REGISTRY_KEY = 'server_hub_scan'/);
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/stop'",
    "router.post('/:id/targets/:tid/rollback'"
  );
  const blok = ep.slice(
    ep.indexOf('let trafikTarama = null;'),
    ep.indexOf('res.json({ ok: true, ...r, planOnly')
  );
  assert.ok(blok.length > 100, 'trafik taramasi blogu yok');
  assert.match(
    blok,
    esnek(/if \(!confirmed\) \{/),
    "tarama onayli STOP'ta da baslatiliyor (yalniz on kontrolde olmali)"
  );
  // Yalniz WEB sunuculari (t.web), JBoss hedefi degil
  assert.match(
    blok,
    esnek(/\(h\.web \|\| \[\]\)\.map\(\(w\) => String\(w\.host/),
    'tarama web sunucularini hedeflemiyor'
  );
  assert.match(blok, /\{ target_hosts: webHosts\.join\(','\) \}/);
  assert.match(blok, esnek(/TRAFIK_REGISTRY_KEY\)/));
  // Hata yutulmaz ama on kontrolu de dusurmez: try/catch + olay + yanitta sebep
  assert.match(
    blok,
    /\} catch \(e\) \{\s*trafikTarama = \{ ok: false/,
    'tarama hatasi on kontrolu dusuruyor ya da sessiz'
  );
  assert.match(
    ep,
    esnek(/res\.json\(\{ ok: true, \.\.\.r, planOnly: !confirmed, trafikTarama,/),
    'sonuc ekrana tasinmiyor'
  );
  // Tarama isi hedefe yazilmaz: job-status yalniz hedefin KENDI isini sonuclandirir
  assert.match(
    IDX,
    /Number\(row\.last_job_id\) === jobId/,
    'job-status baska bir isi hedefe yazabilir'
  );
});

// ── Server Hub ikinci web kaynagi ───────────────────────────────────────────────────
const INV = [
  { app: 'ORSVCVOICEORDER-D', host: 'ORJBOT07', jboss_version: '7' },
  { app: 'ORSVCVOICEORDER-T', host: 'ORJBOT07', jboss_version: '7' },
  { app: 'ORSVCVOICEORDER', host: 'ORJBOP11', jboss_version: '7' }
];
const V = (host, sn, port, conf, extra = {}) => ({
  host,
  server_name: sn,
  listen: `*:${port}`,
  conf_file: conf,
  product: 'IHS',
  ...extra
});
const HUB = [
  V('ORJBOT07', 'orsvcvoiceorder-d.fw.sirket.invalid', 443, '/c/d.conf'),
  V('ORJBOT07', 'orsvcvoiceorder-d.fw.sirket.invalid', 80, '/c/d.conf'),
  V('ORJBOT07', 'orsvcvoiceorder-t.fw.sirket.invalid', 443, '/c/t.conf'),
  V('ORJBOT07', 'orsvcvoiceorder-dx.fw.sirket.invalid', 443, '/c/dx.conf'),
  V('ORJBOP11', 'orsvcvoiceorder.fw.sirket.invalid', 443, '/c/p.conf'),
  V('ORJBOP11', 'orsvcvoiceorder-d.fw.sirket.invalid', 443, '/c/x.conf')
];
const hedef = (out, app) => out.targets.find((t) => t.appName === app);

test('TD5 sertifika envanterinde YOK ama Server Hub goruyor -> vhost bulunur (port basina)', () => {
  const out = buildTargets('ORSVCVOICEORDER', INV, [], [], HUB);
  const d = hedef(out, 'ORSVCVOICEORDER-D');
  assert.deepEqual(
    d.web.map((w) => `${w.serverName}:${w.port}`).sort(),
    ['orsvcvoiceorder-d.fw.sirket.invalid:443', 'orsvcvoiceorder-d.fw.sirket.invalid:80'],
    "ayni conf'taki :80 blogu kayboldu ya da yanlis vhost geldi"
  );
  assert.match(d.webHow, /Server Hub .*sertifika envanterinde yok/, 'kaynak ekranda soylenmiyor');
});

test("TD6 SIKI eslesme: -d retire edilirken KARDES ortamin (-t) ve benzer adin (-dx) vhost'u ALINMAZ", () => {
  const out = buildTargets('ORSVCVOICEORDER', INV, [], [], HUB);
  const d = hedef(out, 'ORSVCVOICEORDER-D').web.map((w) => w.serverName);
  assert.ok(
    !d.some((s) => s.startsWith('orsvcvoiceorder-t')),
    "-t vhost'u -d'ye baglandi - calisan ortam kapatilirdi"
  );
  assert.ok(!d.some((s) => s.startsWith('orsvcvoiceorder-dx')), "onek eslemesi -dx'i yakaladi");
  // PROD (soneksiz) uygulama -d vhost'unu yakalamaz ("iceriyor" eslemesi yakalardi)
  const p = hedef(out, 'ORSVCVOICEORDER').web.map((w) => w.serverName);
  assert.deepEqual(p, ['orsvcvoiceorder.fw.sirket.invalid']);
});

test('TD7 sertifika envanteri eslerse ONCELIK onda; Server Hub yalniz yedek', () => {
  const cert = [
    {
      host: 'ORJBOT07',
      ip: '',
      port: '8443',
      server_name: 'orsvcvoiceorder-d.fw.sirket.invalid',
      conf_file: '/cert/d.conf',
      product: 'IHS',
      env: ''
    }
  ];
  const out = buildTargets('ORSVCVOICEORDER', INV, cert, [], HUB);
  const d = hedef(out, 'ORSVCVOICEORDER-D');
  assert.ok(!/Server Hub/.test(d.webHow), 'sertifika eslesmesine ragmen Server Hub kullanildi');
  assert.deepEqual(
    d.web.map((w) => w.confFile),
    ['/cert/d.conf']
  );
});

test('TD8 liste ortam kirilimi TEK sorgu (kayit basina sorgu yok) ve PROD ayrisir', () => {
  const ep = ucDilimi("router.get('/', async", "router.get('/:id'");
  assert.equal(
    (ep.match(/FROM retirement_targets`,?\s*\)/g) || []).length,
    1,
    'ortam sorgusu yok ya da birden cok'
  );
  assert.ok(
    !esnek(/for \(const [a-z]+ of r\.rows[\s\S]{0,200}await db\(\)\.query/).test(ep),
    'kayit basina sorgu (N+1)'
  );
  assert.match(ep, /envs: envsOf\(x\.id\)/, 'liste satirina ortam kirilimi eklenmiyor');
});

test('TD11 web adimini YENIDEN DENE: yalniz failed/skip, suren isa dokunmaz, yalniz durdurulmus hedef', () => {
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/web-retry'",
    "router.post('/:id/targets/:tid/refresh-status'"
  );
  assert.match(
    ep,
    esnek(/if \(t\.status !== 'stopped'\)/),
    'durdurulmamis hedefte web adimi yeniden denenebiliyor'
  );
  // 2026-10-23: secim ve donusum onizlemeyle ORTAK yardimcida (web-liste.cjs webYenidenDeneHazirla).
  assert.match(
    ep,
    /const hazir = webYenidenDeneHazirla\(webTekille\(liste\)\.liste\);/,
    'uygulama ortak yeniden deneme yardimcisini kullanmiyor'
  );
  const WL = fs.readFileSync(path.join(__dirname, '..', 'web-liste.cjs'), 'utf8');
  const yd = WL.slice(WL.indexOf('function webYenidenDeneHazirla('), WL.indexOf('module.exports'));
  assert.ok(yd.length > 100, 'webYenidenDeneHazirla yok');
  assert.match(
    yd,
    /const YENIDEN = new Set\(\['failed', 'skip'\]\)/,
    'yeniden denenecek durumlar degisti'
  );
  assert.ok(
    !/YENIDEN = new Set\([^)]*running/.test(yd),
    "suren ('running') is yeniden kuyruga alinabiliyor - ayni vhost icin iki is"
  );
  assert.match(yd, /status: 'pending'/, 'girdi zamanlayicinin aldigi duruma donmuyor');
  assert.match(yd, /oncekiJobId: w\.jobId \?\? null/, 'onceki is numarasi kayboluyor (iz yok)');
});

test('TD12 Akis paneli web adimini KANITSIZ "bitti" gostermez', () => {
  const ak = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'server_hub', 'RetirementAkis.tsx'),
    'utf8'
  );
  const blok = ak.slice(ak.indexOf('const webDurum: Durum ='), ak.indexOf('const webBilgi'));
  assert.match(
    blok,
    esnek(/sayi\('running'\) > 0 \|\| sayi\('restoring'\) > 0 \? 'suruyor'/),
    "'running' is suruyor sayilmiyor"
  );
  assert.match(
    blok,
    esnek(/!BILINEN\.has\(w\.status\)\) \? 'bilinmiyor'/),
    "tanimadigi durum hala 'bitti'ye dusuyor"
  );
  const sira = ['running', 'failed', 'bilinmiyor', "'bitti'"].map((k) => blok.indexOf(k));
  assert.ok(
    sira.every((x, i) => x > 0 && (i === 0 || x > sira[i - 1])),
    "'bitti' son secenek degil - kanitsiz basari"
  );
});

test('TD13 on kontrol KAPATILACAK vhost blogunu gosterir: ayni eylem PLAN kipinde, gercek is YOK', () => {
  // Kullanici (2026-10-08): "tetiklemeden once disabled edilecek virtualhost blogunu gormek istiyorum."
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/stop'",
    "router.post('/:id/targets/:tid/rollback'"
  );
  assert.match(
    ep,
    esnek(
      /if \(!confirmed\) for \(const h of hedefler\) if \(\(h\.web \|\| \[\]\)\.length\) vhostPlanlar\[h\.id\] = await vhostPlanBaslat\(req, id, h\.id, h\.web\);/
    ),
    "vhost plani onayli STOP'ta da kosuyor ya da on kontrolde yok"
  );
  // Plan isleri ORTAK yardimcida (on kontrol + yeniden deneme onizlemesi ayni kod)
  const blok = IDX.slice(
    IDX.indexOf('async function vhostPlanBaslat('),
    IDX.indexOf('return out;', IDX.indexOf('async function vhostPlanBaslat('))
  );
  assert.ok(blok.length > 100, 'vhostPlanBaslat yok');
  assert.match(blok, /action: 'apache_retire_vhost'/, 'plan web adimiyla AYNI eylemi kullanmiyor');
  assert.match(blok, /plan_only: true/, 'plan DEGIL gercek kapatma baslatiliyor');
  assert.ok(!/plan_only: false/.test(blok), 'onizlemede vhost GERCEKTEN kapatilabiliyor');
  assert.match(blok, esnek(/'server_hub_fix'\)/));
  // Kullanici (2026-10-08): "satirlari 2 kere yazmis gibi" - ayni vhost iki kez planlanmaz.
  // 2026-10-23: tekillestirme web adimiyla ORTAK (webTekille - goreli/mutlak conf yazimi da ayni dosya).
  assert.match(
    blok,
    esnek(/for \(const w of webTekille\(/),
    'ayni vhost iki kez planlaniyor (plan web adimindan farkli tekillestiriyor)'
  );
  // URUN KAPISI KENDISI kilitlenir: 'elle: true' metni conf-bilinmiyor dalinda da geciyor ve
  // urun kapisini kaldiran mutasyonu GORMUYORDU (V2, ilk tur).
  assert.match(
    blok,
    esnek(
      /if \(!APACHE_URUN\.has\(String\(w\.product \|\| ''\)\.toUpperCase\(\)\)\) \{ out\.push\(\{ \.\.\.kim, ok: false, elle: true/
    ),
    'NGINX icin is baslatiliyor (urun kapisi yok)'
  );
  assert.match(
    blok,
    esnek(
      /if \(!w\.confFile \|\| !w\.serverName\) \{ out\.push\(\{ \.\.\.kim, ok: false, elle: true/
    ),
    'conf/ServerName bilinmeyen vhost icin is baslatiliyor'
  );
  assert.match(
    blok,
    /\} catch \(e\) \{\s*out\.push\(\{ \.\.\.kim, ok: false/,
    'plan hatasi cagiran islemi dusuruyor'
  );
  const js = ucDilimi("router.get('/:id/targets/:tid/job-status", 'router.');
  assert.match(
    js,
    esnek(/extractStatsKey\(statusInfo\.artifacts, 'server_hub_fix_result'\)/),
    'plan sonucu (blok) ekrana tasinmiyor'
  );
});

test('TD14 yeniden deneme ONIZLEMESI: yalniz failed/skip vhost planlanir, HICBIR SEY degistirilmez', () => {
  // Kullanici (2026-10-08): "yeniden denemeye de onizleme ekle"
  const ep = ucDilimi(
    "router.post('/:id/targets/:tid/web-retry/plan'",
    "router.post('/:id/targets/:tid/web-retry',"
  );
  // 2026-10-23: yalniz failed/skip secimi uygulamayla ORTAK yardimcida (bkz. TD11).
  assert.match(
    ep,
    /const \{ secilen, surenYuzunden \} = webYenidenDeneHazirla\(webTekille\(t\.webSonuc \|\| \[\]\)\.liste\);/,
    'onizleme uygulamayla ayni secimi yapmiyor'
  );
  assert.match(
    ep,
    /await vhostPlanBaslat\(req, id, tid, secilen\)/,
    'onizleme ortak plan yardimcisini kullanmiyor'
  );
  assert.match(ep, esnek(/if \(t\.status !== 'stopped'\)/));
  assert.ok(
    !/UPDATE retirement_targets/.test(ep),
    'onizleme web listesini DEGISTIRIYOR - kapatma onaysiz kuyruga girebilir'
  );
});

test('TD15 HEDEF BASINA /delete-now: DELETE baslatmaz, yalniz o hedefi isaretler; onay + durdurulmus kontrolu yazimdan ONCE', () => {
  const ep = ucDilimi("router.post('/:id/targets/:tid/delete-now'", "router.post('/:id/note'");
  assert.ok(!/launch\(|_launch\(|deleteTick\(/.test(ep), 'uc DELETE isini kendisi baslatiyor');
  const yazim = ep.indexOf('UPDATE retirement_targets SET delete_now_at = GETUTCDATE()');
  assert.ok(yazim > 0, 'hedef isaretlenmiyor');
  assert.ok(
    !/UPDATE retirement_records/.test(ep),
    'kayit duzeyinde tarih cekiliyor - TUM hedefler silinir'
  );
  const ad = ep.indexOf("String(req.body?.confirmApp ?? '').trim() !== t.appName");
  const hazir = ep.indexOf("t.status !== 'stopped' || t.deletedAt");
  assert.ok(ad > 0, 'onay/durum kontrolu yazimdan sonra ya da yok');
  assert.ok(hazir > 0, 'onay/durum kontrolu yazimdan sonra ya da yok');
  assert.ok(ad < yazim, 'onay/durum kontrolu yazimdan sonra ya da yok');
  assert.ok(hazir < yazim, 'onay/durum kontrolu yazimdan sonra ya da yok');
  assert.match(
    ep,
    /WHERE id = \$1 AND record_id = \$2 AND status = 'stopped' AND deleted_at IS NULL/
  );
});
