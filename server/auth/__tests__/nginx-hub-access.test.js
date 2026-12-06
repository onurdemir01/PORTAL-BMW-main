// server/auth/__tests__/nginx-hub-access.test.js — Nginx Hub sekme bazli erisim (2026-09-23).
//
// Kullanici: "Nginx Hub'a da istedigim kullanicilari sokmak istiyorum ama yine sadece
// istedigim sayfalari gorsunler — CIS, SPA, API Envanteri, Envanter, Audit gibi."
//
// Model Denetim ile aynidir (kullanici karari, 2026-09-23): sayfa da sekmeler de VARSAYILAN
// KAPALI; erisim Admin > "Nginx Hub Erisimi" panelinden sayfa + secilen sekmeler olarak verilir.
// Varsayilan bir tur ONCE 1'di; kapatirken sayfaya zaten erisimi olanlar bos ekran gormesin
// diye tek seferlik migration onlara tum sekmeleri acar — o migration da burada kilitlidir.
'use strict';
const { esnek, iceriyor, konum } = require('../../__tests__/fixtures/kod-deseni.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8');

// GORUNURLUK ELEMANLARI ile RENDER EDILEN SEKMELER AYRISTI (2026-10-08).
//
// 'spa' ve 'spadiscovery' tek sekmede birlesti (NginxSpaBirlesik). Ama `tab:nginx:spa`
// GORUNURLUK ANAHTARI OLARAK YASIYOR: mevcut yetki satirlari ona bagli. Eskiden birlesik
// sayfanin "Ortamlar" alt sekmesini aciyordu; Ortamlar 2026-12-01'de kalkinca `spadiscovery`
// ile VEYA'lanir ve SPA Uygulamalari'nin tum bolumlerini acar (ekran + sunucu). Seed'den
// silmek, o yetkiye sahip kullanicilarin erisimini sessizce kaldirirdi.
//
// Bu yuzden `TABS` (seed/yetki) ile `RENDER_TABS` (ekranda sekme olarak cizilen) AYRI.
// Ikisini birlestirmek, 'spa' icin var olmayan bir render blogu aramak demekti.
const TABS = [
  'dashboard',
  'instances',
  'config',
  'changes',
  'certs',
  'orphans',
  'drift',
  'cis',
  'spa',
  'api',
  'envanter',
  'audit',
  // Yuk Testi (2026-10-27): ayri router; seed varsayilani KAPALI, render kapisi canSee.
  'yuktesti'
];

// Ekranda SEKME olarak cizilenler: 'spa' artik bir sekme DEGIL (birlesik sayfanin alt
// bolumu). Render kapisi bu liste uzerinden olculur.
const RENDER_TABS = TABS.filter((t) => t !== 'spa');

// SEED ve EKRAN listeleri KAYNAKTAN TURETILIR (2026-10-08). Yukaridaki `TABS` elle
// yazilmis bir KOPYAYDI ve 'spadiscovery' / 'ratelimit' / 'rvpsecim' ONDA HIC YOKTU -
// yani bu bekci uc sekmenin yetki kapisini HIC denetlemiyordu ve kimse farketmedi.
// Kopya yerine kaynak okunur; liste bir daha sessizce ayrisamaz.
/** NGINX_TAB_KEYS dizisinin govdesi — YORUM SATIRLARI ATILMIS halde.
 *
 *  Yorumlardaki Turkce kesme isaretleri (`cjs'de`, `seed'liydi`) `'...'` deseniyle
 *  eslesip ayiklamayi KAYDIRIYORDU: 2026-10-08'de listeye bir aciklama eklendiginde
 *  bekci anahtarlarin yarisini "yok" sandi. Yorum satirlari once silinir. */
function anahtarBloku(src) {
  const m = src.match(/const NGINX_TAB_KEYS = \[([\s\S]*?)\];/);
  assert.ok(m, 'NGINX_TAB_KEYS okunamadi (ad degismis olabilir)');
  return m[1]
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
}

function seedKeys() {
  const blk = anahtarBloku(read('server/auth/visibility-routes.cjs'));
  return [...blk.matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
function uiTabs() {
  const src = read('src/components/nginx_console/NginxConsolePage.tsx');
  const m = src.match(/const TABS: readonly Tab\[\] = \[([\s\S]*?)\];/);
  assert.ok(m, 'NginxConsolePage TABS okunamadi');
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

test('NH-A1 seed: her sekme element olarak kayıtlı, parent NginxConsole, varsayılan KAPALI', () => {
  const src = read('server/db/mssql-setup.cjs');
  for (const t of TABS) {
    const i = src.indexOf(`element_key: 'tab:nginx:${t}',`);
    assert.ok(i > 0, `tab:nginx:${t} seed yok`);
    const blk = src.slice(i, i + 300);
    assert.ok(blk.includes("parent_key: 'NginxConsole'"), `tab:nginx:${t} parent yanlış`);
    assert.ok(
      blk.includes('default_visible: 0'),
      `tab:nginx:${t} varsayılanı AÇIK — sayfayı gören herkes tüm sekmeleri görür`
    );
  }
  assert.ok(src.includes("element_key: 'admintab:nginxaccess'"), 'admin sekmesi seed yok');
  // Kapatma turunda mevcut erisim sahipleri bos ekranda kalmasin: tek seferlik migration.
  assert.ok(
    src.includes('migration:nginx-hub-tabs-default-closed-2026-09-23'),
    'kapatma migration isareti yok'
  );
  assert.ok(
    /WHERE element_key = 'NginxConsole' AND allow = 1 AND principal_type IN \('user', 'group'\)/.test(
      src
    ),
    'migration mevcut erisim sahiplerini bulmuyor'
  );
  assert.ok(
    read('src/config/elements.ts').includes(
      "{ id: 'admintab:nginxaccess', label: 'Nginx Hub Erişimi' }"
    ),
    'elements.ts admintab kaydı yok'
  );
});

test('NH-A2 panel uçları: sayfaya + seçilen sekmelere allow yazılır (seçilmeyene kural yok)', () => {
  const routes = read('server/auth/visibility-routes.cjs');
  // TIRNAK TURU IDDIANIN KONUSU DEGIL: bicimlendirici (prettier) cift tirnagi tek
  // tirnaga cevirince bu bekci YANLIS SEBEPLE kirmiziya donuyordu. Iddia ayni:
  // uc VAR ve requireAdmin ile korunuyor.
  for (const m of ['get', 'put', 'delete']) {
    assert.match(
      routes,
      new RegExp(`router\\.${m}\\(['"]\\/nginx-access['"], requireAdmin`),
      `uç yok ya da admin kapısız: ${m} /nginx-access`
    );
  }
  // Tirnak turu degisebilir (prettier).
  const i = routes.search(/router\.put\(['"]\/nginx-access['"]/);
  // BOSLUKLARI NORMALLE: prettier ucl_u ifadeyi satirlara boluyor; iddia bicim degil,
  // "secilmeyen sekmeye kural YAZILMAZ" kurali.
  const blk = routes.slice(i, i + 2500).replace(/\s+/g, ' ');
  assert.ok(
    blk.includes("const allow = key === 'NginxConsole' ? true : want.includes(tab);"),
    'seçim kuralı yok'
  );
  // Parantez istege bagli: prettier disaridaki parantezleri kaldiriyor.
  assert.match(
    blk,
    /\(?key === 'NginxConsole' \|\| allow\)? \? \[\{ principalType: pt, principalId: pid, allow: true \}\] : \[\]/,
    'seçilmeyen sekmeye kural yazılmamalı (varsayılan kapalı)'
  );
  // DILIM KAPANIS `];`E KADAR. Once SABIT 400 karakterdi; listeye bir yorum eklenince
  // sonraki girdiler pencerenin DISINA tasiyor ve test "sekme listede yok" diye
  // dusuyordu (2026-10-08). Bekci, kaynaktaki bicimlendirmeye degil YAPIYA bakmali.
  const tabKeysBlk = anahtarBloku(routes);
  for (const t of TABS) {
    assert.ok(new RegExp(`'${t}'`).test(tabKeysBlk), `NGINX_TAB_KEYS içinde ${t} yok`);
  }

  // GELEN SEKME LISTESI BEYAZ LISTEYE SUZULMELI. Suzgec olmadan govdede gonderilen
  // herhangi bir dizge element anahtari gibi islenir ve ona allow kurali yazilir -
  // yani panel, kendi listesinde olmayan ogelere yetki verebilir hale gelir.
  // (Mutasyon testinde bu suzgeci kaldirmak HICBIR bekciyi dusurmuyordu, 2026-10-08.)
  assert.match(
    routes,
    /\.filter\(\(t\) =>\s*NGINX_TAB_KEYS\.includes\(t\),?\s*\)/,
    'panel ucu gelen sekme listesini NGINX_TAB_KEYS ile süzmüyor'
  );
  // 'all' de AYNI listeye genisler: beyaz listeyi atlayan bir kisayol olmamali.
  assert.match(
    routes,
    esnek(/(?:tabs === 'all'\s*\?\s*NGINX_TAB_KEYS|if \(tabs === 'all'\) return NGINX_TAB_KEYS)/),
    "'all' seçimi NGINX_TAB_KEYS dışına genişliyor"
  );
});

test('NH-A3 sunucu kapıları: uçlar sayfa + sekme kapısından geçer', () => {
  const con = read('server/nginx-console/index.cjs');
  assert.ok(con.includes("requireVisiblePrefix('NginxConsole')"), 'sayfa kapısı yok');
  assert.ok(
    con.includes("requireVisible(sekmeler.map((t) => 'tab:nginx:' + t))"),
    'sekme kapısı yok'
  );
  for (const t of ['config', 'certs', 'changes', 'orphans', 'drift']) {
    assert.ok(new RegExp(`'${t}'\\]`).test(con), `yol eşlemesinde ${t} yok`);
  }
  // SPA Uygulamalari uclari (Ozet / Uygulamalar / Envanter) iki anahtardan BIRIYLE acilir
  // (2026-12-01; eski `spa` yetkisi Ortamlar kalkinca buraya tasindi).
  assert.ok(
    con.includes("[/^\\/spa-discovery(\\/|$)/, ['spadiscovery', 'spa']]"),
    '/spa-discovery iki görünürlük anahtarına bağlı değil'
  );
  // /hosts BILEREK sayfa kapisinda: dashboard/instances/config ayni listeyi okur. 2026-10-14'ten
  // beri ADMIN_DISI_OKUMA'da da /hosts deseni var (salt okunur erisim); olcut metin degil ESLEME.
  const { _SEKME_YOLLARI } = require('../../nginx-console/index.cjs');
  assert.ok(
    !_SEKME_YOLLARI.some(([re]) => re.test('/hosts')),
    '/hosts bir sekmeye bağlanmış — diğer sekmeler kırılır'
  );

  const cis = read('server/nginx-cis/index.cjs');
  assert.ok(cis.includes("requireVisible('tab:nginx:cis')"), 'CIS uçları sekme kapısında değil');

  // Yuk Testi ayri router (2026-10-27): sayfa + sekme kapisi kendi dosyasinda.
  const yt = read('server/nginx-loadtest/index.cjs');
  // 2026-11-13: Yuk Testi BMW Hub sayfasi (YukTesti) YA DA eski Nginx Hub sayfa + sekme izni (canSee ile).
  assert.ok(
    iceriyor(yt, "if (await canSee(user, 'YukTesti')) return next();"),
    'Yük Testi uçları YukTesti sayfa kapısında değil'
  );
  assert.ok(
    yt.includes(
      "(await canSee(user, 'NginxConsole')) && (await canSee(user, 'tab:nginx:yuktesti'))"
    ),
    'Yük Testi eski sekme izni (sayfa + sekme birlikte) değil'
  );

  const den = read('server/audit/denetim.cjs');
  assert.ok(
    den.includes("requireVisible('tab:nginx:' + nx[1])"),
    'denetim nginx yolları sekme kapısında değil'
  );
  // 'spa' eslemesi (nginx-spa / nginx-spa-coverage / route-stats / nginx-migration) uclarla
  // birlikte 2026-12-01'de kalkti (SPA > Ortamlar).
  assert.ok(!/'spa'\]/.test(den), "denetim'de kaldirilan 'spa' yol eslemesi geri gelmis");
  for (const t of ['api', 'envanter', 'audit']) {
    assert.ok(new RegExp(`'${t}'\\]`).test(den), `denetim yol eşlemesinde ${t} yok`);
  }
});

test('NH-A4 istemci: sekmeler canSee ile süzülür, içerik de kapalı, boş durumda mesaj', () => {
  const page = read('src/components/nginx_console/NginxConsolePage.tsx');
  assert.ok(
    page.includes('HUB_TABS.filter((x) => canSee(`tab:nginx:${x.id}`))'),
    'üst sekme grubu süzülmüyor'
  );
  // DENETIM GRUBU (2026-10-08 birlesmesinden sonra): 'spa' ve 'spadiscovery' tek sekmede
  // birlesti ve giris IKI anahtardan BIRIYLE acilir. Suzgec artik tek satir degil, ama
  // YETKIYE DAYANMA sarti aynen durur; asagida hem suzgecin hem icerigin iki anahtari da
  // adiyla andigi olculur. Suzgeci tamamen kaldiran bir degisiklik buradan GECEMEZ.
  assert.ok(
    /HUB_AUDIT_TABS\.filter\(\(x\) =>[\s\S]{0,260}canSee\(`tab:nginx:\$\{x\.id\}`\)/.test(page),
    'denetim sekme grubu canSee ile süzülmüyor'
  );
  assert.ok(
    page.includes(
      "const spaGorunur = canSee('tab:nginx:spadiscovery') || canSee('tab:nginx:spa');"
    ),
    'birleşik sekme iki görünürlük anahtarından birini okumuyor'
  );
  assert.ok(
    /HUB_AUDIT_TABS\.filter\(\(x\) =>[\s\S]{0,120}spaGorunur/.test(page),
    'birleşik sekme iki görünürlük anahtarından birini okumuyor'
  );
  // Icerik de kapali olmali: gorunmeyen sekmenin bileseni render EDILMEMELI.
  for (const t of RENDER_TABS) {
    if (t === 'spadiscovery') {
      // Birlesik sayfa: iki anahtardan biri yeterli, ama HICBIRI yoksa render EDILMEZ.
      assert.ok(
        page.includes("{tab === 'spadiscovery' && spaGorunur && ("),
        'birleşik sayfa içeriği koşulsuz render ediliyor'
      );
      // Bolumler tek kapiya bagli (2026-12-01): iki anahtarin VEYA'si kabuga da gecer.
      assert.ok(
        /<NginxSpaBirlesik gorunur=\{spaGorunur\}/.test(page),
        'birleşik sayfa görünürlük kapısını almıyor'
      );
      continue;
    }
    assert.ok(
      page.includes(`{tab === '${t}' && canSee('tab:nginx:${t}')`),
      `${t} içeriği koşulsuz render ediliyor`
    );
  }
  // ESKI BAGLANTI: ?tab=spa sessizce Dashboard'a DUSMEMELI.
  assert.ok(
    esnek(/raw === 'spa'\) return 'spadiscovery'/).test(page),
    'eski ?tab=spa bağlantısı yönlendirilmiyor'
  );
  assert.ok(page.includes('Bu sayfada size açık bir bölüm yok'), 'boş durum mesajı yok');
  assert.ok(
    esnek(
      /if \(visibleIds\.length && !visibleIds\.includes\(tab\)\) setTab\(visibleIds\[0\]\)/
    ).test(page),
    'kapalı sekmede kalınca ilk görünür sekmeye geçilmiyor'
  );

  const admin = read('src/components/admin/AdminPage.tsx');
  assert.ok(
    iceriyor(admin, "{ id: 'nginxaccess', label: 'Nginx Hub Erişimi'"),
    'admin sekmesi bağlı değil'
  );
  assert.ok(
    iceriyor(admin, "{activeTab === 'nginxaccess' && <NginxAccessTab />}"),
    'admin sekmesi bağlı değil'
  );
  const tab = read('src/components/admin/tabs/NginxAccessTab.tsx');
  assert.ok(tab.includes('nginxAccessApi'), 'panel/API bağlı değil');
  assert.ok(tab.includes('TabAccessPanel'), 'panel/API bağlı değil');
  // Kullanicinin saydigi sekmeler etiketli olmali (ekranda anlasilir adlar).
  for (const s of ['CIS', 'SPA', 'API Envanteri', 'Envanter', 'Audit']) {
    assert.ok(tab.includes(s), `etiket eksik: ${s}`);
  }
});

// NH-A5: SEED ile EKRAN listesi ORTUSMELI ve her sekmenin yetki kapisi OLMALI.
//
// Bu test, elle yazilmis `TABS` kopyasinin uc sekmeyi denetlemedigi ortaya cikinca
// yazildi (2026-10-08). Iki yonlu olculur, cunku iki yonun bedeli AYRI:
//   * Ekranda olup seed'de olmayan sekme -> admin panelinden yetki VERILEMEZ; `canSee`
//     bilinmeyen oge icin ne donerse o olur, yani kapi BELIRSIZ.
//   * Seed'de olup ekranda olmayan anahtar -> ya olu yetki ya da (bizim durumumuzda)
//     bilincli bir ALT SEKME anahtari. Bilincli olanlar burada ADIYLA yazilir.
const SEKME_OLMAYAN_ANAHTARLAR = new Set([
  // 'spa': 2026-10-08'de 'spadiscovery' ile birlesti. Sekme DEGIL ama yetki anahtari
  // olarak YASIYOR - 2026-12-01'den beri 'spadiscovery' ile VEYA'lanip SPA Uygulamalari'ni aciyor.
  'spa'
]);

test('NH-A5 seed ile ekran sekme listesi ortusur; her sekmenin yetki kapisi var', () => {
  const seed = seedKeys();
  const ui = uiTabs();
  const page = read('src/components/nginx_console/NginxConsolePage.tsx');

  const seedDisi = ui.filter((t) => !seed.includes(t));
  assert.deepEqual(
    seedDisi,
    [],
    `ekranda olup seed'de OLMAYAN sekme(ler): ${seedDisi.join(', ')} — admin panelinden yetki verilemez, kapi belirsiz`
  );

  const ekranDisi = seed.filter((k) => !ui.includes(k) && !SEKME_OLMAYAN_ANAHTARLAR.has(k));
  assert.deepEqual(
    ekranDisi,
    [],
    `seed'de olup ekranda sekme OLMAYAN anahtar(lar): ${ekranDisi.join(', ')} — olu yetki mi, bilincli alt sekme mi? SEKME_OLMAYAN_ANAHTARLAR'a yazin`
  );

  // Her EKRAN sekmesinin render kapisi yetkiye bagli olmali.
  for (const t of ui) {
    const tekAnahtar = page.includes(`{tab === '${t}' && canSee('tab:nginx:${t}')`);
    const birlesik =
      t === 'spadiscovery' &&
      page.includes("{tab === 'spadiscovery' && spaGorunur && (") &&
      page.includes(
        "const spaGorunur = canSee('tab:nginx:spadiscovery') || canSee('tab:nginx:spa');"
      );
    assert.ok(tekAnahtar || birlesik, `${t} icerigi yetki kapisi OLMADAN render ediliyor`);
  }

  // Birlesik sayfa gorunurluk kapisini alir (bolumleri iki anahtarin VEYA'si acar, 2026-12-01).
  assert.match(page, /<NginxSpaBirlesik gorunur=\{spaGorunur\}/, 'SPA Uygulamalari yetkisiz');
  // Envanter (Servisler / Paketler, 2026-11-30): sunucu bilgisi Konfigurasyon'da acilir.
  assert.match(
    page,
    /<NginxSpaBirlesik gorunur=\{spaGorunur\}\s*onOpen=\{\(h\) => go\('config', h\)\}/,
    'SPA Uygulamalari Envanter sunucu baglantisi Konfigurasyon sekmesine gitmiyor'
  );
});
