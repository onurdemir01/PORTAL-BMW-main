// server/crypto-hub/__tests__/values-compare.test.js — cluster values karsilastirmasi.
//
// Kullanici (2026-09-27): "Wyden aktif-pasif calisiyor, her ortam icin ayri cluster'lara
// ozgu values.yaml'lar var, bunlari Portal uzerinden karsilastirabilmek istiyoruz."
//
// VC1 anahtar bazli karsilastirma (satir bazli degil): sira degisikligi FARK DEGILDIR
// VC2 eksik anahtar "ayni" sayilmaz; okunamayan dosya karsilastirmaya GIRMEZ
// VC3 MASKE TUZAGI: iki FARKLI parola maskelendikten sonra "ayni" GORUNMEZ
// VC4 sunucu sozlesmesi: yol kapilari, salt okunurluk, maskelemeden ONCE karsilastirma
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const fs = require('node:fs');
const path = require('node:path');

const { anahtarla, karsilastir, clusterAdi } = require('../values-compare.cjs');

const SIR =
  /(pass|passwd|password|pwd|secret|token|apikey|api_key|accesskey|access_key|credential|keystore|truststore|private[_-]?key)/i;
const satirlar = (s) => s.split(String.fromCharCode(10));

test('VC1: anahtar bazli karsilastirma - sira degisikligi fark degildir', () => {
  const a = {
    path: '/vhosting/wyden/1.8.2/cldev1/ornek_values.yaml',
    lines: satirlar(
      ['global:', '  env: dev', '  replicas: 2', 'image:', '  tag: 1.8.2'].join(
        String.fromCharCode(10)
      )
    )
  };
  // AYNI icerik, BASKA sira. Satir bazli bir diff burada "her sey farkli" derdi.
  const b = {
    path: '/vhosting/wyden/1.8.2/cldev2/ornek_values.yaml',
    lines: satirlar(
      ['image:', '  tag: 1.8.2', 'global:', '  replicas: 2', '  env: dev'].join(
        String.fromCharCode(10)
      )
    )
  };

  const h = anahtarla(a.lines);
  assert.equal(h.get('global.env'), 'dev', 'girinti hiyerarsisi yol olarak kurulmuyor');
  assert.equal(h.get('image.tag'), '1.8.2');

  const r = karsilastir([a, b], null);
  assert.equal(r.karsilastirilabilir, true);
  assert.equal(r.anahtarSayi, 3, 'anahtar sayisi yanlis');
  assert.deepEqual(r.satirlar, [], 'sira degisikligi FARK olarak raporlandi');
  assert.deepEqual(
    r.okunan.map((f) => f.cluster),
    ['cldev1', 'cldev2']
  );

  // Gercek bir fark YAKALANMALI.
  const c = {
    path: '/vhosting/wyden/1.8.2/cldev3/ornek_values.yaml',
    lines: satirlar(
      'global:' +
        String.fromCharCode(10) +
        '  env: dev' +
        String.fromCharCode(10) +
        '  replicas: 4' +
        String.fromCharCode(10) +
        'image:' +
        String.fromCharCode(10) +
        '  tag: 1.8.2'
    )
  };
  const r2 = karsilastir([a, c], null);
  assert.equal(r2.farkliSayi, 1, 'gercek fark yakalanmadi');
  assert.equal(r2.satirlar[0].anahtar, 'global.replicas');
  assert.deepEqual(r2.satirlar[0].degerler, ['2', '4']);
});

test('VC2: eksik anahtar fark sayilir, okunamayan dosya karsilastirmaya girmez', () => {
  const LF = String.fromCharCode(10);
  const a = { path: '/vhosting/wyden/1.8.2/cldev1/v.yaml', lines: satirlar('a: 1' + LF + 'b: 2') };
  const b = { path: '/vhosting/wyden/1.8.2/cldev2/v.yaml', lines: satirlar('a: 1') };

  const r = karsilastir([a, b], null);
  // 'b' yalniz BIR dosyada var: bu bir FARKTIR, "ayni" degildir.
  assert.equal(r.farkliSayi, 1, 'eksik anahtar "ayni" sayildi');
  assert.equal(r.satirlar[0].anahtar, 'b');
  assert.equal(r.satirlar[0].eksikVar, true);
  assert.deepEqual(r.satirlar[0].degerler, ['2', null]);

  // OKUNAMAYAN DOSYA: karsilastirmaya girmez ve AYRICA raporlanir.
  const bozuk = { path: '/vhosting/wyden/1.8.2/cldev3/v.yaml', lines: [], error: 'dosya yok' };
  const r2 = karsilastir([a, b, bozuk], null);
  assert.equal(r2.okunan.length, 2, 'okunamayan dosya karsilastirmaya girdi');
  assert.equal(r2.okunamayan.length, 1);
  assert.equal(r2.okunamayan[0].cluster, 'cldev3');
  assert.equal(r2.okunamayan[0].error, 'dosya yok');
  assert.equal(r2.farkliSayi, 1, 'okunamayan dosya fark sayisini bozdu');

  // IKIDEN AZ okunan dosya: "uyumlu" DEMEK YANLIS olurdu.
  assert.equal(
    karsilastir([a, bozuk], null).karsilastirilabilir,
    false,
    'tek dosyayla karsilastirilabilir denildi'
  );
  assert.equal(karsilastir([], null).karsilastirilabilir, false);

  assert.equal(clusterAdi('/vhosting/wyden/1.8.2/cldev1/v.yaml'), 'cldev1');
  assert.equal(clusterAdi('v.yaml'), 'v.yaml', 'dizinsiz yolda dosya adina dusmuyor');
});

test('VC3: MASKE TUZAGI - iki farkli parola maskelenince "ayni" gorunmemeli', () => {
  const LF = String.fromCharCode(10);
  const [birinci, ikinci] = [sahteSir('birinci'), sahteSir('ikinci')];
  const a = {
    path: '/vhosting/wyden/1.8.2/cldev1/v.yaml',
    lines: satirlar('db:' + LF + `  password: ${birinci}` + LF + '  host: h1')
  };
  const b = {
    path: '/vhosting/wyden/1.8.2/cldev2/v.yaml',
    lines: satirlar('db:' + LF + `  password: ${ikinci}` + LF + '  host: h1')
  };

  const r = karsilastir([a, b], SIR);
  // Maskelenmis veri uzerinde karsilastirilsaydi ikisi de '****' olur, fark KAYBOLURDU.
  assert.equal(r.farkliSayi, 1, 'farkli iki parola maskeleme yuzunden "ayni" gorundu');
  const s = r.satirlar[0];
  assert.equal(s.anahtar, 'db.password');
  assert.equal(s.sirli, true, 'sir anahtari isaretlenmedi');
  // Fark RAPORLANIR ama deger GOSTERILMEZ.
  assert.deepEqual(s.degerler, ['****', '****'], 'sir degeri maskeliyken sizdi');

  // AYNI parola: fark YOK (maske yanlis alarm uretmemeli).
  const c = {
    path: '/vhosting/wyden/1.8.2/cldev2/v.yaml',
    lines: satirlar('db:' + LF + `  password: ${birinci}` + LF + '  host: h1')
  };
  assert.equal(karsilastir([a, c], SIR).farkliSayi, 0, 'ayni parola fark olarak raporlandi');

  // reveal: sirRe yoksa gercek degerler doner.
  assert.deepEqual(karsilastir([a, b], null).satirlar[0].degerler, [birinci, ikinci]);
});

test('VC4: sunucu sozlesmesi - yol kapilari, salt okunurluk, maskeleme sirasi', () => {
  const srv = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  // YORUMLARI AY: aciklama metinleri iddianin konusu degil (bu tuzak bu oturumda 4 kez vurdu).
  const kod = srv
    .split(String.fromCharCode(10))
    .filter((l) => !l.trim().startsWith('//'))
    .join(String.fromCharCode(10));
  const bekle = (parca, mesaj) => assert.ok(kod.includes(parca), mesaj);

  // KAPILAR: string aramasi degil, CAGIRARAK dogrulanir - yazim degisince test degil kapi
  // konusulur.
  const { normalizeOps, OPS } = require('../index.cjs');
  const tmz = (body) => normalizeOps({ action: 'values_files', ...body });
  const P = '/vhosting/wyden/1.8.2/cldev1/v.yaml';

  assert.equal(OPS.values_files.writes, false, 'okuma islemi YAZAN sayilmis');
  assert.deepEqual(tmz({ valuesPaths: [P] }).valuesPaths, [P], 'gecerli yol reddedildi');
  assert.throws(() => tmz({ valuesPaths: [] }), /seçilmedi/, 'bos liste gecti');
  assert.throws(
    () => tmz({ valuesPaths: new Array(9).fill(P) }),
    /en fazla 8/,
    'dosya sayisi sinirlanmamis'
  );
  assert.throws(
    () => tmz({ valuesPaths: ['/etc/passwd'] }),
    /vhosting/,
    '/vhosting disindaki yol gecti'
  );
  assert.throws(
    () => tmz({ valuesPaths: ['/vhosting/../etc/passwd'] }),
    /\.\./,
    "'..' iceren yol gecti"
  );
  assert.throws(
    () => tmz({ valuesPaths: [P + String.fromCharCode(10) + '/etc/passwd'] }),
    /Geçersiz karakter/,
    'satir sonu listeyi ikiye bolebiliyor'
  );
  // Ayni yol iki kez: bastion'da iki kez okunmasin.
  assert.deepEqual(tmz({ valuesPaths: [P, P] }).valuesPaths, [P], 'tekrarli yol ayiklanmadi');
  // Ham icerik VARSAYILAN OLARAK ISTENMEZ.
  assert.equal(tmz({ valuesPaths: [P] }).reveal, false, 'reveal varsayilani acik');
  assert.equal(tmz({ valuesPaths: [P], reveal: true }).reveal, true);

  bekle('valuesPaths.join(String.fromCodePoint(10))', 'yollar satir basina gonderilmiyor');
  bekle("toString('base64')", 'base64 kodlama yok');
  bekle('r' + String.fromCharCode(92) + 'n', 'satir sonu kontrolu yok');
  bekle('lines: maskValues(f.lines)', 'cluster dosyalari maskelenmiyor');
  bekle('crypto_hub_values_reveal', 'ham icerik denetime yazilmiyor');
  bekle('8 dosya', 'dosya sayisi sinirlanmamis');

  // SIRA: karsilastirma MASKELEMEDEN ONCE olmali (VC3'teki tuzak).
  // BOSLUKLARI NORMALLE: bicimlendirici (prettier) uzun cagriyi satirlara bolunce ham
  // dizge aramasi kirildi ve bekci YANLIS SEBEPLE kirmizi oldu. Iddia cagrinin nasil
  // bicimlendigi degil; VAR OLMASI ve maskelemeden ONCE gelmesi.
  const duz = kod.replace(/\s+/g, ' ');
  const iKarsilastir =
    duz.indexOf('.karsilastir( parsed.files') >= 0
      ? duz.indexOf('.karsilastir( parsed.files')
      : duz.indexOf('.karsilastir(parsed.files');
  const iMaske = duz.indexOf('lines: maskValues(f.lines)');
  assert.ok(iKarsilastir > 0, 'sunucu karsilastirmayi hic cagirmiyor');
  assert.ok(
    iKarsilastir < iMaske,
    'karsilastirma maskelemeden SONRA yapiliyor - farkli parolalar "ayni" gorunur'
  );
});

// ── VC5-VC8: rollout ile values uygulama (2026-09-28) ────────────────────────────────
// Kullanici: "sadece values degistirip mevcut surumu guncellemek" + "uygulanmadan once
// diff" + "helm template ile olusacak objeleri gormek" + cluster'lar arasi ESITLEME.

test('VC5: uygula() VAR OLAN anahtari gunceller, yolu dogru ayirt eder', () => {
  const { uygula } = require('../values-compare.cjs');
  const dosya = [
    'global:',
    '  env: dev',
    '  enabled: true',
    'db:',
    '  enabled: false',
    '  host: h1'
  ];
  const r = uygula(dosya, [{ anahtar: 'db.enabled', deger: 'true' }]);
  assert.equal(r.maskeli, false);
  assert.equal(r.degisen.length, 1);
  // AYNI ADLI anahtar iki blokta var: yol ayrimi olmasaydi global.enabled degisirdi.
  assert.equal(r.lines[2], '  enabled: true', 'yanlis bloktaki anahtar degistirildi');
  assert.equal(r.lines[4], '  enabled: true');
  // Dokunulmayan satirlar AYNEN kalmali.
  assert.deepEqual(
    [r.lines[0], r.lines[1], r.lines[3], r.lines[5]],
    ['global:', '  env: dev', 'db:', '  host: h1'],
    'ilgisiz satirlar bozuldu'
  );
  // Girinti korunmali: bozulan girinti YAML'i sessizce baska bir sey yapar.
  assert.ok(r.lines[4].startsWith('  '), 'girinti kayboldu');
});

test('VC6: uygula() olmayan anahtari EKLEMEZ, maskeli icerige HIC yazmaz', () => {
  const { uygula } = require('../values-compare.cjs');
  const dosya = ['global:', '  env: dev'];

  const r = uygula(dosya, [{ anahtar: 'global.replicas', deger: '4' }]);
  assert.deepEqual(r.degisen, [], 'olmayan anahtar yazildi');
  assert.equal(r.atlanan.length, 1, 'olmayan anahtar SESSIZCE yutuldu');
  assert.match(r.atlanan[0].sebep, /elle eklenmeli/);
  assert.deepEqual(r.lines, dosya, 'dosya degistirildi');

  // MASKELI ICERIK: tek bir '****' satiri bile varsa HICBIR SEY yazilmaz - maskeli metni
  // geri yazmak gercek parolayi silmek olurdu.
  const maskeliDosya = ['db:', '  password: ****', '  host: h1'];
  const m = uygula(maskeliDosya, [{ anahtar: 'db.host', deger: 'h2' }]);
  assert.equal(m.maskeli, true);
  assert.deepEqual(m.degisen, [], 'maskeli dosyaya yazildi');
  assert.deepEqual(m.lines, maskeliDosya, 'maskeli dosya degistirildi');
});

test('VC7: helm islemleri - yazan/okuyan ayrimi ve kapilar', () => {
  const { normalizeOps, OPS } = require('../index.cjs');
  const P = '/vhosting/wyden/1.8.2/cldev1/v.yaml';

  // ONIZLEME VE FARK SALT OKUNUR: onay penceresi istemezler.
  assert.equal(OPS.values_diff.writes, false, 'fark gosterimi YAZAN sayilmis');
  assert.equal(OPS.helm_template.writes, false, 'onizleme YAZAN sayilmis');
  // UPGRADE YAZAR: onaysiz kosmamali.
  assert.equal(OPS.helm_upgrade.writes, true, 'helm upgrade OKUYAN sayilmis');

  for (const action of ['helm_upgrade', 'helm_template', 'values_diff']) {
    const ok = normalizeOps({ action, release: 'wydenapp', valuesPath: P });
    assert.equal(ok.valuesPath, P, `${action}: gecerli yol reddedildi`);
    assert.throws(
      () => normalizeOps({ action, valuesPath: P }),
      /release/i,
      `${action}: release kapisi yok`
    );
    assert.throws(
      () => normalizeOps({ action, release: 'r', valuesPath: '/etc/passwd' }),
      /vhosting/,
      `${action}: /vhosting kapisi yok`
    );
    assert.throws(
      () => normalizeOps({ action, release: 'r', valuesPath: '/vhosting/../etc/x' }),
      /\.\./,
      `${action}: '..' kapisi yok`
    );

    // CHART VE SURUM ISTEMCIDEN ALINMAZ: aksi halde "yalniz values degisecek" diyen bir
    // istek govdesine baska bir chart/surum yazip SESSIZCE baska bir sey uygulayabilirdi.
    const kotu = normalizeOps({
      action,
      release: 'wydenapp',
      valuesPath: P,
      chartRef: 'kotu/chart',
      expectVersion: '9.9.9'
    });
    assert.equal(kotu.chartRef, '', `${action}: istemcinin chart'i gecti`);
    assert.equal(kotu.expectVersion, '', `${action}: istemcinin surumu gecti`);
  }
});

test('VC8: sunucu sozlesmesi - chart/surum sunucuda cozulur, olculemezse UYGULANMAZ', () => {
  const srv = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  const kod = srv
    .split(String.fromCharCode(10))
    .filter((l) => !l.trim().startsWith('//'))
    .join(String.fromCharCode(10));
  const bekle = (parca, mesaj) => assert.ok(kod.includes(parca), mesaj);

  bekle('crypto_hub_chart_ref', 'chart extra var olarak gonderilmiyor');
  bekle('crypto_hub_expect_version', 'kosan surum betige bildirilmiyor');
  bekle('chartRefOf(tenant)', 'chart katalogdan cozulmuyor');
  assert.match(kod, /versions\??\.running/, 'kosan surum taramadan okunmuyor');
  // OLCULEMEDIYSE UYGULAMA YOK: "ayni surum" guvencesi verilemeyecegi icin durulur.
  bekle('ÖLÇÜLEMEDİ', 'kosan surum olculemediginde islem yine baslatiliyor');
  // AWX isi helm'den ONCE olmemeli.
  bekle('crypto_hub_timeout = 900', 'AWX zaman asimi helm zaman asimindan genis degil');

  // ESITLEME ONIZLEMESI YAZMAZ: gercek yazma tek yoldan (values_put) gecer.
  const uc = srv.slice(srv.indexOf("router.post('/values-apply'"));
  assert.ok(uc.length > 0, 'values-apply ucu yok');
  assert.ok(
    !uc.slice(0, uc.indexOf('});')).includes('launchJobOnServer'),
    'esitleme onizlemesi AWX isi baslatiyor - yazma ikinci bir yol acmis'
  );
});

// ── CM1-CM4: config map duzenleme (2026-09-28) ───────────────────────────────────────
// Kullanici: "Crypto Hub'a config map'leri editleyebilmeleri icin bir ozellik ekle. Mesela
// Ledger Accounting Config Map'i degistirilince Ledger Accounting'in rollout edilmesi
// gerektiginde oraya yazalim."

test('CM1: rollout eslesmesi UC DURUM - kayitli / tahmin / yok (uydurulmaz)', () => {
  const { rolloutHedefleri } = require('../../../shared/cryptoHubConfigMaps.cjs');

  // KAYITLI: elle yazilmis, dogrulanmis eslesme.
  const k = rolloutHedefleri('wyden', 'ledger-accounting-config');
  assert.equal(k.kaynak, 'kayitli');
  assert.deepEqual(k.targets, ['deployment/ledger-accounting']);

  // TAHMIN: addan cikarilan oneri - KESIN GIBI gosterilmemeli.
  const t = rolloutHedefleri('wyden', 'wyden-extra-cm');
  assert.equal(t.kaynak, 'tahmin', 'ad-temelli oneri "kayitli" gibi dondu');
  assert.deepEqual(t.targets, ['deployment/wyden-extra']);
  assert.match(t.note, /kayıtlı değil|doğrulayın/i, 'tahmin oldugu soylenmiyor');

  // YOK: hicbir sey uydurulmaz. Yanlis bileseni rollout etmek, duzeltilmeye calisilan
  // kesintiyi buyutmenin en hizli yoludur.
  const y = rolloutHedefleri('wyden', 'rastgele');
  assert.equal(y.kaynak, 'yok');
  assert.deepEqual(y.targets, [], 'hedef bilinmiyorken hedef uyduruldu');

  // UYGULAMA AYRIMI: wyden kurali metaco'da KAYITLI sayilmamali.
  assert.notEqual(rolloutHedefleri('metaco', 'ledger-accounting-config').kaynak, 'kayitli');
});

test('CM2: configmap_put kapilari - ad, anahtar, tur, maske, bos', () => {
  const { normalizeOps, OPS } = require('../index.cjs');
  const g = (b) => normalizeOps({ action: 'configmap_put', ...b });

  assert.equal(OPS.configmaps.writes, false, 'listeleme YAZAN sayilmis');
  assert.equal(OPS.configmap_get.writes, false, 'okuma YAZAN sayilmis');
  assert.equal(OPS.configmap_put.writes, true, 'config map yazma OKUYAN sayilmis');

  assert.deepEqual(g({ cmName: 'ledger-config', data: { a: 'b' } }).cmData, { a: 'b' });
  // null = anahtari SIL (merge patch kurali) - gecerli bir deger.
  assert.deepEqual(g({ cmName: 'x', data: { a: null } }).cmData, { a: null });

  assert.throws(() => g({ cmName: 'Bad Name', data: { a: 'b' } }), /Geçersiz config map/);
  assert.throws(() => g({ cmName: 'x', data: {} }), /seçilmedi/, 'bos degisiklik gecti');
  assert.throws(() => g({ cmName: 'x', data: { 'boşluk lu': 'v' } }), /Geçersiz anahtar/);
  assert.throws(() => g({ cmName: 'x', data: { a: 5 } }), /metin olmalı/, 'sayi deger gecti');
  // MASKELI DEGER GERI YAZILAMAZ: '****' yazmak gercek degeri silmek olurdu.
  assert.throws(() => g({ cmName: 'x', data: { pass: '****' } }), /Maskelenmiş/);
});

test('CM3: "kaydedildi" ile "yururluge girdi" AYRI - betik ve ekran ayni seyi soyler', () => {
  // Bu ozelligin en onemli iddiasi: config map guncellenince POD'LAR ESKI degerlerle
  // kosmaya devam eder. Bunu soylemeyen bir ekran, degismedigi halde degisti sanilan bir
  // konfigurasyon birakir.
  const panel = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      '..',
      'src',
      'components',
      'crypto_hub',
      'ConfigMapsPanel.tsx'
    ),
    'utf8'
  );
  const duz = panel.replace(/\s+/g, ' ');
  assert.match(
    duz,
    /pod’lara yansımadı|pod'lara yansımadı/i,
    'ekran "pod-lara yansimadi" uyarisini vermiyor'
  );
  assert.match(duz, /rollout/i, 'ekran rollout gerektigini soylemiyor');
  // Rollout dugmesi ayni panelden kosmali: uyariyi okuyup baska ekrana gitmek zorunda
  // kalan kullanici, cogu zaman gitmez.
  assert.match(duz, /action: 'rollout'/, 'panelden rollout kosulamiyor');
  // TAHMIN ile KAYITLI ekranda AYRI yazilir.
  assert.match(duz, /Önerilen \(tahmin\)/, 'tahmin, kayitli eslesme gibi gosteriliyor');
});

test('CM4: sunucu sozlesmesi - yalniz data, merge patch, eslesme sunucuda', () => {
  const srv = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  const kod = srv
    .split(String.fromCharCode(10))
    .filter((l) => !l.trim().startsWith('//'))
    .join(String.fromCharCode(10))
    .replace(/\s+/g, ' ');

  // YALNIZ `data`: tum nesneyi apply etmek helm sahipligini bozabilirdi.
  assert.ok(
    kod.includes('JSON.stringify({ data: params.cmData })'),
    'patch govdesi yalnizca data alanini tasimiyor'
  );
  assert.ok(kod.includes('crypto_hub_cm_patch_b64'), 'patch base64 ile tasinmiyor');
  // ESLESME SUNUCUDA: istemci shared/ altindan import edemiyor; iki kopya eskirdi.
  assert.ok(
    kod.includes('rolloutHedefleri(tenant && tenant.app, c.name)') ||
      kod.includes('rolloutHedefleri(tenant?.app, c.name)'),
    'rollout eslesmesi sunucuda cozulmuyor'
  );
});
