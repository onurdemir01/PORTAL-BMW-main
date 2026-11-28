// server/spa-report/paket-kurulum.cjs - Intranet SPA paket kurulumu (2026-11-23).
//
// Kullanici: "Intranet SPA'lerimdeki eksik paketlerin Nginx'lere gelmesinde maalesef yeterince hizli degiliz.
// o yuzden gecisleri beklemeden paketleri Artifactory'den sunucuya cekmek istiyorum."
//
// UCLAR (/api/spa-report altinda; intranet router'i requireAuth + requireVisible('ArkIntranetSpa') uygular,
// burada her uc AYRICA requireAdmin):
//   GET  /intranet/paket/adaylar[?fresh=1]       kurulabilecek uygulamalar (aday hesabi, asagida)
//   POST /intranet/paket/kur                      plan ya da uygula isi (AWX spa_package_install)
//   GET  /intranet/paket/is/:serverId/:jobId      isin durumu; bitince sonuc spa_paket_kurulum tablosuna
//
// ADAY = Intranet SPA raporunun (intranet.cjs loadIntranet) satiri; yalniz env 'PROD' ve kurulum.durum 'yok'
// (kismi DEGIL: kismi kurulumun uzerine yazilmaz). Hedef sunucular = TARANAN ve status 'YOK' PROD intranet
// sunuculari; taranmayan sunucu bilgi olarak listelenir (oraya kurulmaz).
// SURUM = OCP'de kosan imajin etiketi: Application Hub saatlik filo taramasi + elle canli okuma (filo.birlestir),
// yalniz uygulamanin PROD cluster'larinda (Portal cluster katalogunda env 'PROD' ve platform 'ark'), ayni
// namespace'te, basarili okumalar. Ana nesnenin (Deployment / Rollout) imaji <namespace>/<uygulama>:<etiket>
// olmali. Prod cluster'lari arasinda etiket farkliysa kurulmaz (hangisi dogru bilinmiyor).
// BASTIONSUZ (2026-11-23 kullanici karari "A": bastion'lara ve Nginx'lere birlikte baglanan ortak AWX envanteri
// yok): playbook OCP'yi OKUMAZ, surumu teyit edemez. Bu yuzden kullanilan PROD okumasi 3 saatten eskiyse
// 'bayat' ENGELDIR (saatlik tarama ya da canli okuma beklenir).
// APPLICATION.JSON = uygulamanin route'u uzerinden https://<route host>/config (pod'daki nginx ayni
// configuration_template ile config.json = ConfigMap application.json sunar). Nginx sunucusu kendisi ceker;
// Portal kalem basina config_urls gonderir (en cok 3, tekil): yalniz uygulamanin PROD cluster'indaki SPA
// route'larinin adresleri; baska bir uygulamayla paylasilan adres (yol tabanli route olabilir) alinmaz;
// intranet (reencrypt) route'u once. Elenen adres sayisi 'config-adresi-elendi' (bilgi); adres kalmazsa
// 'config-adresi-yok' engeli. config_urls is gecmisine / denetime YAZILMAZ (kalem kimligi yeter).
//
// GUVEN: POST istemcinin gonderdigi surum / sunucu / cluster'i KULLANMAZ; adaylari yeniden hesaplar ve yalniz
// (namespace, application) secimini alir. Uygulamak icin onay kutusuna 'PROD' yazilir (Smart yok, kullanici
// karari). Is sahipligi ansible_job_history kaydindan (sablon adi + params) dogrulanir.
//
// UYGULA PLANA BAGLIDIR: apply govdesi plan {serverId, jobId} tasir. Plan ayni kullanicinin, en cok 2 saat
// once baslamis, bitmis ve sonucu okunmus plan isi olmali; secim planin kalemlerinin alt kumesi, kalemin taze
// surumu plandakiyle ayni olmali; kalem yalniz planda PLAN_OK olan ve hala hedef olan sunuculara kurulur
// (PLAN_OK sunucusu kalmayan kalem gonderilmez). ESZAMANLI IS: son 3 saatte baslamis ve secimle kesisen
// bitmemis kurulum isi varsa (ya da durumu okunamazsa) yeni is baslatilmaz. YAKIN KURULUM: son 24 saatte
// apply OK yazilmis (ns, app, sunucu) hedeften cikar (aday listesi gece dizin taramasina kadar 'yok' der).
//
// GLOMO DISI FILO (2026-11-28, kullanici: "ayni intranette yaptigimiz gibi eksik uygulamalar var ise
// sunucularda, /hysdeploy'un altinda, /usr/nginx/applications'in altinda, konfigurasyon dosyalarinin altinda
// bu uygulamanin son paketinin cekilmesi ve kurulmasi icin aksiyon almamiz gerekiyor"): ayni zincir, ikinci
// filo ('nonglomo'). Uclar Denetim router'inda (/api/denetim/nginx-migration/paket/*; NginxConsole + spa
// sekmesi kapisi + burada requireAdmin). ADAY = Production Tasimalari 'other' grubunun (ns, uygulama)
// cozulmus SPA satiri (nginx-migration.cjs buildMigration apps). Yeni sunucu basina dizin bayraklari
// (Nginx_Intranet_Audit hys/app/conf): ucu de yok -> YOK (hedef); ucu de var -> VAR; bazisi -> KISMI
// (kurulmaz, bilgi uyarisi); taranmamis ya da dizin taramasi bayat -> taranmayan (hedef degil). Belirsiz /
// cozulemeyen / SPA olmayan hedefler aday DEGIL, `adayDisi` listesinde sebep koduyla gorunur. Surum, /config
// ve tum kapilar intranet ile AYNI fonksiyonlardan (FILOLAR parametresi). Fark:
//   - izinli sunucular = kurum ayari nginx.gocGruplari.other.yeni EKSI intranet sunuculari EKSI Glomo yeni
//     sunuculari; Portal kalem sunucularini bu listeyle denetler. spi_allowed_hosts iki filoda da GONDERILMEZ:
//     playbook'un izinli sunucu kapisi AWX sablonundaki yonetici listesidir (Portal'dan bagimsiz ikinci kapi;
//     Glomo disi yeni sunucular o listeye elle eklenir). Ayni AWX sablonu, ayni playbook.
//   - yeni sunucuda uygulama '-prod' eksiz / ekli OBUR namespace yazimiyla kuruluysa (perHostAlt) o sunucu
//     KISMI sayilir ve kurulmaz ('baska-yazim' bilgi uyarisi): host betigi yalniz kalemin yazimina bakar,
//     ikinci kopya kurardi.
//   - is gecmisi sablon adi oneki ve params.platform filoya ozel: bir filonun plani obur filonun
//     uygulamasinda, is ucunda ve eszamanli denetiminde gorunmez (isSahipligi oneki filoya gore arar).
//   - SPA kesfinde (nginx bulunan route) olmayan uygulama 'kesif-yok' ENGEL (cluster ve /config bilinmez).
//
// ADDAN CIKARILAN HEDEFLER (2026-11-28, kullanici: "birde su cozulemeyen hedefler var bunlari da kurmamiz
// gerekiyor"): Production Tasimalari'nin 'Cozulemeyen hedefler' listesindeki how 'fromName' satirlari route ve
// OpenShift envanterinde YOK; ns/app yalniz addan cikarilmis (dogrulanmamis). Aday olmalari icin Application Hub
// OCP okumasinda (saatlik filo + canli, surum icin zaten kullanilan kaynak) DOGRULANIR: PROD ark cluster'inda
// (katalog), adayin namespace'inde (nginx-migration nameCandidates: yazildigi gibi, sonra -prod eklenmis),
// o adla Deployment / Argo Rollout ve ana nesnenin <ns>/<app>:<etiket> imaji. Tek namespace'te dogrulanirsa
// aday (kaynak 'addan-dogrulandi'; cluster'lar dogrulanan okumalardan, /config adresi eski sunucularin
// proxy hedefi olan bu ad); hic dogrulanmazsa `adayDisi` 'addan-dogrulanamadi'; iki namespace'te birden
// dogrulanirsa 'belirsiz'. Intranet filosunda bu yol yok.
//
// ELLE EKLENEN UYGULAMALAR (2026-11-28, kullanici: uygulamalar OpenShift'te var ve erisilebilir ama eski Nginx
// conf'undaki adlar eski - v0 bugun v1, ad degismis, biri SPA kalibina uymuyor): kurum ayari
// nginx.paketKurulumEk ('namespace/uygulama' listesi, server/util/kurum-ayari.cjs uygulamaListesi; Admin >
// Kurum Ayari kaydi ayni kurali denetler). Listedeki her (ns, app) Glomo disi filonun DOGRUDAN adayidir: eski
// sunucu cozumune ve SPA ad kalibina bakilmaz. Kalan her kural aynidir:
//   - ad dogrulamasi (adGecerliMi); gecersiz girdi satir uretmez, `adayDisi` 'elle-ekleme-gecersiz';
//   - OpenShift dogrulamasi addan cikarilanla AYNI (addanDogrula: PROD ark cluster, ayni ns, o adla Deployment /
//     Rollout, <ns>/<app>:<etiket> imaji); dogrulanmazsa `adayDisi` 'elle-ekleme-ocp-yok' (kurulmaz). Surum,
//     cluster farki ve 3 saat bayatlik kurallari adayKur'da (intranet ile ayni);
//   - /config adresi SPA kesfindeki route'lardan, intranet kuraliyla (configAdresleri); yoksa
//     'config-adresi-yok' engeli;
//   - yeni sunucu dizin bayraklari tasima gorunumunun `ekDizinler` alanindan (nginx-migration.cjs, ayni
//     perHostOf kurali); tasima gorunumu girdiyi henuz hesaplamadiysa (60 dk sicak onbellek) `adayDisi`
//     'elle-ekleme-tarama-bekliyor';
//   - ayni (ns, app) tasima cozumunden ya da addan da geliyorsa TEK satir: o satir `elle: true` tasir;
//     elle girdiyle cozulen (ns, app) eski aday disi kaydi (SPA degil, cozulemedi, belirsiz, addan
//     dogrulanamadi) listeden duser (ayni uygulama hem aday hem aday disi gorunmez);
//   - kurum ayari okunamaz / bozuk ya da deger liste degilse sessizce bos liste sayilmaz: `adayDisi`
//     'elle-ekleme-ayar-hatasi' (alan hic yoksa sessiz, zorunlu degil);
//   - App Hub okumasi ya da katalog okunamadiysa sebep 'elle-ekleme-ocp-okunamadi' ('ocp-yok' degil:
//     gecici hata uygulama yok diye gosterilmez);
//   - ?fresh=1 (Yenile) iken tasima gorunumunun henuz hesaplamadigi elle girdi varsa tasima gorunumu de
//     tazelenir (deps.loadNonGlomo(fresh, {tasimaTaze: true})); POST yeniden hesabi agir taramayi tetiklemez.
// Liste YALNIZ kurum ayarindan okunur; istemci gonderemez (yanitta da yalniz sonuc gorunur).
'use strict';

const { imajCoz } = require('../../shared/ocpImaj.cjs');
const { UYGULAMA_NS: NS_RE, UYGULAMA_AD: APP_RE } = require('../../shared/kurumAyari.cjs');

const REGISTRY_KEY = 'spa_package_install';
const STATS_KEY = 'spa_package_install_result';
const TEMPLATE_ONEK = 'Intranet SPA paket kurulumu';
/**
 * Filo tanimlari. templateOnek ansible_job_history.template_name onekidir (LIKE '<onek>%'); iki onek
 * birbirinin oneki DEGIL. platform is gecmisi params'indadir. hedefEtiketi 'hedef-yok' metnine girer.
 */
const FILOLAR = Object.freeze({
  intranet: Object.freeze({
    id: 'intranet',
    templateOnek: TEMPLATE_ONEK,
    platform: 'spa-package-install',
    hedefEtiketi: 'PROD intranet sunucusu',
    eylemOnek: 'spa_paket_kurulum',
    log: '[IntranetSPA]',
  }),
  nonglomo: Object.freeze({
    id: 'nonglomo',
    templateOnek: 'Glomo disi SPA paket kurulumu',
    platform: 'spa-package-install-nonglomo',
    hedefEtiketi: 'Glomo dışı yeni PROD sunucusu',
    eylemOnek: 'spa_paket_kurulum_nonglomo',
    log: '[NonGlomoSPA]',
  }),
});
const planAdi = (filo) => `${filo.templateOnek}: plan`;
/** Glomo disi dizin taramasi bu kadar eskiyse sunucular taranmamis sayilir (gece taramasi + bir kacan gece). */
const DIZIN_BAYAT_MS = 3 * 24 * 60 * 60 * 1000;
/** adayDisi sebep kodlari (ekran: src/api/arkSpaApi.ts PAKET_ADAY_DISI_NEDENLERI ile birebir). */
const ADAY_DISI_NEDENLERI = Object.freeze([
  'belirsiz',
  'cozulemedi',
  'spa-degil',
  'addan-dogrulanamadi',
  'elle-ekleme-gecersiz',
  'elle-ekleme-ocp-yok',
  'elle-ekleme-tarama-bekliyor',
  'elle-ekleme-ayar-hatasi',
  'elle-ekleme-ocp-okunamadi',
]);
/** Elle ekleme listesinin gecersiz ham degeri aday disi listesinde en cok bu uzunlukta gorunur. */
const ELLE_HAM_TAVAN = 200;
/** Addan cikarilan hedefin dogrulanmasi icin ana nesne turleri (app-hub canli.cjs TUR_AD adlari). */
const ADDAN_TURLERI = new Set(['deployment', 'argo rollout', 'rollout']);
const KALEM_TAVAN = 50;
const HOST_TAVAN = 8;
const SAAT_MS = 60 * 60 * 1000;
const BAYAT_MS = 3 * SAAT_MS;
const PLAN_OMRU_MS = 2 * SAAT_MS;
// Pencere: 50 kalemlik bir is sunucu basina sirali kosar (kalem basina tipik 1-2 dk); 24 saatten eski
// isler bitmis sayilir. Daha uzun suren is AWX'ten yine bitmemis okunursa kapi onu gorur (isBittiMi).
const ESZAMANLI_MS = 24 * SAAT_MS;
const YAKIN_KURULUM_MS = 24 * SAAT_MS;
const ONBELLEK_MS = 60 * 1000;
const PARALEL = 6;
const CONFIG_ADRES_TAVAN = 3;
const MESAJ_TAVAN = 1000;

/** Sunucunun urettigi tum uyari kodlari (ekran: src/api/arkSpaApi.ts PAKET_UYARI_KODLARI ile birebir). */
const UYARI_KODLARI = Object.freeze([
  'ad-gecersiz',
  'katalog-yok',
  'surum-yok',
  'surum-farkli',
  'imaj-yolu-farkli',
  'etiketsiz',
  'bayat',
  'config-adresi-yok',
  'config-adresi-elendi',
  'hedef-yok',
  'hedef-fazla',
  'taranmayan',
  'yakin-zamanda-kuruldu',
  'kesif-yok',
  'kismi-kurulum',
]);
const UYARI_KUMESI = new Set(UYARI_KODLARI);

const VER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const HOST_RE = /^[A-Z0-9-]{3,32}$/;
// Route host'u: playbook girdi kapisi (spi_config_url_re) ve spa_package_host.sh ile ayni desen
// (https://<host>/config). En az bir nokta ve harfle baslayan son etiket: IP literal'i, localhost ve
// tek etiketli ad gecmez (ic adrese istek gitmesin). Uzunluk ayrica en cok 253.
const ROUTE_HOST_RE = /^([A-Za-z0-9-]{1,63}[.])+[A-Za-z][A-Za-z0-9-]{0,62}$/;
const ROUTE_HOST_TAVAN = 253;
const SONUC_DURUM = new Set(['PLAN_OK', 'OK', 'SKIP', 'FAIL']);
const BITTI = new Set(['successful', 'failed', 'error', 'canceled']);

const T = (s) => String(s == null ? '' : s).trim();
const L = (s) => T(s).toLowerCase();
const U = (s) => T(s).toUpperCase();
const anahtar = (ns, app) => `${L(ns)}/${L(app)}`;
const hata = (status, metin) => Object.assign(new Error(metin), { status });

function uyari(kod, metin, engel) {
  if (!UYARI_KUMESI.has(kod)) throw new Error(`Bilinmeyen paket uyari kodu: ${kod}`);
  return { kod, metin, engel };
}

/** Ayni kodun (cluster basina) tekrarlarini tek uyarida birlestirir; engel herhangi birinde varsa engel. */
function uyarilariBirlestir(uyarilar) {
  const ix = new Map();
  for (const u of uyarilar) {
    const v = ix.get(u.kod);
    if (!v) ix.set(u.kod, { ...u });
    else {
      v.metin = `${v.metin}; ${u.metin}`;
      v.engel = v.engel || u.engel;
    }
  }
  return [...ix.values()];
}

/** Zaman damgasi pencerenin icinde mi; okunamayan zaman icerde sayilir (guvenli taraf). */
function pencerede(zaman, ms, simdi) {
  const t = zaman ? new Date(zaman).getTime() : Number.NaN;
  return Number.isNaN(t) || simdi - t <= ms;
}

// Filo basina aday onbellegi; silme ikisini birden siler (is sonucu yazilinca yakin-kurulum degisir).
let _onbellek = new Map();
function onbellekSil() {
  _onbellek = new Map();
}

// ── Aday hesabi ────────────────────────────────────────────────────────────────

/** Satirin ark cluster'lari -> katalogdaki PROD karsiliklari + katalogda olmayanlar. */
function prodClusterlari(clusters, katalog) {
  const { platformOfCluster } = require('../audit/ocp-platforms.cjs');
  const prod = [];
  const katalogYok = [];
  // Satirdaki adiyla (kucuk harf) PROD cluster'lar: /config adresi yalniz bunlarin route'larindan.
  const prodAdlari = new Set();
  for (const c of clusters || []) {
    if (platformOfCluster(c) !== 'ark') continue;
    const girdiler = katalog.get(L(c)) || [];
    if (!girdiler.length) katalogYok.push(T(c));
    const p = girdiler.find((g) => U(g.env) === 'PROD');
    if (p) {
      prod.push({ cluster: p.ad, ortam: p.env, tenant: p.tenant });
      prodAdlari.add(L(c));
    }
  }
  return { prod, katalogYok, prodAdlari };
}

function katalogUyarisi(prod, katalogYok, katalogHata) {
  if (katalogHata) return uyari('katalog-yok', `Cluster kataloğu okunamadı: ${katalogHata}`, true);
  if (!prod.length)
    return uyari('katalog-yok', "Uygulamanın kataloğunda PROD ortamlı ARK cluster'ı yok.", true);
  // Katalogda olmayan cluster'in ortami bilinmez; okumasi surum hesabina girmez (bilgi, engel degil).
  if (katalogYok.length)
    return uyari(
      'katalog-yok',
      `Portal cluster kataloğunda olmayan cluster (sürüm hesabına girmedi): ${katalogYok.join(', ')}`,
      false,
    );
  return null;
}

/** Tek okumanin kosan surumu: ana nesnenin <ns>/<app>:<etiket> imaji. */
function okumaSurumu(okuma, ns, app) {
  const temel = { cluster: T(okuma.cluster), alinma: okuma.alinma || null };
  const ana = require('../app-hub/filo.cjs').anaNesne(okuma.nesneler);
  const imajlar = (ana?.containerlar || []).map((c) => c.imaj).filter(Boolean);
  const eslesenler = imajlar.filter((i) => {
    const p = imajCoz(i);
    return L(p.namespace) === L(ns) && L(p.uygulama) === L(app);
  });
  const eslesen = eslesenler[0];
  // Uygulama imaji ana nesnenin birden cok container'inda farkli etiketle kosuyorsa hangi paketin
  // kurulacagi belli degil: surum verilmez (surum-farkli engeli).
  const etiketler = [...new Set(eslesenler.map((i) => imajCoz(i).etiket || i))];
  if (etiketler.length > 1)
    return {
      ...temel,
      hata: uyari(
        'surum-farkli',
        `${temel.cluster}: uygulama imajı birden çok etiketle koşuyor (${etiketler.join(', ')})`,
        true,
      ),
    };
  if (!eslesen) {
    const liste = imajlar.join(', ') || 'imaj yok';
    return { ...temel, hata: uyari('imaj-yolu-farkli', `${temel.cluster}: ${liste}`, true) };
  }
  const p = imajCoz(eslesen);
  if (p.digest || !p.etiket)
    return {
      ...temel,
      hata: uyari('etiketsiz', `${temel.cluster}: ${eslesen} (digest ya da etiket yok)`, true),
    };
  if (!VER_RE.test(p.etiket))
    return {
      ...temel,
      hata: uyari('etiketsiz', `${temel.cluster}: etiket paket sürümü biçimine uymuyor`, true),
    };
  return { ...temel, imaj: eslesen, etiket: p.etiket, hata: null };
}

function enYeni(liste) {
  return liste.reduce(
    (a, s) => (!a || String(s.alinma || '') > String(a.alinma || '') ? s : a),
    null,
  );
}

function bayatMi(alinma, simdi) {
  const t = alinma ? Date.parse(alinma) : Number.NaN;
  return Number.isNaN(t) || simdi - t > BAYAT_MS;
}

/** Okumalardan surum; uyarilar engelleri tasir. */
function surumHesapla(okumalar, prod, ns, app, simdi) {
  const prodIx = new Map(prod.map((p) => [L(p.cluster), p]));
  const ilgili = (okumalar || []).filter(
    (o) => o?.ok && L(o.namespace) === L(ns) && prodIx.has(L(o.cluster)),
  );
  if (!ilgili.length)
    return {
      uyarilar: [uyari('surum-yok', "PROD cluster'larında başarılı OpenShift okuması yok.", true)],
    };
  const sonuclar = ilgili.map((o) => okumaSurumu(o, ns, app));
  const uyarilar = sonuclar.filter((s) => s.hata).map((s) => s.hata);
  const gecerli = sonuclar.filter((s) => s.etiket);
  const etiketler = [...new Set(gecerli.map((s) => s.etiket))];
  if (etiketler.length > 1)
    uyarilar.push(
      uyari(
        'surum-farkli',
        `PROD cluster'larında farklı sürümler: ${gecerli.map((s) => s.cluster + '=' + s.etiket).join(', ')}`,
        true,
      ),
    );
  const okunan = new Set(ilgili.map((o) => L(o.cluster)));
  const okunmayan = prod.filter((p) => !okunan.has(L(p.cluster))).map((p) => p.cluster);
  if (okunmayan.length)
    uyarilar.push(
      uyari('surum-yok', `Okuması olmayan PROD cluster: ${okunmayan.join(', ')}`, false),
    );
  const son = enYeni(gecerli);
  if (!son) return { uyarilar };
  if (bayatMi(son.alinma, simdi))
    uyarilar.push(
      uyari(
        'bayat',
        `Son PROD okuması ${son.alinma || '?'} (3 saatten eski); playbook sürümü yeniden okumadığı için saatlik tarama ya da canlı okuma bekleniyor.`,
        true,
      ),
    );
  const yer = prodIx.get(L(son.cluster));
  return { surum: son.etiket, imaj: son.imaj, alinma: son.alinma, yer, uyarilar };
}

/** Son 24 saatte kurulan sunucular hedeften cikar; hepsi cikarsa engel (tekrar kurulum onlenir). */
function yakinUyarisi(cikan, yakin, hedefKaldi) {
  if (!cikan.length) return null;
  const son = cikan
    .map((h) => yakin.get(h))
    .reduce((a, z) => (!a || String(z) > String(a) ? z : a), null);
  return uyari(
    'yakin-zamanda-kuruldu',
    `son kurulum ${son || '?'}; dizin taraması bekleniyor (${cikan.join(', ')})`,
    !hedefKaldi,
  );
}

function hedefUyarilari(hedefler, taranmayan, cikan, yakin, hedefEtiketi) {
  const u = [];
  const yu = yakinUyarisi(cikan, yakin, hedefler.length > 0);
  if (yu) u.push(yu);
  else if (!hedefler.length)
    u.push(
      uyari(
        'hedef-yok',
        `Kurulacak (taranmış, izi olmayan) ${hedefEtiketi || FILOLAR.intranet.hedefEtiketi} yok.`,
        true,
      ),
    );
  if (hedefler.length > HOST_TAVAN)
    u.push(
      uyari(
        'hedef-fazla',
        `Hedef sunucu ${hedefler.length}; iş başına en çok ${HOST_TAVAN}.`,
        true,
      ),
    );
  if (taranmayan.length)
    u.push(uyari('taranmayan', `Taranmayan sunucu (kurulmaz): ${taranmayan.join(', ')}`, false));
  return u;
}

function adGecerliMi(ns, app) {
  return NS_RE.test(ns) && APP_RE.test(app);
}

/** Adresin route termination'ina gore sirasi: intranet (reencrypt) once, yalniz internet sona. */
function adresSirasi(terms) {
  if (terms.includes('reencrypt')) return 0;
  if (terms.length && terms.every((t) => t === 'passthrough')) return 2;
  return 1;
}

/**
 * Rapor satirinin route ayrintisindan (routeDetay) /config adresleri. Alinan adres:
 *   - gecerli host (ROUTE_HOST_RE, en cok 253), kucuk harf, tekil;
 *   - en az bir SPA route'u (nginx bulunmus) ve en az bir PROD cluster'da (katalog);
 *   - PAYLASILAN DEGIL: baska bir (ns, uygulama) satirinda da gorunen adres yol tabanli route olabilir,
 *     /config baska uygulamanin icerigini dondurur (yanlis application.json) - alinmaz.
 * Sira: intranet (reencrypt) route'u once, yalniz internet (passthrough) olan sonra; en cok 3.
 * Elenenler neden basina sayilir (adres YAZILMAZ).
 */
function configAdresleri(detay, prodAdlari) {
  const elenen = { gecersiz: 0, spaDegil: 0, prodDisi: 0, paylasilan: 0 };
  const adaylar = [];
  const gorulen = new Set();
  for (const d of detay || []) {
    const h = L(d?.host);
    if (!h || gorulen.has(h)) continue;
    gorulen.add(h);
    const clusters = (d.clusters || []).map(L);
    let neden = null;
    if (h.length > ROUTE_HOST_TAVAN || !ROUTE_HOST_RE.test(h)) neden = 'gecersiz';
    else if (d.paylasilan) neden = 'paylasilan';
    else if (!d.spa) neden = 'spaDegil';
    else if (!clusters.some((c) => prodAdlari?.has(c))) neden = 'prodDisi';
    if (neden) elenen[neden] += 1;
    else adaylar.push({ h, sira: adresSirasi((d.terms || []).map(L)) });
  }
  adaylar.sort((x, y) => x.sira - y.sira);
  return {
    urls: adaylar.slice(0, CONFIG_ADRES_TAVAN).map((a) => `https://${a.h}/config`),
    elenen,
  };
}

/** Elenen adresler bilgi uyarisi (engel degil; adres kalmadiysa engel config-adresi-yok). */
function elenenUyarisi(elenen) {
  const parca = [
    ['paylasilan', 'başka uygulamayla paylaşılan adres'],
    ['prodDisi', "PROD dışı cluster'da"],
    ['spaDegil', 'SPA olmayan route'],
    ['gecersiz', 'geçersiz adres'],
  ]
    .filter(([k]) => elenen[k])
    .map(([k, ad]) => `${ad} ${elenen[k]}`);
  if (!parca.length) return null;
  return uyari(
    'config-adresi-elendi',
    `/config için denenmeyen route adresi: ${parca.join(', ')}`,
    false,
  );
}

/** Rapor satiri -> aday (ic alan _configUrls kaleme gider; yanitta atilir). */
function adayKur(row, ctx) {
  const ns = T(row.namespace);
  const app = T(row.application);
  const k = row.kurulum || {};
  const yakin = ctx.yakin?.get(anahtar(ns, app)) || new Map();
  const tumHedefler = (k.sunucular || [])
    .filter((s) => s.status === 'YOK')
    .map((s) => U(s.host))
    .filter((h) => HOST_RE.test(h))
    // Filonun izinli sunuculari (Glomo disi); intranet'te liste yok (sablon degiskeni gecerli).
    .filter((h) => !ctx.izinli || ctx.izinli.has(h));
  const hedefler = tumHedefler.filter((h) => !yakin.has(h));
  const cikan = tumHedefler.filter((h) => yakin.has(h));
  const taranmayan = (k.taranmayan || []).map(U);
  const { prod, katalogYok, prodAdlari } = prodClusterlari(row.clusters, ctx.katalog);
  const uyarilar = [];
  if (!adGecerliMi(ns, app))
    uyarilar.push(
      uyari('ad-gecersiz', 'Namespace ya da uygulama adı paket yolu biçiminde değil.', true),
    );
  const ku = katalogUyarisi(prod, katalogYok, ctx.katalogHata);
  if (ku) uyarilar.push(ku);
  const s = surumHesapla(ctx.okumalar, prod, ns, app, ctx.simdi);
  uyarilar.push(...s.uyarilar);
  const { urls: configUrls, elenen } = configAdresleri(row.routeDetay, prodAdlari);
  if (!configUrls.length)
    uyarilar.push(
      uyari(
        'config-adresi-yok',
        "Uygulamanın PROD cluster'da kendine ait SPA route adresi yok: application.json OpenShift'teki /config'ten çekilemez.",
        true,
      ),
    );
  const eu = elenenUyarisi(elenen);
  if (eu) uyarilar.push(eu);
  // Filo kaynaginin satira ozel uyarilari (Glomo disi: kesif-yok, kismi-kurulum).
  uyarilar.push(...(row.ekUyarilar || []));
  uyarilar.push(...hedefUyarilari(hedefler, taranmayan, cikan, yakin, ctx.hedefEtiketi));
  const birlesik = uyarilariBirlestir(uyarilar);
  const kurulabilir = !birlesik.some((x) => x.engel) && !!s.surum && !!s.yer;
  return {
    namespace: ns,
    application: app,
    env: 'PROD',
    surum: s.surum || null,
    imaj: s.imaj || null,
    cluster: s.yer ? s.yer.cluster : null,
    clusters: prod.map((p) => p.cluster),
    alinma: s.alinma || null,
    hedefler,
    taranmayan,
    uyarilar: birlesik,
    kurulabilir,
    sonDeneme: ctx.sonDeneme || null,
    // Glomo disi addan cikarilan + OpenShift'te dogrulanan satir (intranet satirinda alan yok).
    ...(row.kaynak ? { kaynak: row.kaynak, addanHedef: row.addanHedef || null } : {}),
    // Kurum ayari nginx.paketKurulumEk'ten gelen (ya da tasima / addan satiriyla birlesen) satir.
    ...(row.elle ? { elle: true } : {}),
    _configUrls: configUrls,
  };
}

/** App Hub okumalari + kaynaklardan biri okunamadi mi (hata). Okunamayan kaynak bos sayilir. */
async function okumalariIzli(app) {
  const C = require('../app-hub/canli.cjs');
  const F = require('../app-hub/filo.cjs');
  let hata = false;
  const yut = (p) =>
    p.catch(() => {
      hata = true;
      return [];
    });
  const [canli, saatlik] = await Promise.all([yut(C.sonOkumalar(app)), yut(F.filoOkumalari(app))]);
  return { okumalar: F.birlestir(canli, saatlik), hata };
}

async function okumalariOku(app) {
  return (await okumalariIzli(app)).okumalar;
}

async function katalogOku() {
  try {
    return { katalog: await require('../app-hub/veri.cjs').clusterIndeksi(), katalogHata: null };
  } catch (e) {
    return { katalog: new Map(), katalogHata: String(e?.message || e).slice(0, 200) };
  }
}

/** Son denemeler: (ns, app) basina en son isin tum sunucu satirlari. Okunamazsa bos (bilgi). */
async function sonDenemeleriOku() {
  const db = require('../db/index.cjs');
  const { rows } = await db.query(
    `SELECT k.namespace, k.application, k.server_id, k.job_id, k.mod, k.host, k.status, k.message, k.kullanici, k.zaman
       FROM spa_paket_kurulum k
       JOIN (SELECT namespace, application, MAX(id) AS mid FROM spa_paket_kurulum GROUP BY namespace, application) m
         ON m.namespace = k.namespace AND m.application = k.application
       JOIN spa_paket_kurulum s ON s.id = m.mid
      WHERE k.server_id = s.server_id AND k.job_id = s.job_id
      ORDER BY k.id`,
  );
  const ix = new Map();
  for (const r of rows || []) {
    const key = anahtar(r.namespace, r.application);
    if (!ix.has(key))
      ix.set(key, {
        zaman: r.zaman ? new Date(r.zaman).toISOString() : null,
        kullanici: r.kullanici || null,
        mod: r.mod,
        jobId: Number(r.job_id),
        serverId: Number(r.server_id),
        sunucular: [],
      });
    ix.get(key).sunucular.push({ host: r.host, status: r.status, message: r.message || '' });
  }
  return ix;
}

/**
 * Son 24 saatte apply OK yazilmis (ns, app) -> Map(sunucu -> zaman). Okunamazsa hata yukari cikar
 * (bos sayilmaz: yeniden kurulumu onleyen kapi).
 */
async function yakinKurulumlariOku(simdi) {
  const { rows } = await require('../db/index.cjs').query(
    `SELECT namespace, application, host, MAX(zaman) AS zaman
       FROM spa_paket_kurulum
      WHERE mod = 'apply' AND status = 'OK' AND zaman >= DATEADD(HOUR, -24, SYSUTCDATETIME())
      GROUP BY namespace, application, host`,
  );
  const ix = new Map();
  for (const r of rows || []) {
    if (!r.host || !pencerede(r.zaman, YAKIN_KURULUM_MS, simdi)) continue;
    const key = anahtar(r.namespace, r.application);
    if (!ix.has(key)) ix.set(key, new Map());
    const t = r.zaman ? new Date(r.zaman).toISOString() : null;
    ix.get(key).set(U(r.host), t);
  }
  return ix;
}

/** Intranet kaynagi: rapor satirlarindan yalniz PROD + kurulum 'yok'. */
async function intranetKaynagi(deps, fresh) {
  const rapor = await deps.loadIntranet(fresh);
  return {
    rows: (rapor.rows || []).filter((r) => r.env === 'PROD' && r.kurulum?.durum === 'yok'),
    izinli: null,
    meta: {
      dizinTarihi: rapor.dizinTarihi || null,
      dizinDurum: rapor.notScanned ? 'kesif-yok' : rapor.dizinDurum || null,
    },
  };
}

/** Dizin taramasi kullanilabilir mi: okunamadi / tarihsiz / DIZIN_BAYAT_MS'den eski -> hayir. */
function dizinDurumu(migration, simdi) {
  if (!migration?.dirsReady) return 'okunamadi';
  const t = Date.parse(`${T(migration.dirScanDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return 'okunamadi';
  return simdi - t > DIZIN_BAYAT_MS ? 'bayat' : 'var';
}

/** Yeni sunucudaki dizin bayraklari -> YOK | VAR | KISMI (null = taranmadi). */
function sunucuDurumu(f) {
  if (!f) return null;
  const parca = [f.hys, f.app, f.conf].filter(Boolean).length;
  if (parca === 0) return 'YOK';
  return parca === 3 ? 'VAR' : 'KISMI';
}

function kismiMetni(h, f) {
  const mevcut = [
    ['hysdeploy', f.hys],
    ['applications', f.app],
    ['conf', f.conf],
  ]
    .filter(([, v]) => v)
    .map(([ad]) => ad);
  return `${h} (yalnız ${mevcut.join(' + ')})`;
}

/** Addan cikarilan (namespace adayli) hedef mi: OpenShift dogrulamasina gider, dogrudan aday-disi degil. */
const addanMi = (u) =>
  u?.how === 'fromName' &&
  !!T(u.application) &&
  Array.isArray(u.nameCandidates) &&
  u.nameCandidates.length > 0;

/** Tasima grubunun cozulemeyen / SPA olmayan hedefleri: aday degil, sebep koduyla. */
function adayDisiListesi(g) {
  const liste = [];
  for (const u of g.unresolved || [])
    if (!addanMi(u))
      liste.push({
        hedef: T(u.target),
        namespace: u.namespace || null,
        application: u.application || null,
        neden: u.how === 'ambiguous' ? 'belirsiz' : 'cozulemedi',
        adaylar: [...(u.candidates || [])],
      });
  for (const n of g.nonSpa || [])
    liste.push({
      hedef: T(n.target),
      namespace: n.namespace || null,
      application: n.application || null,
      neden: 'spa-degil',
      adaylar: [],
    });
  return liste;
}

/**
 * Tasima grubunun bir uygulama satiri -> paket aday satiri (row yok: yeni sunucularda eksik yok).
 * `ozel` (addan cikarilip OpenShift'te dogrulanan hedef): cluster'lar ve /config adresi SPA kesfinden degil
 * dogrulamadan gelir.
 */
function nonGlomoSatiri(a, izinli, dizinKullanilir, kesifIx, ozel = null) {
  const sunucular = [];
  const taranmayan = [];
  const kismi = [];
  for (const h of izinli) {
    const f = dizinKullanilir ? a.perHost?.[h] : null;
    const d = sunucuDurumu(f);
    // Obur namespace yazimiyla ('-prod' eksiz / ekli) izi olan sunucu KISMI: host betigi yalniz kalemin
    // yazimina bakar, oraya ikinci kopya kurardi.
    const alt = d === 'YOK' ? a.perHostAlt?.[h] : null;
    if (!d) taranmayan.push(h);
    else if (alt) {
      sunucular.push({ host: h, status: 'KISMI' });
      kismi.push(
        `${h} (başka namespace yazımıyla kurulu: ${T(alt.namespace)}/${T(a.application)})`,
      );
    } else if (d === 'YOK') sunucular.push({ host: h, status: 'YOK' });
    else if (d === 'KISMI') {
      sunucular.push({ host: h, status: 'KISMI' });
      kismi.push(kismiMetni(h, f));
    }
  }
  if (!sunucular.length) return { durum: taranmayan.length ? 'taranmayan' : 'tamam' };
  const kesif = ozel || kesifIx?.get(anahtar(a.namespace, a.application)) || null;
  const ekUyarilar = [];
  if (!kesif)
    ekUyarilar.push(
      uyari(
        'kesif-yok',
        kesifIx
          ? "Uygulama SPA keşfinde (nginx bulunan route) yok: OCP cluster'ı ve /config adresi bilinmiyor."
          : 'SPA keşfi okunamadı: OCP cluster ve /config adresi bilinmiyor.',
        true,
      ),
    );
  if (kismi.length)
    ekUyarilar.push(
      uyari(
        'kismi-kurulum',
        `Kısmi kurulum (oraya kurulmaz, elle bakın): ${kismi.join(', ')}`,
        false,
      ),
    );
  return {
    durum: 'eksik',
    row: {
      env: 'PROD',
      namespace: T(a.namespace),
      application: T(a.application),
      clusters: [...(kesif?.clusters || [])],
      routeDetay: (kesif?.routeDetay || []).map((d) => ({ ...d })),
      kurulum: { sunucular, taranmayan },
      ekUyarilar,
      ...(ozel ? { kaynak: ozel.kaynak || 'addan-dogrulandi', addanHedef: ozel.hedef } : {}),
      ...(ozel?.kaynak === 'elle' ? { elle: true } : {}),
    },
  };
}

/** Okumanin ana nesnesi o adla Deployment / Argo Rollout mu ve imaji <ns>/<app>:<etiket> mi. */
function addanOkumasiUyar(o, ns, app) {
  const ana = require('../app-hub/filo.cjs').anaNesne(o?.nesneler);
  if (L(ana?.ad) !== L(app) || !ADDAN_TURLERI.has(L(ana?.tur))) return false;
  return !!okumaSurumu(o, ns, app).etiket;
}

/**
 * Addan cikarilan hedefin OpenShift dogrulamasi. b = {hedef, application, nameCandidates[{namespace, perHost}]}.
 * Donus: {durum:'dogrulandi', aday, clusters} | {durum:'dogrulanamadi'} | {durum:'belirsiz', namespaces}.
 */
function addanDogrula(b, okumalar, katalog) {
  const { platformOfCluster } = require('../audit/ocp-platforms.cjs');
  const prodMu = (c) =>
    platformOfCluster(c) === 'ark' && (katalog.get(L(c)) || []).some((g) => U(g.env) === 'PROD');
  const dogrulanan = [];
  for (const a of b.nameCandidates) {
    const ns = T(a?.namespace);
    if (!adGecerliMi(ns, b.application)) continue;
    const clusters = [
      ...new Set(
        (okumalar || [])
          .filter(
            (o) =>
              o?.ok &&
              L(o.namespace) === L(ns) &&
              prodMu(o.cluster) &&
              addanOkumasiUyar(o, ns, b.application),
          )
          .map((o) => T(o.cluster)),
      ),
    ];
    if (clusters.length) dogrulanan.push({ aday: { ...a, namespace: ns }, clusters });
  }
  if (dogrulanan.length === 1) return { durum: 'dogrulandi', ...dogrulanan[0] };
  if (dogrulanan.length > 1)
    return { durum: 'belirsiz', namespaces: dogrulanan.map((d) => d.aday.namespace) };
  return { durum: 'dogrulanamadi' };
}

/**
 * Dogrulanan addan hedefi -> nonGlomoSatiri `ozel`'i: /config adresi eski sunucularin bu uygulama icin
 * proxy ettigi ad (hedef), yalniz dogrulanan PROD cluster'larla; baska satirla paylasilmaz (hedef basina satir).
 */
function addanOzel(b, clusters) {
  return {
    hedef: T(b.hedef),
    clusters,
    routeDetay: [{ host: L(b.hedef), clusters, spa: true, terms: [], paylasilan: false }],
  };
}

/**
 * Elle eklenen (kurum ayari nginx.paketKurulumEk) uygulamalar: gecersiz girdi ve tasima gorunumunun henuz
 * hesaplamadigi girdi `adayDisi`'ye yazilir; kalanlar `bekleyen` (OpenShift dogrulamasi hesapla()'da).
 * Tasima cozumunde ayni (ns, app) uygulama satiri varsa elle girdi o satira birlesir (tek satir).
 */
function elleKaynagi(g, elleEk, adayDisi, { satiri, kesifTum }) {
  const tasima = new Set((g.apps || []).map((a) => anahtar(a.namespace, a.application)));
  const gecersiz = (hedef) =>
    adayDisi.push({
      hedef: T(hedef).slice(0, ELLE_HAM_TAVAN),
      namespace: null,
      application: null,
      neden: 'elle-ekleme-gecersiz',
      adaylar: [],
    });
  for (const ham of new Set((elleEk.gecersiz || []).map(T))) gecersiz(ham);
  // Alan yok: sessiz (zorunlu degil). Okunamaz / bozuk / liste degil: bos liste diye yutulmaz.
  if (elleEk.hata && !elleEk.yok && !(elleEk.gecersiz || []).length)
    adayDisi.push({
      hedef: 'nginx.paketKurulumEk',
      namespace: null,
      application: null,
      neden: 'elle-ekleme-ayar-hatasi',
      adaylar: [],
    });
  const bekleyen = [];
  let taramaBekleyen = 0;
  const tasimadaki = [];
  for (const e of elleEk.liste || []) {
    const ns = T(e.namespace);
    const app = T(e.application);
    const k = anahtar(ns, app);
    if (!adGecerliMi(ns, app)) gecersiz(`${ns}/${app}`);
    else if (tasima.has(k)) tasimadaki.push(k);
    else if (Object.hasOwn(g.ekDizinler || {}, k))
      bekleyen.push({
        hedef: `${ns}/${app}`,
        application: app,
        nameCandidates: [{ namespace: ns, ...g.ekDizinler[k] }],
      });
    else {
      taramaBekleyen += 1;
      adayDisi.push({
        hedef: `${ns}/${app}`,
        namespace: ns,
        application: app,
        neden: 'elle-ekleme-tarama-bekliyor',
        adaylar: [],
      });
    }
  }
  const kesifIx = new Map(kesifTum.map((a) => [anahtar(a?.namespace, a?.application), a]));
  return {
    bekleyen,
    tasimadaki,
    taramaBekleyen,
    /** Dogrulanan elle girdi -> nonGlomoSatiri sonucu; /config SPA kesfinin route'larindan. */
    satir(b, d) {
      const a = {
        namespace: d.aday.namespace,
        application: b.application,
        perHost: d.aday.perHost,
        perHostAlt: d.aday.perHostAlt,
      };
      const kesif = kesifIx.get(anahtar(a.namespace, a.application));
      return satiri(a, {
        kaynak: 'elle',
        hedef: null,
        clusters: d.clusters,
        routeDetay: (kesif?.routeDetay || []).map((x) => ({ ...x })),
      });
    },
  };
}

/**
 * GLOMO DISI KAYNAK (saf): tasima gorunumu (loadMigration) + SPA kesfi uygulamalari + intranet sunuculari.
 * Izinli sunucu = 'other'.yeni - intranet - Glomo yeni (HOST_RE). Disarida kalan `haricSunucu` ile gorunur.
 * @param {{migration: object, kesifApps: object[]|null, intranetSunuculari: string[]}} k
 */
function nonGlomoSatirlari(k, simdi, elleEk = { liste: [], gecersiz: [] }) {
  const gruplar = k?.migration?.groups || [];
  const g = gruplar.find((x) => x.id === 'other');
  if (!g) throw hata(502, "Production Taşımaları'nda Glomo dışı grup ('other') yok.");
  const yasak = new Set([
    ...(k.intranetSunuculari || []).map(U),
    ...gruplar.filter((x) => x.id === 'glomo').flatMap((x) => (x.newHosts || []).map(U)),
  ]);
  const izinli = [];
  const haricSunucu = [];
  for (const h of [...new Set((g.newHosts || []).map(U))])
    (HOST_RE.test(h) && !yasak.has(h) ? izinli : haricSunucu).push(h);
  const dizinDurum = dizinDurumu(k.migration, simdi);
  const kesifIx = Array.isArray(k.kesifApps)
    ? new Map(
        k.kesifApps
          .filter((a) => a?.spa === 'evet')
          .map((a) => [anahtar(a.namespace, a.application), a]),
      )
    : null;
  const rows = [];
  const say = { tamam: 0, taranmayan: 0 };
  for (const a of g.apps || []) {
    const s = nonGlomoSatiri(a, izinli, dizinDurum === 'var', kesifIx);
    if (s.row) rows.push(s.row);
    else say[s.durum] += 1;
  }
  // Addan cikarilan hedefler: OpenShift okumasi hesapla()'da; dogrulanirsa satir burada kurulur.
  const fqdnSonra = (h) => Number(!h.includes('.'));
  const bekleyen = (g.unresolved || [])
    .filter(addanMi)
    .map((u) => ({
      hedef: T(u.target),
      application: T(u.application),
      nameCandidates: u.nameCandidates,
    }))
    .sort((x, y) => fqdnSonra(x.hedef) - fqdnSonra(y.hedef));
  const addanAnahtarlar = new Set();
  const addan = {
    bekleyen,
    /** Dogrulanan hedef -> {row} | {durum}; ayni (ns, app) zaten cozulmus satirsa 'yinelenen'. */
    satir(b, d) {
      const a = {
        namespace: d.aday.namespace,
        application: b.application,
        perHost: d.aday.perHost,
        perHostAlt: d.aday.perHostAlt,
      };
      const k = anahtar(a.namespace, a.application);
      // Cozulmus satir ya da ayni uygulamanin onceki addan hedefi (FQDN + ciplak upstream adi) varsa tekrar
      // satir kurulmaz; bekleyen FQDN once siralidir (/config adresi gecerli olan kalir).
      if (addanAnahtarlar.has(k) || rows.some((r) => anahtar(r.namespace, r.application) === k))
        return { durum: 'yinelenen' };
      addanAnahtarlar.add(k);
      return nonGlomoSatiri(a, izinli, dizinDurum === 'var', kesifIx, addanOzel(b, d.clusters));
    },
    say,
    /** Dogrulanan addan kimlikleri (satiri olsun olmasin): elle girdi bunlari yeniden dogrulayip saymaz. */
    dogrulanan: addanAnahtarlar,
  };
  const filoAdayDisi = adayDisiListesi(g);
  const elle = elleKaynagi(g, elleEk, filoAdayDisi, {
    satiri: (a, ozel) => nonGlomoSatiri(a, izinli, dizinDurum === 'var', kesifIx, ozel),
    kesifTum: Array.isArray(k.kesifApps) ? k.kesifApps : [],
  });
  return {
    rows,
    izinli,
    addan,
    elle,
    meta: {
      dizinTarihi: k.migration?.dirScanDate || null,
      dizinDurum,
      filoBilgi: {
        sunucular: izinli,
        haricSunucu,
        kesifDurum: kesifIx ? 'var' : 'okunamadi',
        tamamUygulama: say.tamam,
        taranmayanUygulama: say.taranmayan,
        adayDisi: filoAdayDisi,
      },
    },
  };
}

/** Glomo disi kaynagi: deps.loadNonGlomo(fresh) -> {migration, kesifApps, intranetSunuculari}. */
async function nonGlomoKaynagi(deps, fresh, simdi, o = {}) {
  // Elle ekleme listesi YALNIZ kurum ayarindan (istemci ve deps tasimaz).
  const elleEk = require('../util/kurum-ayari.cjs').uygulamaListesi('nginx.paketKurulumEk');
  const sonuc = nonGlomoSatirlari(await deps.loadNonGlomo(fresh), simdi, elleEk);
  // Yenile: listeye yeni eklenen girdinin dizin bilgisi icin tasima gorunumu de tazelenir (yalniz gerekirse).
  if (!o.tasimaTaze || !sonuc.elle.taramaBekleyen) return sonuc;
  return nonGlomoSatirlari(await deps.loadNonGlomo(fresh, { tasimaTaze: true }), simdi, elleEk);
}

const KAYNAKLAR = { intranet: intranetKaynagi, nonglomo: nonGlomoKaynagi };

/** Son denemenin sunuculari filonun izinli sunucularina daraltilir (obur filonun isi gorunmesin). */
function sonDenemeSuz(d, izinli) {
  if (!d || !izinli) return d;
  const sunucular = d.sunucular.filter((s) => izinli.has(U(s.host)));
  return sunucular.length ? { ...d, sunucular } : null;
}

/**
 * Addan cikarilan hedefleri OpenShift okumasiyla dogrular. Dogrulanan ve yeni sunucularda eksik olan
 * satirlar (okumalariyla) doner; dogrulanamayan / belirsiz hedef kaynak.meta.filoBilgi.adayDisi'ye eklenir.
 * Katalog okunamazsa hicbiri dogrulanmaz (PROD cluster bilinmez).
 */
async function addanSatirlari(kaynak, katalog, katalogHata) {
  const { bekleyen, satir, say } = kaynak.addan;
  const { sinirliParalel } = require('../app-hub/veri.cjs')._ic;
  const okumalar = await sinirliParalel(bekleyen, PARALEL, (b) =>
    okumalariOku(b.application).catch(() => []),
  );
  const satirlar = [];
  const okumaListesi = [];
  const adayDisi = kaynak.meta.filoBilgi.adayDisi;
  bekleyen.forEach((b, i) => {
    const d = katalogHata ? { durum: 'dogrulanamadi' } : addanDogrula(b, okumalar[i], katalog);
    if (d.durum !== 'dogrulandi') {
      adayDisi.push({
        hedef: b.hedef,
        namespace: null,
        application: b.application,
        neden: d.durum === 'belirsiz' ? 'belirsiz' : 'addan-dogrulanamadi',
        // belirsiz: dogrulanan namespace'ler; dogrulanamadi: denenenler.
        adaylar: (d.durum === 'belirsiz'
          ? d.namespaces
          : b.nameCandidates.map((c) => T(c?.namespace))
        ).map((ns) => `${ns}/${b.application}`),
      });
      return;
    }
    const s = satir(b, d);
    if (s.row) {
      satirlar.push(s.row);
      okumaListesi.push(okumalar[i]);
    } else if (s.durum in say) say[s.durum] += 1;
  });
  kaynak.meta.filoBilgi.tamamUygulama = say.tamam;
  kaynak.meta.filoBilgi.taranmayanUygulama = say.taranmayan;
  return { satirlar, okumaListesi };
}

/**
 * Elle eklenen uygulamalari OpenShift okumasiyla dogrular (addanDogrula, tek namespace). Ayni (ns, app) zaten
 * satirsa (tasima cozumu ya da addan) yeni satir kurulmaz, o satir `elle` isaretlenir. Dogrulanamayan girdi
 * `adayDisi` 'elle-ekleme-ocp-yok'. Katalog okunamazsa hicbiri dogrulanmaz.
 */
async function elleSatirlari(kaynak, rows, katalog, katalogHata) {
  const { bekleyen, tasimadaki, satir } = kaynak.elle;
  const addanDogrulanan = kaynak.addan?.dogrulanan || new Set();
  const ix = new Map(rows.map((r) => [anahtar(r.namespace, r.application), r]));
  const cozulen = new Set(tasimadaki);
  for (const k of tasimadaki) if (ix.has(k)) ix.get(k).elle = true;
  const yeni = bekleyen.filter((b) => {
    const k = anahtar(b.nameCandidates[0].namespace, b.application);
    const r = ix.get(k);
    if (r) r.elle = true;
    // Addan zaten dogruladi (satiri yoksa tamam / taranmayan sayildi): yeniden dogrulanmaz, sayilmaz.
    if (r || addanDogrulanan.has(k)) cozulen.add(k);
    return !cozulen.has(k);
  });
  const { sinirliParalel } = require('../app-hub/veri.cjs')._ic;
  const izler = await sinirliParalel(yeni, PARALEL, (b) =>
    okumalariIzli(b.application).catch(() => ({ okumalar: [], hata: true })),
  );
  const okumalar = izler.map((x) => x.okumalar);
  const satirlar = [];
  const okumaListesi = [];
  const { filoBilgi } = kaynak.meta;
  yeni.forEach((b, i) => {
    const dogrulama = katalogHata
      ? { durum: 'dogrulanamadi' }
      : addanDogrula(b, okumalar[i], katalog);
    if (dogrulama.durum !== 'dogrulandi') {
      filoBilgi.adayDisi.push({
        hedef: b.hedef,
        namespace: b.nameCandidates[0].namespace,
        application: b.application,
        // Okuma hatasi "OpenShift'te yok" diye gosterilmez (yonetici namespace'i bosuna degistirmesin).
        neden: katalogHata || izler[i].hata ? 'elle-ekleme-ocp-okunamadi' : 'elle-ekleme-ocp-yok',
        adaylar: [],
      });
      return;
    }
    cozulen.add(anahtar(b.nameCandidates[0].namespace, b.application));
    const s = satir(b, dogrulama);
    if (s.row) {
      satirlar.push(s.row);
      okumaListesi.push(okumalar[i]);
    } else if (s.durum === 'tamam') filoBilgi.tamamUygulama += 1;
    else if (s.durum === 'taranmayan') filoBilgi.taranmayanUygulama += 1;
  });
  filoBilgi.adayDisi = elleIleCozulenDus(filoBilgi.adayDisi, cozulen);
  return { satirlar, okumaListesi };
}

/** Elle girdiyle cozulen (ns, app) icin eski aday disi kaydi (elle-ekleme-* disi) duser. */
const ELLE_DISI_NEDENLER = new Set(['spa-degil', 'cozulemedi', 'belirsiz', 'addan-dogrulanamadi']);
function elleIleCozulenDus(adayDisi, cozulen) {
  if (!cozulen.size) return adayDisi;
  return adayDisi.filter(
    (x) =>
      !ELLE_DISI_NEDENLER.has(x.neden) ||
      !(
        cozulen.has(anahtar(x.namespace, x.application)) ||
        (x.adaylar || []).some((a) => cozulen.has(L(a)))
      ),
  );
}

/** Tum aday hesabi (filo basina). */
async function hesapla(filo, deps, fresh, o = {}) {
  const simdi = Date.now();
  const ob = _onbellek.get(filo.id);
  if (!fresh && ob && simdi - ob.at < ONBELLEK_MS) return ob.deger;
  const kaynak = await KAYNAKLAR[filo.id](deps, fresh, simdi, o);
  const rows = [...kaynak.rows];
  const izinli = kaynak.izinli ? new Set(kaynak.izinli) : null;
  const { katalog, katalogHata } = await katalogOku();
  const sonDenemeler = await sonDenemeleriOku().catch(() => new Map());
  const yakin = await yakinKurulumlariOku(simdi);
  const { sinirliParalel } = require('../app-hub/veri.cjs')._ic;
  const okumalar = await sinirliParalel(rows, PARALEL, (r) =>
    okumalariOku(T(r.application)).catch(() => []),
  );
  if (kaynak.addan) {
    const { satirlar, okumaListesi } = await addanSatirlari(kaynak, katalog, katalogHata);
    rows.push(...satirlar);
    okumalar.push(...okumaListesi);
  }
  if (kaynak.elle) {
    const { satirlar, okumaListesi } = await elleSatirlari(kaynak, rows, katalog, katalogHata);
    rows.push(...satirlar);
    okumalar.push(...okumaListesi);
  }
  const adaylar = rows.map((r, i) =>
    adayKur(r, {
      katalog,
      katalogHata,
      okumalar: okumalar[i],
      simdi,
      yakin,
      izinli,
      hedefEtiketi: filo.hedefEtiketi,
      sonDeneme: sonDenemeSuz(sonDenemeler.get(anahtar(r.namespace, r.application)), izinli),
    }),
  );
  const deger = {
    hesaplandi: new Date(simdi).toISOString(),
    dizinTarihi: kaynak.meta.dizinTarihi,
    dizinDurum: kaynak.meta.dizinDurum,
    adaylar,
    izinli: kaynak.izinli,
    ...(kaynak.meta.filoBilgi ? { filoBilgi: kaynak.meta.filoBilgi } : {}),
  };
  _onbellek.set(filo.id, { at: simdi, deger });
  return deger;
}

function disaVer(a) {
  const gorunen = { ...a };
  delete gorunen._configUrls;
  return gorunen;
}

// ── AWX ────────────────────────────────────────────────────────────────────────

/** AWX'e giden kalem (spi_items[]): kimlik + config_urls. cluster bilgi icindir, playbook kullanmaz. */
const kalem = (a) => ({
  id: `${a.namespace}/${a.application}`,
  namespace: a.namespace,
  application: a.application,
  version: a.surum,
  cluster: a.cluster,
  hosts: [...a.hedefler],
  config_urls: [...a._configUrls],
});

/** Is gecmisi / denetim / yanit icin kalem kimligi (config_urls yazilmaz). */
const kimlik = (k) => ({
  id: k.id,
  namespace: k.namespace,
  application: k.application,
  version: k.version,
  cluster: k.cluster,
  hosts: [...k.hosts],
});

/** Govde secimini dogrular. Donus: { secim } ya da { hata }. */
function secimDogrula(body) {
  const s = body && Array.isArray(body.secim) ? body.secim : null;
  if (!s?.length) return { hata: 'En az bir uygulama seçin.' };
  if (s.length > KALEM_TAVAN) return { hata: `Bir işte en çok ${KALEM_TAVAN} uygulama.` };
  const secim = s.map((x) => ({ namespace: T(x?.namespace), application: T(x?.application) }));
  if (secim.some((x) => !adGecerliMi(x.namespace, x.application)))
    return { hata: 'Geçersiz namespace ya da uygulama adı.' };
  if (new Set(secim.map((x) => anahtar(x.namespace, x.application))).size !== secim.length)
    return { hata: 'Aynı uygulama iki kez seçildi.' };
  return { secim };
}

/** Secimi taze aday hesabina esler; kurulabilir olmayanlar hata. */
function secimiEsle(secim, adaylar) {
  const ix = new Map(adaylar.map((a) => [anahtar(a.namespace, a.application), a]));
  const secilen = [];
  const red = [];
  for (const s of secim) {
    const a = ix.get(anahtar(s.namespace, s.application));
    if (a?.kurulabilir) secilen.push(a);
    else red.push(`${s.namespace}/${s.application}`);
  }
  return { secilen, red };
}

async function gecmisYaz(filo, u, serverId, templateId, mod, job, items) {
  // Intranet params'i eskisiyle birebir (filo alani yalniz Glomo disinda; ayirt edici platform).
  const params = { platform: filo.platform, mode: mod, items };
  if (filo.id !== 'intranet') params.filo = filo.id;
  try {
    await require('../db/index.cjs').query(
      `INSERT INTO ansible_job_history (username, awx_server_id, template_id, template_name, job_id, status, params) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        u.username || 'unknown',
        serverId,
        templateId,
        `${filo.templateOnek}: ${mod === 'apply' ? 'uygula' : 'plan'}`,
        job?.jobId,
        job?.status || 'pending',
        JSON.stringify(params),
      ],
    );
    return null;
  } catch (e) {
    console.error(`${filo.log} paket kurulumu is gecmisi yazilamadi:`, e.message);
    return `İş başladı ama iş geçmişine yazılamadı (${e.message}): bu iş eşzamanlı iş denetiminde ve sonuç ekranında görünmez; bitene kadar aynı uygulamada yeni iş başlatmayın, sonucu AWX'ten izleyin.`;
  }
}

function denetle(req, eylem, detay) {
  try {
    require('../audit/index.cjs').auditPortal(req, eylem, { detail: JSON.stringify(detay) });
  } catch {
    /* best-effort */
  }
}

// ── Is sonucu ──────────────────────────────────────────────────────────────────

async function isSahipligi(filo, serverId, jobId) {
  const { rows } = await require('../db/index.cjs').query(
    `SELECT TOP 2 template_id, template_name, params, username, started_at
       FROM ansible_job_history
      WHERE awx_server_id = $1 AND job_id = $2 AND template_name LIKE $3
      ORDER BY id DESC`,
    [serverId, jobId, `${filo.templateOnek}%`],
  );
  if (rows?.length !== 1) return null;
  let params = null;
  try {
    params = JSON.parse(rows[0].params);
  } catch {
    return null;
  }
  const templateId = Number(rows[0].template_id);
  if (
    params?.platform !== filo.platform ||
    !Array.isArray(params.items) ||
    !Number.isInteger(templateId)
  )
    return null;
  if (params.mode !== 'plan' && params.mode !== 'apply') return null;
  return {
    templateId,
    mod: params.mode,
    items: params.items,
    kullanici: rows[0].username || null,
    sablonAdi: rows[0].template_name || '',
    baslangic: rows[0].started_at || null,
  };
}

function idKumesi(items) {
  return [...new Set((items || []).map((i) => T(i?.id)))].sort((a, b) => a.localeCompare(b));
}

function artifactEslesir(sonuc, sahiplik) {
  if (!sonuc || typeof sonuc !== 'object' || !Array.isArray(sonuc.items)) return false;
  if (sonuc.mode && sonuc.mode !== sahiplik.mod) return false;
  const a = idKumesi(sonuc.items);
  const b = idKumesi(sahiplik.items);
  return a.length === b.length && sonuc.items.length === a.length && a.every((x, i) => x === b[i]);
}

/** Planlanan her (kalem, sunucu) icin bir satir; artifact'te olmayan sunucu FAIL 'sonuc-yok'. */
function tabloSatirlari(sonuc, sahiplik) {
  const sonucIx = new Map(sonuc.items.map((i) => [T(i.id), i]));
  const satirlar = [];
  for (const p of sahiplik.items) {
    const r = sonucIx.get(T(p.id)) || {};
    const hostIx = new Map((r.hosts || []).map((h) => [U(h?.host), h]));
    for (const host of p.hosts || []) {
      const h = hostIx.get(U(host));
      const status = SONUC_DURUM.has(h?.status) ? h.status : 'FAIL';
      satirlar.push({
        namespace: T(p.namespace).slice(0, 63),
        application: T(p.application).slice(0, 253),
        version: T(p.version).slice(0, 128),
        cluster: T(p.cluster).slice(0, 100),
        host: U(host).slice(0, 64),
        status,
        step: T(h ? h.step : 'sonuc-yok').slice(0, 32),
        message: T(h ? h.message : 'Sunucu sonucu yayınlanmadı.').slice(0, MESAJ_TAVAN),
      });
    }
  }
  return satirlar;
}

/** Ayni (server, job) bir kez yazilir. Donus: yeni yazildiysa true. */
async function sonucYaz(serverId, jobId, sahiplik, satirlar) {
  if (!satirlar.length) return false;
  return require('../db/index.cjs').transaction(async (tx) => {
    const { rows } = await tx.query(
      `SELECT TOP 1 id FROM spa_paket_kurulum WITH (UPDLOCK, HOLDLOCK) WHERE server_id = $1 AND job_id = $2`,
      [serverId, jobId],
    );
    if (rows.length) return false;
    await tx.query(
      `INSERT INTO spa_paket_kurulum (server_id, job_id, mod, namespace, application, version, cluster, host, status, step, message, kullanici)
       SELECT $1, $2, $3, j.namespace, j.application, j.version, j.cluster, j.host, j.status, j.step, j.message, $5
         FROM OPENJSON($4) WITH (
           namespace NVARCHAR(63) '$.namespace', application NVARCHAR(253) '$.application',
           version NVARCHAR(128) '$.version', cluster NVARCHAR(100) '$.cluster', host NVARCHAR(64) '$.host',
           status NVARCHAR(16) '$.status', step NVARCHAR(32) '$.step', message NVARCHAR(1000) '$.message'
         ) j`,
      [serverId, jobId, sahiplik.mod, JSON.stringify(satirlar), sahiplik.kullanici],
    );
    return true;
  });
}

// ── Plan baglama ve eszamanli is ───────────────────────────────────────────────

/** Govdedeki plan {serverId, jobId}; yoksa / gecersizse null. */
function planNumaralari(plan) {
  const serverId = Number(plan?.serverId);
  const jobId = Number(plan?.jobId);
  if (!Number.isInteger(serverId) || serverId < 0 || !Number.isInteger(jobId) || jobId <= 0)
    return null;
  return { serverId, jobId };
}

/** (ns/app) -> PLAN_OK sunucu kumesi. */
function planOkIndeksi(satirlar) {
  const ix = new Map();
  for (const s of satirlar) {
    const key = anahtar(s.namespace, s.application);
    if (!ix.has(key)) ix.set(key, new Set());
    if (s.status === 'PLAN_OK') ix.get(key).add(U(s.host));
  }
  return ix;
}

/** Plan isinin sunucu satirlari: tabloda varsa oradan; yoksa AWX artifact'inden okunur ve tabloya yazilir. */
async function planSatirlari(n, sahiplik) {
  const { rows } = await require('../db/index.cjs').query(
    `SELECT namespace, application, host, status FROM spa_paket_kurulum WHERE server_id = $1 AND job_id = $2`,
    [n.serverId, n.jobId],
  );
  if (rows?.length) return rows;
  let st;
  try {
    st = await require('../ansible/runner.cjs').getJobStatusOnServer(n.serverId, n.jobId);
  } catch (e) {
    throw hata(409, `Plan işinin durumu okunamadı: ${e?.message || e}`);
  }
  if (st?.templateId !== sahiplik.templateId)
    throw hata(409, 'Plan işinin AWX şablon kimliği iş geçmişiyle eşleşmiyor.');
  if (!BITTI.has(st.status)) throw hata(409, 'Plan işi henüz bitmedi.');
  const sonuc = require('../opsx/index.cjs').extractStatsKey(st.artifacts, STATS_KEY);
  if (!sonuc) throw hata(409, 'Plan işinin sonucu yayınlanmadı; yeniden planlayın.');
  if (!artifactEslesir(sonuc, sahiplik)) throw hata(409, 'Plan sonucu plan isteğiyle eşleşmiyor.');
  const satirlar = tabloSatirlari(sonuc, sahiplik);
  if (await sonucYaz(n.serverId, n.jobId, sahiplik, satirlar)) onbellekSil();
  return satirlar;
}

/** Apply'in dayandigi plani dogrular. Donus: { items: plan kalemleri, planOk: Map }. */
async function planiDogrula(n, ctx) {
  if (n.serverId !== ctx.serverId)
    throw hata(409, 'Plan başka bir AWX sunucusunda koşmuş; yeniden planlayın.');
  // Filo kapisi: oneki ve platformu obur filonun olan plan burada bulunmaz (404).
  const sahiplik = await isSahipligi(ctx.filo, n.serverId, n.jobId);
  if (!sahiplik) throw hata(404, `Plan işi bulunamadı (${ctx.filo.templateOnek} planı değil).`);
  if (sahiplik.mod !== 'plan' || sahiplik.sablonAdi !== planAdi(ctx.filo))
    throw hata(409, 'Belirtilen iş bir plan işi değil.');
  if (sahiplik.kullanici !== ctx.kullanici) throw hata(409, 'Plan başka bir kullanıcıya ait.');
  if (sahiplik.templateId !== ctx.templateId)
    throw hata(409, 'Plan başka bir AWX şablonuyla koşmuş; yeniden planlayın.');
  const t = sahiplik.baslangic ? new Date(sahiplik.baslangic).getTime() : Number.NaN;
  if (Number.isNaN(t) || ctx.simdi - t > PLAN_OMRU_MS)
    throw hata(409, 'Plan 2 saatten eski; yeniden planlayın.');
  const satirlar = await planSatirlari(n, sahiplik);
  return { items: sahiplik.items, planOk: planOkIndeksi(satirlar) };
}

/**
 * Taze kalemleri plana baglar: secim plan kalemlerinin alt kumesi, surum ayni, sunucular PLAN_OK ile taze
 * hedeflerin kesisimi; PLAN_OK sunucusu kalmayan kalem cikar. Donus: gonderilecek kalemler (sirasi korunur).
 */
function planaBagla(kalemler, plan) {
  const planIx = new Map((plan.items || []).map((p) => [anahtar(p?.namespace, p?.application), p]));
  const disarida = kalemler.filter((k) => !planIx.has(anahtar(k.namespace, k.application)));
  if (disarida.length)
    throw hata(409, `Planda olmayan seçim: ${disarida.map((k) => k.id).join(', ')}`);
  const sonuc = [];
  for (const k of kalemler) {
    const key = anahtar(k.namespace, k.application);
    const p = planIx.get(key);
    if (T(p.version) !== k.version)
      throw hata(
        409,
        `${k.id}: sürüm plandan sonra değişti (plan ${T(p.version)}, şimdi ${k.version}); yeniden planlayın.`,
      );
    const ok = plan.planOk.get(key) || new Set();
    const hosts = k.hosts.filter((h) => ok.has(U(h)));
    if (hosts.length) sonuc.push({ ...k, hosts });
  }
  if (!sonuc.length) throw hata(409, 'Planda PLAN_OK sunucusu kalan kalem yok; yeniden planlayın.');
  return sonuc;
}

async function isBittiMi(filo, serverId, jobId) {
  const { rows } = await require('../db/index.cjs').query(
    `SELECT TOP 1 1 AS var FROM spa_paket_kurulum WHERE server_id = $1 AND job_id = $2`,
    [serverId, jobId],
  );
  if (rows?.length) return true;
  let st;
  try {
    st = await require('../ansible/runner.cjs').getJobStatusOnServer(serverId, jobId);
  } catch (e) {
    throw hata(
      409,
      `Kurulum işi #${jobId} durumu AWX'ten okunamadı; eşzamanlı iş denetimi yapılamadığı için iş başlatılmadı: ${e?.message || e}`,
    );
  }
  if (!BITTI.has(st?.status)) return false;
  // Ekran yoklamadan kapanmis olabilir: bitmis isin sonucu burada da tabloya yazilir, yoksa
  // 24 saatlik yakin-kurulum kapisi bu sunuculari goremezdi.
  await sonucuSessizKaydet(filo, { serverId, jobId }, st);
  return true;
}

/** Bitmis isin artifact'i sahiplik ve kalemlerle eslesiyorsa tabloya yazar; hata kapilari durdurmaz. */
async function sonucuSessizKaydet(filo, n, st) {
  try {
    const sahiplik = await isSahipligi(filo, n.serverId, n.jobId);
    if (!sahiplik || st?.templateId !== sahiplik.templateId) return;
    const sonuc = require('../opsx/index.cjs').extractStatsKey(st.artifacts, STATS_KEY);
    if (!sonuc || !artifactEslesir(sonuc, sahiplik)) return;
    if (await sonucYaz(n.serverId, n.jobId, sahiplik, tabloSatirlari(sonuc, sahiplik)))
      onbellekSil();
  } catch (e) {
    console.warn(`${filo.log} is #${n.jobId} sonucu yazilamadi:`, e.message);
  }
}

/** Son 24 saatte baslamis, secimle kesisen ve bitmemis kurulum isi (ayni filo) varsa 409. */
async function eszamanliIsDenetle(filo, secim, simdi) {
  const istenen = new Set(secim.map((s) => anahtar(s.namespace, s.application)));
  const { rows } = await require('../db/index.cjs').query(
    `SELECT awx_server_id, job_id, params, started_at FROM ansible_job_history
      WHERE template_name LIKE $1 AND started_at >= DATEADD(HOUR, -24, GETUTCDATE())`,
    [`${filo.templateOnek}%`],
  );
  const isler = new Map();
  for (const r of rows || []) {
    if (!pencerede(r.started_at, ESZAMANLI_MS, simdi)) continue;
    let params = null;
    try {
      params = JSON.parse(r.params);
    } catch {
      continue;
    }
    if (params?.platform !== filo.platform || !Array.isArray(params.items)) continue;
    const kesisir = params.items.some((i) => istenen.has(anahtar(i?.namespace, i?.application)));
    const jobId = Number(r.job_id);
    if (kesisir && Number.isInteger(jobId) && jobId > 0)
      isler.set(`${r.awx_server_id}|${jobId}`, { serverId: Number(r.awx_server_id), jobId });
  }
  for (const is of isler.values())
    if (!(await isBittiMi(filo, is.serverId, is.jobId)))
      throw hata(409, `Bu uygulama için süren bir kurulum işi var (#${is.jobId}).`);
}

// ── Uclar ──────────────────────────────────────────────────────────────────────

// Gec require: auth modulu testlerde sahtelenir. Ad route-auth-order RO1b bekcisinin aradigi kapi adidir.
const requireAdmin = (req, res, next) => require('../auth/index.cjs').requireAdmin(req, res, next);

async function adaylarUcu(filo, req, res, deps) {
  try {
    const fresh = String(req.query.fresh || '') === '1';
    const d = await hesapla(filo, deps, fresh, { tasimaTaze: fresh });
    const adaylar = d.adaylar.map(disaVer);
    res.json({
      ok: true,
      // Intranet yaniti eskisiyle birebir; Glomo disi filo kimligi ve kaynak bilgisini ek tasir.
      ...(filo.id === 'intranet' ? {} : { filo: filo.id }),
      hesaplandi: d.hesaplandi,
      dizinTarihi: d.dizinTarihi,
      dizinDurum: d.dizinDurum,
      ozet: { toplam: adaylar.length, kurulabilir: adaylar.filter((a) => a.kurulabilir).length },
      adaylar,
      ...(d.filoBilgi ? { filoBilgi: d.filoBilgi } : {}),
    });
  } catch (e) {
    console.error(`${filo.log} paket adaylari hatasi:`, e.message);
    res.status(502).json({ ok: false, error: 'Paket adayları hesaplanamadı.' });
  }
}

/**
 * Filonun izinli sunuculari: kalemlerin her sunucusu listede olmali (savunma; aday hesabi zaten suzer).
 * Intranet'te liste yok. spi_allowed_hosts GONDERILMEZ (iki filoda da): playbook'un izinli sunucu kapisi
 * AWX sablonunun Variables alanindaki yonetici listesidir ve Portal'dan BAGIMSIZ ikinci kapi olarak kalir
 * (Glomo disi sunucular o listeye elle eklenir; eklenmediyse plan girdi kapisinda guvenle durur).
 */
function izinliSunucuDenetle(filo, items, izinli) {
  if (filo.id === 'intranet') return;
  const kume = new Set((izinli || []).map(U));
  if (!kume.size)
    throw hata(409, `${filo.hedefEtiketi} listesi boş (kurum ayarı); iş başlatılmadı.`);
  const disarida = items.flatMap((k) => k.hosts.filter((h) => !kume.has(U(h))));
  if (disarida.length)
    throw hata(409, `İzinli olmayan sunucu: ${[...new Set(disarida)].join(', ')}`);
}

async function kurUcu(filo, req, res, deps) {
  const b = req.body || {};
  const sd = secimDogrula(b);
  if (sd.hata) return res.status(400).json({ ok: false, error: sd.hata });
  const uygula = b.apply === true;
  if (uygula && T(b.onayMetni) !== 'PROD')
    return res.status(428).json({ ok: false, error: 'Uygulamak için onay kutusuna PROD yazın.' });
  const planNo = uygula ? planNumaralari(b.plan) : null;
  if (uygula && !planNo)
    return res
      .status(400)
      .json({ ok: false, error: 'Uygulama bir plana bağlı olmalı: plan {serverId, jobId}.' });
  const { templateId, serverId, keyName } =
    await require('../app-hub/index.cjs').resolveByKey(REGISTRY_KEY);
  if (!templateId)
    return res.status(501).json({
      ok: false,
      error: `Paket kurulum playbook'u tanımlı değil: Admin › Playbook Kayıtları › "${keyName}" satırına Template ID girilmeli.`,
    });
  let extraVars;
  try {
    const simdi = Date.now();
    const kullanici = req.session?.user?.username || 'unknown';
    const plan = planNo
      ? await planiDogrula(planNo, { filo, serverId, templateId, kullanici, simdi })
      : null;
    await eszamanliIsDenetle(filo, sd.secim, simdi);
    const d = await hesapla(filo, deps, true);
    const es = secimiEsle(sd.secim, d.adaylar);
    if (es.red.length)
      return res
        .status(400)
        .json({ ok: false, error: `Kurulabilir değil: ${es.red.join(', ')}. Sayfayı yenileyin.` });
    const tumKalemler = es.secilen.map(kalem);
    const items = plan ? planaBagla(tumKalemler, plan) : tumKalemler;
    izinliSunucuDenetle(filo, items, d.izinli);
    extraVars = { spi_mode: uygula ? 'apply' : 'plan', spi_items: items };
  } catch (e) {
    return res.status(e.status || 502).json({ ok: false, error: e.message });
  }
  return baslat(req, res, { filo, serverId, templateId, extraVars, uygula });
}

async function baslat(req, res, { filo, serverId, templateId, extraVars, uygula }) {
  const mod = extraVars.spi_mode;
  const items = extraVars.spi_items.map(kimlik);
  try {
    const tp = require('../ansible/template-preflight.cjs');
    await tp.assertRegistryPlaybook(serverId, templateId, REGISTRY_KEY);
    await tp.assertTemplateAcceptsExtraVars(serverId, templateId, extraVars, {
      label: REGISTRY_KEY,
    });
    const u = req.session?.user || {};
    const job = await require('../ansible/runner.cjs').launchJobOnServer(
      serverId,
      templateId,
      extraVars,
      '',
      u,
    );
    const gecmisHatasi = await gecmisYaz(filo, u, serverId, templateId, mod, job, items);
    denetle(req, `${filo.eylemOnek}_${uygula ? 'uygula' : 'plan'}`, {
      items,
      serverId,
      jobId: job?.jobId || null,
      ...(gecmisHatasi ? { gecmisYazilamadi: true } : {}),
    });
    res.json({
      ok: true,
      serverId,
      jobId: job?.jobId || null,
      mod,
      items,
      ...(gecmisHatasi ? { uyari: gecmisHatasi } : {}),
    });
  } catch (e) {
    res.status(e.status || 502).json({ ok: false, error: e.message });
  }
}

function isNumaralari(req) {
  const serverId = Number(req.params.serverId);
  const jobId = Number(req.params.jobId);
  if (!Number.isInteger(serverId) || serverId < 0 || !Number.isInteger(jobId) || jobId <= 0)
    return null;
  return { serverId, jobId };
}

async function isUcu(filo, req, res, deps) {
  const n = isNumaralari(req);
  if (!n) return res.status(400).json({ ok: false, error: 'Geçersiz iş numarası.' });
  let sahiplik;
  try {
    sahiplik = await isSahipligi(filo, n.serverId, n.jobId);
  } catch (e) {
    return res.status(424).json({ ok: false, error: `İş kaydı okunamadı: ${e?.message || e}` });
  }
  if (!sahiplik)
    return res.status(404).json({ ok: false, error: `Bu iş bir ${filo.templateOnek} işi değil.` });
  try {
    const st = await require('../ansible/runner.cjs').getJobStatusOnServer(n.serverId, n.jobId);
    if (!Number.isInteger(st.templateId) || st.templateId !== sahiplik.templateId)
      return res
        .status(409)
        .json({ ok: false, error: 'AWX iş şablonu kimliği iş geçmişiyle eşleşmiyor.' });
    if (!BITTI.has(st.status)) return res.json({ ok: true, status: st.status, finished: false });
    return bitmisIs(res, deps, n, sahiplik, st);
  } catch (e) {
    res.status(502).json({ ok: false, error: `İş durumu okunamadı: ${e?.message || e}` });
  }
}

async function bitmisIs(res, deps, n, sahiplik, st) {
  const sonuc = require('../opsx/index.cjs').extractStatsKey(st.artifacts, STATS_KEY);
  if (!sonuc) {
    const error =
      st.status === 'successful'
        ? "İş bitti ama sonuç yayınlanmadı (playbook'un set_stats adımı)."
        : 'İş başarısız oldu ve sonuç yayınlanmadı; AWX iş çıktısına bakın.';
    return res.json({ ok: true, status: st.status, finished: true, error });
  }
  // Girdi kapisi dustu (playbook play 1 rescue, 2026-11-24): kalem yok, sebep yayinlanir; "eslesmiyor" denmez.
  if (sonuc.error && Array.isArray(sonuc.items) && !sonuc.items.length)
    return res.json({
      ok: true,
      status: st.status,
      finished: true,
      error: `Kurulum başlamadı (girdi kapısı): ${T(sonuc.error).slice(0, MESAJ_TAVAN)}`,
    });
  if (!artifactEslesir(sonuc, sahiplik))
    return res.status(409).json({ ok: false, error: 'İş sonucu kurulum isteğiyle eşleşmiyor.' });
  const satirlar = tabloSatirlari(sonuc, sahiplik);
  const yazildi = await sonucYaz(n.serverId, n.jobId, sahiplik, satirlar);
  if (yazildi) {
    onbellekSil();
    if (sahiplik.mod === 'apply' && satirlar.some((s) => s.status === 'OK'))
      deps.intranetOnbellekSil?.();
  }
  res.json({ ok: true, status: st.status, finished: true, sonuc });
}

/**
 * Uclari intranet router'ina baglar.
 * @param {import('express').Router} router
 * @param {{loadIntranet: (fresh: boolean) => Promise<object>, intranetOnbellekSil?: () => void}} deps
 */
function mount(router, deps) {
  const f = FILOLAR.intranet;
  router.get('/intranet/paket/adaylar', requireAdmin, (req, res) => adaylarUcu(f, req, res, deps));
  router.post('/intranet/paket/kur', requireAdmin, (req, res) => kurUcu(f, req, res, deps));
  router.get('/intranet/paket/is/:serverId/:jobId', requireAdmin, (req, res) =>
    isUcu(f, req, res, deps),
  );
}

/**
 * Glomo disi uclari Denetim router'ina baglar (/api/denetim/nginx-migration/paket/*: Denetim router'i
 * requireAuth + NginxConsole + tab:nginx:spa kapilarini uygular, burada her uc AYRICA requireAdmin).
 * @param {import('express').Router} router
 * @param {{loadNonGlomo: (fresh: boolean) => Promise<{migration: object, kesifApps: object[]|null, intranetSunuculari: string[]}>}} deps
 */
function mountNonGlomo(router, deps) {
  const f = FILOLAR.nonglomo;
  router.get('/nginx-migration/paket/adaylar', requireAdmin, (req, res) =>
    adaylarUcu(f, req, res, deps),
  );
  router.post('/nginx-migration/paket/kur', requireAdmin, (req, res) => kurUcu(f, req, res, deps));
  router.get('/nginx-migration/paket/is/:serverId/:jobId', requireAdmin, (req, res) =>
    isUcu(f, req, res, deps),
  );
}

module.exports = {
  mount,
  mountNonGlomo,
  FILOLAR,
  ADAY_DISI_NEDENLERI,
  onbellekSil,
  REGISTRY_KEY,
  STATS_KEY,
  TEMPLATE_ONEK,
  KALEM_TAVAN,
  HOST_TAVAN,
  UYARI_KODLARI,
  _ic: {
    uyarilariBirlestir,
    planaBagla,
    adayKur,
    surumHesapla,
    prodClusterlari,
    okumaSurumu,
    secimDogrula,
    configAdresleri,
    tabloSatirlari,
    artifactEslesir,
    nonGlomoSatirlari,
    addanDogrula,
    elleSatirlari,
    sunucuDurumu,
    dizinDurumu,
    sonDenemeSuz,
    izinliSunucuDenetle,
  },
};
