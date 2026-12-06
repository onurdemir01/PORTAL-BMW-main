// server/__tests__/sinirsiz-db-okumalari.test.js
//
// SINIRSIZ DB OKUMALARI VE BUDANMAYAN ONBELLEKLER — PR #109 taramasinin kalani.
//
// BU TURDA BILEREK DOKUNULMAYANLAR: `server/audit/denetim.cjs`teki envanter
// sorgulari. Onlara korlemesine `TOP` koymak, denetim ekraninin SESSIZCE EKSIK
// SAYMASI demek olurdu — "N uygulama" diyen bir ekranin yanlis sayi gostermesi,
// yavas gostermesinden KOTUDUR. O sorgular icin kirpmanin nasil raporlanacagi
// ayri bir karar; bu dosya o kalemi KAPSAMAZ ve kapsiyormus gibi de yapmaz.
'use strict';

const { esnek } = require('./fixtures/kod-deseni.cjs');

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const oku = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
/**
 * YORUMLARI ELE. Bu depoda tekrar eden kor bekci bicimi #1: bekci kendi
 * aradigi ifadeyi bir YORUM icinde bulur. Burada ters yonde vurdu — DB5,
 * `statSync`ten ONCE gelen bir aciklama satirindaki "readFileSync" kelimesini
 * gercek cagri sanip kirmizi dondu. Kural dogruydu, olcum yanlisti.
 */
const kodOnly = (s) =>
  s
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');
/**
 * FAIL-CLOSED dilimleyici. `indexOf` -1 dondugunde `slice` HATA VERMEZ —
 * sessizce yanlis bir dilim uretir ve olumsuz assert'ler bos metinde HER ZAMAN
 * gecer, yani bekci FAIL-OPEN olur. Sinir bulunamazsa test DUSER.
 */
function dilim(src, bas, son) {
  const i = src.indexOf(bas);
  const j = src.indexOf(son, i + 1);
  assert.ok(i >= 0, `dilim baslangici bulunamadi: ${bas}`);
  assert.ok(j > i, `dilim sonu bulunamadi: ${son}`);
  return src.slice(i, j);
}

const CS = kodOnly(oku('ansible/choice-sources.cjs'));
const LG = kodOnly(oku('logx/v2/legacy.cjs'));

// ── DB1-DB3: secenek onbellegi (KULLANICI ANAHTARLI) ───────────────────────

test('DB1 secenek onbellegi GIRIS SAYISINI sinirliyor', () => {
  // Anahtar survey form degerlerini tasiyor (`paramsFromValues`); her yeni
  // bilesim kalici bir giris birakiyordu ve her giris tam bir secenek listesi
  // (on binlerce cift) tutuyordu.
  assert.match(CS, /const CACHE_MAX_ENTRIES = \d+;/, 'giris tavani yok');
  assert.match(
    CS,
    esnek(
      /while \(cache\.size >= CACHE_MAX_ENTRIES\) cache\.delete\(cache\.keys\(\)\.next\(\)\.value\)/
    ),
    'dolunca en eski atilmiyor'
  );
});

test('DB2 SURESI DOLAN giris SILINIYOR (TTL bellegi de koruyor)', () => {
  // OKUMA DALI ile SINIRLI (2026-10-22): eskiden `slice(i, i + 700)` yaziminda onceki FIFO
  // silmesine de uzaniyordu; TTL silmesi kaldirilinca bekci YESIL kaliyordu (mutasyonla olculdu).
  const govde = dilim(CS, 'const hit = cache.get(key);', 'const choices = await src.load(p);');
  assert.match(
    govde,
    /cache\.delete\(key\)/,
    'suresi dolan giris silinmiyor — TTL yalnizca tazeligi koruyor'
  );
  // Silme, "taze mi" kontrolunden SONRA olmali; once olsaydi taze giris de silinirdi.
  const tazeIdx = govde.indexOf('< CACHE_TTL_MS');
  const silIdx = govde.indexOf('cache.delete(key)');
  assert.ok(tazeIdx > 0, 'silme tazelik kontrolunden ONCE — taze giris de silinir');
  assert.ok(silIdx > tazeIdx, 'silme tazelik kontrolunden ONCE — taze giris de silinir');
  // OLU DAL YASAK. Mutasyon turunda silmenin onune `if (false)` koymak hicbir
  // seyi ates almadi: kod metinde duruyordu ama HIC KOSMUYORDU. Bu depoda
  // tekrar eden kor bekci bicimi #4 — "varligi arar, ULASILABILIRLIGI degil".
  assert.ok(
    !/if \((?:false|0|null|undefined)\)/.test(govde),
    'silme OLU DALA alinmis — metinde duruyor ama hic kosmuyor'
  );
});

test('DB3 yeniden yazimda FIFO sirasi TAZELENIYOR', () => {
  // `Map.set` mevcut anahtarin sirasini DEGISTIRMEZ; onceden silinmezse sicak
  // bir giris haksiz yere "en eski" sayilir ve atilir.
  const i = CS.indexOf('const choices = await src.load(p);');
  const govde = CS.slice(i, i + 500);
  const silIdx = govde.indexOf('cache.delete(key)');
  const setIdx = govde.indexOf('cache.set(key,');
  assert.ok(silIdx > 0, 'yazimdan once silinmiyor — FIFO sirasi bozulur');
  assert.ok(silIdx < setIdx, 'yazimdan once silinmiyor — FIFO sirasi bozulur');
});

// ── DB1b-DB3b: secimin AYRINTI onbellegi (2026-10-22; anahtar parametre + secilen deger) ──

test('DB1b ayrinti onbellegi GIRIS SAYISINI sinirliyor, suresi dolan siliniyor, FIFO tazeleniyor', () => {
  assert.match(CS, /const DETAIL_MAX_ENTRIES = \d+;/, 'giris tavani yok');
  const govde = dilim(CS, 'async function loadChoiceDetails(', '\n}\n');
  assert.match(
    govde,
    esnek(
      /while \(detailCache\.size >= DETAIL_MAX_ENTRIES\) detailCache\.delete\(detailCache\.keys\(\)\.next\(\)\.value\)/
    ),
    'dolunca en eski atilmiyor'
  );
  // OKUMA DALI ile SINIRLI dilim: yazimdan onceki FIFO silmesi de `detailCache.delete(key)` -
  // dilim oraya uzanirsa TTL silmesi kaldirilsa bile bekci yesil kalir (mutasyon turu P10).
  const oku2 = dilim(
    govde,
    'const varolan = detailCache.get(key);',
    'const detay = await src.details(p, secilen);'
  );
  const tazeIdx = oku2.indexOf('< DETAIL_TTL_MS');
  const silIdx = oku2.indexOf('detailCache.delete(key)');
  assert.ok(tazeIdx > 0, 'suresi dolan giris silinmiyor (ya da taze giris de siliniyor)');
  assert.ok(silIdx > tazeIdx, 'suresi dolan giris silinmiyor (ya da taze giris de siliniyor)');
  assert.ok(!/if \((?:false|0|null|undefined)\)/.test(govde), 'silme OLU DALA alinmis');
  const yaz = govde.slice(govde.indexOf('const detay = await src.details(p, secilen);'));
  const s = yaz.indexOf('detailCache.delete(key)');
  const w = yaz.indexOf('detailCache.set(key,');
  assert.ok(s > 0, 'yazimdan once silinmiyor — FIFO sirasi bozulur');
  assert.ok(s < w, 'yazimdan once silinmiyor — FIFO sirasi bozulur');
});

// ── DB4-DB6: legacy yedek dosyasi ──────────────────────────────────────────

test('DB4 yedek dosyasi HEM YAZMADA HEM OKUMADA sinirli', () => {
  assert.match(LG, /const SNAPSHOT_MAX_BYTES = /, 'tavan tanimli degil');
  // DILIM SINIRI KOD OLMALI, YORUM DEGIL. Ilk yazdigimda sinir olarak
  // `// GET /legacy/apps` yorumunu vermistim — ama yukarida yorumlari ELIYORUZ,
  // yani o sinir kaynakta YOK ve `indexOf` -1 donuyordu. `slice(i, -1)` hata
  // VERMEZ, sessizce bambaska bir dilim uretir ve bekci bos/yanlis metni
  // tarardi. Mutasyon turu bunu yakaladi (M5/M6 "kor" cikti).
  const yaz = dilim(LG, 'function writeSnapshotAsync', 'async function searchApps');
  const okuF = dilim(LG, 'function readSnapshot', 'function writeSnapshotAsync');
  // KOSULU OLC, MESAJI DEGIL. Ilk yazdigimda yalnizca `SNAPSHOT_MAX_BYTES`
  // gectigini ariyordum — ama o ad `console.warn` METNINDE de geciyor. Kapiyi
  // `if (false)` yapan mutasyon hicbir seyi ates almadi: sabit hala metinde
  // duruyordu. (kor bekci bicimi #4)
  assert.match(yaz, /if \(bayt > SNAPSHOT_MAX_BYTES\)/, 'YAZMADA sinir KOSULU yok');
  assert.match(okuF, /if \(st\.size > SNAPSHOT_MAX_BYTES\)/, 'OKUMADA sinir KOSULU yok');
  for (const [ad, g] of [
    ['yazma', yaz],
    ['okuma', okuF]
  ]) {
    assert.ok(
      !/if \((?:false|0|null|undefined)\)/.test(g),
      `${ad} kapisi OLU DALA alinmis — metinde duruyor ama hic kosmuyor`
    );
  }
});

test('DB5 okumada ONCE BOYUTA bakiliyor, sonra dosya aciliyor', () => {
  const okuF = dilim(LG, 'function readSnapshot', 'function writeSnapshotAsync');
  const statIdx = okuF.indexOf('statSync');
  const readIdx = okuF.indexOf('readFileSync');
  assert.ok(statIdx > 0, 'boyut hic olculmuyor');
  assert.ok(statIdx < readIdx, 'dosya ONCE okunuyor — boyut kontrolu bellegi kurtarmaz');
});

test('DB6 yedek GIRINTISIZ yaziliyor (dosyayi ~2 kat buyutuyordu)', () => {
  const yaz = dilim(LG, 'function writeSnapshotAsync', 'async function searchApps');
  // BASIT VE SAGLAM: `[^)]*` desenim `new Date().toISOString()` icindeki
  // parantezi GECEMIYORDU, yani girintiyi geri koyan mutasyon eslesmiyordu ve
  // bekci yesil kaliyordu. Girinti argumani tek basina aranir.
  assert.ok(!/,\s*null,\s*2\s*\)/.test(yaz), 'hala girintili yaziliyor (`null, 2`)');
});

// ── DB7: uygulama listesi ──────────────────────────────────────────────────

test('DB7 uygulama listesi sinirli ve kirpma SESSIZ DEGIL', () => {
  // Bos aramada desen `LIKE '%%'` olur ve TUM tablo doner.
  assert.match(LG, /TOP \(\$\{APP_LIST_MAX \+ 1\}\)/, 'satir tavani yok');
  // `+1` KASITLI: tavana ulasildigini anlamak icin.
  assert.match(LG, /const truncated = hepsi\.length > APP_LIST_MAX/, 'kirpma tespit edilmiyor');
  assert.match(
    LG,
    /return \{ apps, fallbackMode: false, truncated/,
    'kirpma cagiranla PAYLASILMIYOR'
  );
});

// ── DB8: KAPSAM DISI OLANLAR ACIKCA BELGELI ────────────────────────────────

test('DB8 denetim envanter sorgulari BU TURDA kapsam disi ve bu YAZILI', () => {
  // Bir bekci, KAPSAMADIGI seyi de soylemeli; aksi halde "sinirsiz okumalar
  // kapandi" baslikli bir dosya, kapanmamis kalemleri kapanmis sandirir.
  const bu = fs.readFileSync(__filename, 'utf8');
  assert.match(
    bu,
    /denetim\.cjs.*kapsam disi|BILEREK DOKUNULMAYANLAR/s,
    'kapsam disi kalemler belgelenmemis'
  );
  const denetim = oku('audit/denetim.cjs');
  // Hala sinirsiz olduklarini KAYIT ALTINA al — ileride biri "kapatilmis"
  // sanmasin. (Ornek eskiden /nginx-spa'nin `SELECT DISTINCT namespace, application` sorgusuydu;
  // uc 2026-12-01'de SPA > Ortamlar ile kalkti. Ayni sinirsiz okuma /ocp-coverage'ta suruyor.)
  assert.match(
    denetim,
    /SELECT DISTINCT cluster, namespace, application\s+FROM dbo\.Openshift_Inventory/,
    'denetim sorgusu degismis — bu bekcinin varsayimi guncellenmeli'
  );
});

// ── DB9: SPA Ozeti OCP PROD imaj etiketi (Portal DB, app_hub_ocp_filo OPENJSON) ──

test('DB9 OCP surum okumasi sinirli, kirpma SESSIZ DEGIL, satir kaybetmez', () => {
  const OS = kodOnly(oku('app-hub/ocp-surum.cjs'));
  // OPENJSON satiri cluster x uygulama x nesne x container'a acar: tavan zorunlu, `+1` kirpmayi tespit icin.
  assert.match(OS, /TOP \(\$\{SATIR_TAVANI \+ 1\}\)/, 'satir tavani yok');
  assert.match(OS, /ORDER BY f\.cluster, f\.namespace, f\.uygulama/, 'kirpma belirli degil');
  assert.match(OS, /liste\.length <= SATIR_TAVANI/, 'kirpma tespit edilmiyor');
  assert.match(OS, /kesildi: true/, 'kirpma cagiranla PAYLASILMIYOR');
  // CROSS APPLY JSON'u bozuk / nesnesiz satiri sessizce dusurur ("okuma yok" sanilir).
  assert.ok(!/CROSS APPLY/i.test(OS), 'CROSS APPLY satir kaybettirir');
  // Tam sonuc_json (900 KB'a kadar) Node'a tasinmaz.
  const secim = dilim(OS, 'SELECT TOP', 'FROM app_hub_ocp_filo');
  assert.ok(!/f\.sonuc_json(?!\))/.test(secim), 'tam sonuc_json secildi');
});

// ── DB10: SPA Ozeti S8 route trafigi (TBMWANS, BMW_Openshift_Route_Traffic, 400 gun saklama) ──

test('DB10 route trafigi okumasi sinirli, pencere cagiranin gunuyle, kirpma SESSIZ DEGIL', () => {
  const RTK = kodOnly(oku('nginx-console/route-trafik.cjs'));
  // 400 gunluk tablo: satir tavani + pencere + cluster suzgeci zorunlu; `+1` kirpmayi tespit icin.
  assert.match(RTK, /TOP \(\$\{ROUTE_TAVANI \+ 1\}\)/, 'route satir tavani yok');
  assert.match(RTK, /TOP \(\$\{KUME_TAVANI \+ 1\}\)/, 'cluster satir tavani yok');
  const route = dilim(RTK, 'function routeSql', '\n}\n');
  assert.match(route, /WHERE t\.\$\{PENCERE\}/, 'route sorgusunda tarih penceresi yok');
  assert.match(route, /t\.cluster IN \(\$\{yer\}\)/, 'route sorgusunda cluster suzgeci yok');
  assert.match(route, /t\.namespace LIKE @nsLike/, 'route sorgusunda -prod suzgeci yok');
  assert.match(route, /ORDER BY t\.cluster, t\.namespace, t\.route/, 'kirpma belirli degil');
  const kume = dilim(RTK, 'function kumeSql', '\n}\n');
  assert.match(kume, /WHERE \$\{PENCERE\}/, 'cluster sorgusunda tarih penceresi yok');
  assert.match(kume, /cluster IN \(\$\{yer\}\)/);
  // Gun DB saatinden degil cagiranin nowMs'inden (testte ayni zaman, +-1 gun kaymasi yok); pencere iki uclu
  // (ust sinir @bugun: kurum gunu ile tam PENCERE_GUN gun, inceleme 2026-12-02).
  assert.match(
    RTK,
    /const PENCERE = `scan_date BETWEEN DATEADD\(day, -\$\{PENCERE_GUN - 1\}, CAST\(@bugun AS DATE\)\) AND CAST\(@bugun AS DATE\)`/
  );
  assert.match(RTK, /const gunOf = \(nowMs\) => kurumGunMetni\(nowMs\)/, 'gun kurum gunu degil');
  assert.ok(!/GETDATE/i.test(RTK), 'DB saati kullaniliyor');
  assert.match(RTK, /routeHam\.length > ROUTE_TAVANI/, 'kirpma tespit edilmiyor');
  assert.match(RTK, /routeHam\.slice\(0, ROUTE_TAVANI\)/, 'kirpilmiyor');
  assert.match(RTK, /bosSonuc\(\{ kolonYok, kesildi,/, 'kirpma cagiranla PAYLASILMIYOR');
  // Penceresiz skaler okuma yalniz pencerede hic satir yokken (son kosu gunu) ve tek satir doner.
  assert.match(RTK, /SELECT CONVERT\(varchar\(10\), MAX\(scan_date\), 23\) AS d FROM/);
  assert.match(RTK, /if \(kumeler\.size\)/, 'skaler son gun sorgusu her seferinde kosuyor');
});

// ── DB11: SPA Ozeti route'suz SPA (TBMWANS, BMW_Spa_Discovery_NoRoute + _Run, 7 gun saklama) ──

test('DB11 route suz okumasi sinirli, capa son basarili kosu, kirpma SESSIZ DEGIL', () => {
  const RZ = kodOnly(oku('nginx-console/routesuz.cjs'));
  // Iki sorgu da tavanli; `+1` kirpmayi tespit icin.
  const satir = dilim(RZ, 'function satirSql', '\n}\n');
  assert.match(satir, /TOP \(\$\{ROUTESUZ_OKUMA_TAVAN \+ 1\}\)/, 'route suz satir tavani yok');
  assert.match(satir, /JOIN dbo\.BMW_Spa_Discovery_NoRoute n/);
  assert.match(satir, /WHERE v\.rn = 1/, 'NoRoute capa (son kosu) disinda da okunuyor');
  assert.match(
    satir,
    /ORDER BY n\.cluster, n\.namespace, n\.workload, n\.id/,
    'kirpma belirli degil'
  );
  const kume = dilim(RZ, 'function kumeSql', '\n}\n');
  assert.match(kume, /TOP \(\$\{KUME_TAVANI \+ 1\}\)/, 'capa satir tavani yok');
  assert.match(kume, /ORDER BY v\.cluster/);
  // Capa: cluster suzgeci parametreli, basarisiz kosu atlanir (NoRoute'a dokunmaz).
  const capa = dilim(RZ, 'function capaSql', '\n}\n');
  assert.match(capa, /cluster IN \(\$\{yer\}\)/, 'capa sorgusunda cluster suzgeci yok');
  assert.match(capa, /durum NOT IN \('login', 'hata', 'erisilemedi'\)/);
  assert.match(RZ, /satirHam\.length > ROUTESUZ_OKUMA_TAVAN/, 'kirpma tespit edilmiyor');
  assert.match(RZ, /satirHam\.slice\(0, ROUTESUZ_OKUMA_TAVAN\)/, 'kirpilmiyor');
  assert.match(RZ, /kumeHam\.length > KUME_TAVANI/, 'capa kirpmasi tespit edilmiyor');
  // Kirpma cagiranla paylasilir; cluster eksikligi (Run sayisindan az satir / capa farki) KOSULSUZ isaretlenir
  // (yalniz tavan kestiginde degil: yukleyici satir dusurebilir, iki sorgu arasinda yeni kosu yazilabilir).
  assert.match(RZ, /kesildi: !!okuma\.kesildi/, 'kirpma cagiranla PAYLASILMIYOR');
  assert.match(
    RZ,
    esnek(
      /\n {2}for \(const k of kumeHarita\.values\(\)\)\n {4}if \(olculduMu\(k\) && \(k\.capaFarki > 0 \|\| k\.donen < k\.sayi\)\) k\.kesildi = true;/
    ),
    'cluster eksikligi kosulsuz isaretlenmiyor'
  );
});

// ── DB12: SPA Ozeti non-PROD yerlesim (TBMWANS, Nginx_Intranet_Audit, 3 gun saklama; N4) ──

test('DB12 non-PROD dizin okumasi sinirli, sunucu basina son tarama, kirpma SESSIZ DEGIL', () => {
  const NP = kodOnly(oku('nginx-console/spa-np-dizin.cjs'));
  const satir = dilim(NP, 'function satirSql', '\n}\n');
  assert.match(satir, /TOP \(\$\{NP_DIZIN_TAVAN \+ 1\}\)/, 'satir tavani yok');
  assert.match(satir, /ORDER BY d\.host, d\.namespace, d\.application/, 'kirpma belirli degil');
  // Sunucu suzgeci parametreli; son tarama SUNUCU BASINA (genel MAX diger sunuculari taranmamis gosterirdi).
  assert.match(satir, /WHERE host IN \(\$\{yer\}\)/, 'sunucu suzgeci yok');
  assert.match(
    satir,
    /JOIN s ON s\.host = d\.host AND s\.sd = d\.scan_date/,
    'sunucu basina son gun degil'
  );
  assert.ok(!/SELECT MAX\(scan_date\) FROM/.test(satir), 'genel MAX ile suzuldu');
  assert.match(NP, /satirHam\.length > NP_DIZIN_TAVAN/, 'kirpma tespit edilmiyor');
  assert.match(NP, /satirHam\.slice\(0, NP_DIZIN_TAVAN\)/, 'kirpilmiyor');
  assert.match(NP, /bosSonuc\(\{ kesildi, maxTarih:/, 'kirpma cagiranla PAYLASILMIYOR');
  // Sunucu listesi de sinirli (IN parametre sayisi).
  assert.match(NP, /hosts\.length > HOST_TAVANI/, 'sunucu listesi sinirsiz');
  // Skaler genel gun tek satir doner (dizin yukleyicisinin son gunu).
  assert.match(
    NP,
    /SELECT CONVERT\(varchar\(10\), MAX\(scan_date\), 23\) AS d FROM dbo\.Nginx_Intranet_Audit/
  );
  // Kirpma hukme ulasir: kesilen okumada satirsiz sunucu olculmus sayilmaz.
  const OZ = kodOnly(oku('nginx-console/spa-envanter-ozet.cjs'));
  assert.match(
    OZ,
    esnek(/else if \(NP_OLCULDU\.has\(d\) && !kesildi\) t\.taranan \+= 1;/),
    'kesildi hukme ulasmiyor'
  );
});
