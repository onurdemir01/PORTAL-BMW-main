// server/ansible/__tests__/rapor-gercek-kosum.test.js - AI Analist'in sunucu raporlari GERCEK ansible-playbook ile
// (duzenek: fixtures/ansible-kosum.cjs); sunucu komutlari sahte betiklerdir.
//   RAP1 JVM: ayrinti en cok bellek kullanan JVM'indir; jstat calismazsa sebebi yazar, Java yoksa ayrinti atlanir
//   RAP2 sistem sagligi: kernel gunlugu okunamadiysa sebep yazar, "hata yok" denmez
//   RAP3 disk: yarim kalan ya da kismen okunan tarama ve kurulu olmayan arac raporda belirtilir
//   RAP4 uzun satirlar kirpilir: dolu bir sunucunun raporu da AI sonuc sinirina sigar (yoksa bastaki bolumler dusler)
//   RAP5 web sunucusu: hatali yapilandirma hatasiyla yazar, "bulunamadi" yalniz arac kurulu degilse denir
// Ansible yoksa gerekceli atlanir.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  HAS_ANSIBLE,
  ATLA,
  duzenekKur,
  argumanlar,
  mesaj
} = require('./fixtures/ansible-kosum.cjs');

const UZUN = `/opt/java/bin/java -Xms1g -Xmx4g -XX:+UseG1GC -Dornek.ad=${'u'.repeat(400)}`;
const OKUNAMADI = 'dmesg: read kernel buffer failed: Operation not permitted';
const SINAMA = `case "$SAHTE-\${0##*/}" in
  dusuk-*|httpd-httpd) echo "syntax error" >&2; exit 1 ;;
  yok-*|httpd-apachectl) exit 127 ;;
esac
echo "syntax ok" >&2`;
const BETIKLER = {
  pgrep: `[ "$SAHTE" != yok ] && printf '%s\\n' "111 ${UZUN}" "222 ${UZUN}"`,
  ps: `
case "$*" in
  "-C java -o pid= --sort=-rss") [ "$SAHTE" = yok ] || printf '%7s\\n' 222 111 ;;
  "-ww -o args= -p 222") [ "$SAHTE" = dusuk ] && echo /opt/java/bin/java || echo "${UZUN}" ;;
  *) printf 'ornek %s ${UZUN}\\n' {1..20} ;;
esac`,
  jstat: `[ "$SAHTE" != dusuk ] || { echo "222 not found" >&2; exit 1; }
echo "olcum $1"`,
  dmesg: `[ "$SAHTE" != dusuk ] || { echo "${OKUNAMADI}" >&2; exit 1; }
echo "normal satir"
[ "$SAHTE" = yok ] || printf '%s ${UZUN}\\n' fail-{1..19} 'Out of memory' 'Killed process'`,
  timeout: 'shift; exec "$@"',
  du: `printf '%s\\n' "4M /var" "2G /opt"
case "$SAHTE" in dusuk) exit 1 ;; yok) exit 124 ;; esac`,
  lsof: `case "$SAHTE" in
  tam) echo "java 222 silinmis.log" ;;
  yok) exit 127 ;;
  *) exit 1 ;;
esac`,
  nginx: SINAMA,
  apachectl: SINAMA,
  httpd: SINAMA,
  id: `[ "$1" = -un ] && echo ornek || { [ "$SAHTE" = tam ] && echo 0 || echo 1000; }`
};
const RAPORLAR = {
  jvm: 'jvm_heap_status.yml',
  saglik: 'system_health_overview.yml',
  disk: 'disk_usage_status.yml',
  web: 'web_server_status.yml'
};

// tam: her sey okunur; dusuk: yetki yetmez ya da yapilandirma hatali; yok: proses / hata / arac yok, tarama yarim
// kalir; httpd: apachectl yok, httpd'nin yapilandirmasi hatali
const HALLER = ['tam', 'dusuk', 'yok'];
const SENARYOLAR = [
  ...Object.keys(RAPORLAR).flatMap((ad) => HALLER.map((hal) => [ad, hal])),
  ['web', 'httpd']
];

let duzenek;
let SONUC = {};

before(async () => {
  if (!HAS_ANSIBLE) {
    return;
  }
  duzenek = duzenekKur({ betikler: BETIKLER, yerel: [] });
  ({ sonuc: SONUC } = await duzenek.hepsiniOynat(
    Object.fromEntries(
      SENARYOLAR.map(([ad, hal]) => [
        `${ad}-${hal}`,
        { playbook: RAPORLAR[ad], ev: { target_hosts: 'localhost' }, ortam: { SAHTE: hal } }
      ])
    )
  ));
});

after(() => duzenek?.kapat());

test(
  'RAP1 JVM: en cok bellek kullanan JVM incelenir; okunamayan ve olmayan ayirt edilir',
  ATLA,
  () => {
    const rapor = (hal, gorev) => mesaj(SONUC[`jvm-${hal}`], gorev);
    assert.equal(rapor('tam', 'GC istatistikleri'), 'PID 222 olcum -gc');
    assert.equal(rapor('tam', 'GC kullanım yüzdesi'), 'olcum -gcutil');
    assert.equal(rapor('tam', 'JVM bayrakları'), '-Xms1g -Xmx4g -XX:+UseG1GC');
    assert.deepEqual(argumanlar(SONUC['jvm-tam'], 'jstat'), [
      ['-gc', '222', '2000', '5'],
      ['-gcutil', '222']
    ]);

    const sebep =
      '222 not found jstat çalıştırılamadı (JVM başka bir kullanıcıya aitse yetki gerekir)';
    assert.equal(rapor('dusuk', 'GC istatistikleri'), `PID 222 ${sebep}`);
    assert.equal(rapor('dusuk', 'GC kullanım yüzdesi'), sebep);
    assert.equal(rapor('dusuk', 'JVM bayrakları'), 'Bellek ya da GC bayrağı verilmemiş');

    assert.equal(rapor('yok', 'Java prosesleri'), 'Java prosesi bulunamadı');
    assert.deepEqual(argumanlar(SONUC['jvm-yok'], 'jstat'), []);
  }
);

test('RAP2 sistem sagligi: okunamayan kernel gunlugu "hata yok" sayilmaz', ATLA, () => {
  const rapor = (hal) => mesaj(SONUC[`saglik-${hal}`], 'Kernel hata/uyarı özeti');
  assert.match(rapor('tam'), /^fail-12 .* fail-19 .* Out of memory .* Killed process /);
  assert.equal(rapor('dusuk'), `dmesg okunamadı: ${OKUNAMADI}`);
  assert.equal(rapor('yok'), 'Hata satırı yok');
});

test('RAP3 disk: eksik tarama ve okunamayan proses raporda belirtilir', ATLA, () => {
  const rapor = (hal, gorev) => mesaj(SONUC[`disk-${hal}`], gorev);
  const dizinler = '2G /opt 4M /var';
  assert.equal(rapor('tam', 'dizinler özeti'), dizinler);
  assert.equal(
    rapor('dusuk', 'dizinler özeti'),
    `${dizinler} NOT: bazı dizinler okunamadı, liste eksik`
  );
  assert.equal(
    rapor('yok', 'dizinler özeti'),
    `${dizinler} NOT: tarama 10 saniyede bitmedi, liste eksik (en büyük dizinler görünmeyebilir)`
  );
  assert.equal(rapor('tam', 'Silinmiş ama'), 'java 222 silinmis.log');
  assert.equal(
    rapor('dusuk', 'Silinmiş ama'),
    'Silinmiş açık dosya görünmüyor NOT: yalnız ornek kullanıcısının prosesleri görülebildi'
  );
  assert.equal(rapor('yok', 'Silinmiş ama'), 'lsof bulunamadı, silinmiş açık dosyalara bakılamadı');
});

test('RAP4 uzun satirlar kirpilir, dolu sunucunun raporu AI sinirina sigar', ATLA, () => {
  assert.equal(mesaj(SONUC['jvm-tam'], 'Java prosesleri').length, 2 * 200 + 1);
  for (const [gorev, satir] of [
    ['En yoğun CPU', 11],
    ['En yoğun bellek', 11],
    ['Kernel hata/uyarı özeti', 10]
  ]) {
    assert.equal(mesaj(SONUC['saglik-tam'], gorev).length, satir * 121 - 1, gorev);
  }
  assert.ok(
    SONUC['saglik-tam'].cikti.length < 8000,
    `${SONUC['saglik-tam'].cikti.length} karakter`
  );
});

test('RAP5 web sunucusu: hatali yapilandirma "bulunamadi" sayilmaz', ATLA, () => {
  for (const [gorev, yok] of [
    ['Nginx config sonucu', 'nginx bulunamadı, atlandı'],
    ['httpd config sonucu', 'httpd/apachectl bulunamadı, atlandı']
  ]) {
    const rapor = (hal) => mesaj(SONUC[`web-${hal}`], gorev);
    assert.deepEqual(HALLER.map(rapor), ['syntax ok', 'syntax error', yok]);
  }
  assert.equal(mesaj(SONUC['web-httpd'], 'httpd config sonucu'), 'syntax error');
  const httpd = (hal) => argumanlar(SONUC[`web-${hal}`], 'httpd');
  assert.deepEqual(HALLER.map(httpd), [[], [], [['-t']]]);
});
