// server/ansible/__tests__/ear-envanter-tarayici.test.js — Server Hub > Uygulama Envanteri tarayicisi.
//
// files/ear_tara.py GERCEK python3 ile gecici agaclarda kosar (hedefteki gibi `python3 -B -`,
// betik STDIN'den). Olculenler:
//   ET1  pilot ornegi: Spring Boot / Framework surumu, JSP / TLD / JAR sayilari, bos tld dizini,
//        web.<ortam>.xml varyantlari; surum metni OZGUN harflerle (3.1.5.RELEASE)
//   ET2  acilmis EAR icindeki PAKETLI .war: merkez dizinden listelenir, WAR sayilir
//   ET3  .ear ARSIVI: OZET'te ic WAR acilmaz -> ARSIV_ACILMADI, host KISMI; TAM'da acilir -> TAM
//   ET4  giris siniri: uygulama + WAR KISMI_SINIR, host KISMI (kesik tarama ASLA TAM degil);
//        paketli WAR ve dis EAR merkez dizini sinirda kesilirse de KISMI_SINIR
//   ET5  kok yok -> KOK_YOK; tek kok yoksa ve gerisi temizse TAM
//   ET6  izin reddi -> uygulama + WAR KISMI_IZIN, host KISMI
//   ET7  kokteki bag tek adim izlenir (BAG); uygulama icindeki bag/dongu izlenmez; kokun kendisini
//        gosteren bag reddedilir
//   ET8  SALT OKUNUR: tarama oncesi/sonrasi mod, boyut, mtime, inode, ctime, icerik ayni; yeni dosya yok
//   ET9  kaynak: Python 3.6 sozdizimi, Jinja isareti / heredoc sonu / ters tirnak / $( yok,
//        yazan / silen cagri yok
//   ET10 TAM satirlari ve izler: satir sayisi = giris; log degisimi yapi izini bozmaz, sinif ekleme
//        bozar; jar surumu kutuphane izini degistirir
//   ET11 insan kipi Turkce dosya adini kirmadan basar
//   ET12 kaynak AST: modul nitelikleri IZIN listesinde (yasak listesi yeni cagriyi kacirir),
//        zipfile.ZipFile yalniz 'r' kipinde, os.open yalniz os.O_RDONLY, os.fdopen yalniz 'rb',
//        yazma yalniz stdout'a
//   ET13 JBoss XML eslemesi: diskteki EAR -> domain.xml deployment (yol / ad) -> server-group ->
//        host.xml JVM + auto-start; JBoss 7 ve 8, alternatif jboss/ yolu, namespace'ten bagimsiz;
//        ad eslesmesi nesil asmaz; TANIM_YOK / GRUPTA_YOK / SUNUCU_YOK ayrimi
//   ET14 XML guvenligi ve olculemedi: DOCTYPE / ENTITY reddi, 5 MB sinir, bozuk XML, FIFO, izin
//        reddi; okunamayan yapilandirma ASLA 'JVM yok' degil; parola / ozellik degeri pakete girmez
//   ET15 kokteki .ear disi girdiler: ad, tip, boyut, mtime, bag hedefi; .ear haric; 500 siniri
//        sayilir ve kesilme yazilir
//   ET16 FAZ A: profil mod_cluster (EAP 7.1+ proxy/proxies + outbound; EAP 6 mod-cluster-config proxy-list),
//        AJP / HTTP dinleyici soketleri, socket-binding-group portlari (${...:varsayilan}), server-group
//        profil / port grubu / ofset, server port-offset; deployment yolu VAR / YOK / relative-to -> null
//   ET17 FAZ A baglanti goruntusu: yapilandirilmis portlar (grup ofseti, sunucu ofseti onceligi), sahte
//        /proc/net/tcp'de LISTEN / ESTABLISHED, en cok eszamanli, uzak IP gozlemi; KAPALI varsayilan;
//        okunamazsa OLCULEMEDI; port yoksa PORT_YOK
//   ET18 FAZ A WebSphere serverindex.xml: sunucu, WC_ uc nokta portlari, kurulu uygulamalar; kok yok -> YOK;
//        DOCTYPE reddi; WC portlari baglanti goruntusune girer
//   ET20 kullanim kaniti (surum 4): JVM_YOK EAR'da gercek surec cwd / fd / cmdline eslesmesi, '/' onek siniri,
//        cmdline metni pakete girmez, son yazma (OZET gezisi / TAM satirlari), sinirlar KISMI, proc yok OLCULEMEDI
//   ET21 kullanim kaniti inceleme: gercek mmap (fd kapali) -> maps; sahte maps / maps siniri KISMI; okunamayan
//        surec yapisal sayilir (cekirdek is parcacigi sayilmaz); hidepid alani; EAR disina bagli logs/ izlenir
//   ET22 okunamayan surecin sahibi (2026-11-23, kullanici karari): /proc/<pid>/status etkin Uid'i UID_MIN'den kucukse
//        (root ve sistem hesaplari: dbus, polkitd, chronyd) ya da surec taramanin kendi oturum zincirindeyse (PPid;
//        Ansible'in sshd notty sureci) yalniz uyari; uygulama hesabi (uid >= UID_MIN, /etc/login.defs; yoksa 1000) ya
//        da status okunamiyor -> okunamayan_diger ve kullanim KISMI ("kullanilmiyor" denmez)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { adaylar } = require('./fixtures/python-bul.cjs');
const { rastgele } = require('../../__tests__/fixtures/sahte-sir.cjs');
// Sizinti nobetcisi degerler her kosuda uretilir (GIZLI_ oneki sizinti kontrolu icin; repoda sabit sir yok).
const gz = (etiket) => `GIZLI_${etiket}_${rastgele(8)}`;

const BETIK = path.join(
  __dirname,
  '..',
  'playbooks',
  'bmw_portal',
  'ear_envanter',
  'files',
  'ear_tara.py'
);
const KAYNAK = fs.readFileSync(BETIK, 'utf8');

function pythonuBul() {
  for (const [komut, on] of adaylar()) {
    if (spawnSync(komut, [...on, '-c', 'import zipfile, zlib'], { stdio: 'ignore' }).status === 0) {
      return { komut, on };
    }
  }
  return null;
}
const PY = pythonuBul();
const SKIP = PY ? false : 'python3 bulunamadi - EAR tarayici bekcileri KOSMADI';
// Gercek surec kaniti (cwd / fd / cmdline / maps) Linux /proc'unu okur. Linux disinda (macOS gelistirici
// makinesi) o bolum KOSMAZ ve bunu tanilama satiriyla soyler; sahte proc koku bolumleri her yerde kosar.
// Kosul platforma bakar, /proc varligina degil: Linux'ta (CI, RHEL) /proc okunamazsa test sessizce atlanmaz, duser.
const GERCEK_PROC_YOK =
  process.platform === 'linux'
    ? false
    : 'gercek /proc yok (Linux disi): gercek surec bolumu KOSMADI; CI ve uretim Linux';
const ROOT = typeof process.getuid === 'function' && process.getuid() === 0;

const T = new Date('2026-10-21T17:54:00Z');
function dosya(p, boyut = 64) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const fd = fs.openSync(p, 'w');
  fs.ftruncateSync(fd, boyut); // seyrek
  fs.closeSync(fd);
  fs.utimesSync(p, T, T);
}

/** Python zipfile ile zip yazar (Node'da zip yazici yok; yalniz test fiksturu). */
function zipYaz(hedef, girisler) {
  const kod =
    'import json, os, sys, zipfile\n' +
    'g = json.loads(sys.stdin.read())\n' +
    'with zipfile.ZipFile(g["hedef"], "w") as z:\n' +
    '    for ad, veri in g["girisler"]:\n' +
    '        # veri var olan bir dosya yoluysa icerigi (ic arsiv), degilse metnin kendisi\n' +
    '        z.writestr(ad, open(veri, "rb").read() if os.path.isfile(veri) else veri)\n';
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  const r = spawnSync(PY.komut, [...PY.on, '-c', kod], {
    input: JSON.stringify({ hedef, girisler })
  });
  assert.equal(r.status, 0, String(r.stderr));
}

const JARLAR = [
  ['spring-boot-4.0.8.jar', 1372569],
  ['spring-boot-starter-webmvc-4.0.8.jar', 4749],
  ['spring-core-7.0.9.jar', 2035755],
  ['spring-security-core-7.0.7.jar', 617920],
  ['thymeleaf-3.1.5.RELEASE.jar', 945388],
  ['jakarta.servlet-api-6.1.0.jar', 398424],
  ['logback-classic-1.5.18.jar', 306760],
  ['javassist-3.29.0-GA.jar', 794034]
];

function secpanel(kok, { springCore = 'spring-core-7.0.9.jar' } = {}) {
  const w = path.join(kok, 'ORNEKPANEL.ear', 'ORNEKPANEL.war');
  for (const [ad, b] of [
    ['web.xml', 1772],
    ['web.prd.xml', 1500],
    ['web.tst.xml', 1500],
    ['jboss-web.xml', 96],
    ['jboss-deployment-structure.xml', 780]
  ]) {
    dosya(path.join(w, 'WEB-INF', ad), b);
  }
  fs.mkdirSync(path.join(w, 'WEB-INF', 'tld'), { recursive: true }); // ornekteki gibi BOS
  dosya(path.join(w, 'WEB-INF', 'logs', 'uygulama.log'), 5000);
  for (const [ad, b] of JARLAR) {
    dosya(path.join(w, 'WEB-INF', 'lib', ad === 'spring-core-7.0.9.jar' ? springCore : ad), b);
  }
  for (const ad of ['toolsIndex.jsp', 'ng2index.jsp', 'error.jsp']) {
    dosya(path.join(w, 'WEB-INF', 'jsp', ad), 285);
  }
  dosya(path.join(w, 'WEB-INF', 'jsp', 'error', '404.jsp'), 300);
  dosya(path.join(w, 'WEB-INF', 'classes', 'com', 'ornek', 'AnaKontrol.class'), 4096);
  dosya(path.join(kok, 'ORNEKPANEL.ear', 'META-INF', 'application.xml'), 600);
  return w;
}

function geciciKok(ad) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ear-${ad}-`)));
}

function tara(kokler, ortam = {}) {
  const r = spawnSync(PY.komut, [...PY.on, '-B', '-'], {
    input: KAYNAK,
    env: {
      PATH: process.env.PATH,
      LC_ALL: 'C',
      PYTHONIOENCODING: 'utf-8:surrogateescape',
      EAR_KOKLER: kokler.join(':'),
      ...ortam
    },
    maxBuffer: 64 * 1024 * 1024,
    // Bekleyen okuma (FIFO / aygit) testi kilitlemesin: sure dolarsa status null -> KIRMIZI.
    timeout: 120000
  });
  assert.equal(r.status, 0, `tarayici kod ${r.status}: ${String(r.stderr).slice(0, 500)}`);
  const s = String(r.stdout);
  if (ortam.EAR_CIKTI === 'insan') {
    return s;
  }
  const a = s.indexOf('@@EAR_ENVANTER_BASLA@@');
  const b = s.indexOf('@@EAR_ENVANTER_BITTI@@');
  assert.ok(a >= 0, `paket isaretleri yok: ${s.slice(0, 200)}`);
  assert.ok(b > a, `paket isaretleri yok: ${s.slice(0, 200)}`);
  const kod = s.slice(a + '@@EAR_ENVANTER_BASLA@@'.length, b).replace(/\s+/g, '');
  return JSON.parse(zlib.inflateSync(Buffer.from(kod, 'base64')).toString('utf8'));
}

const uyg = (yuk, ad) => yuk.uygulamalar.find((u) => u.ad === ad);
const surumler = (w, ad) => [
  ...new Set(w.kutuphaneler.filter((k) => k[0] === ad).map((k) => k[1]))
];

function goruntu(kok) {
  const out = {};
  const gez = (d) => {
    let liste;
    try {
      liste = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of liste) {
      const p = path.join(d, e.name);
      const st = fs.lstatSync(p, { bigint: true });
      let ozet = '';
      if (e.isFile()) {
        ozet = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      }
      out[path.relative(kok, p)] = [st.mode, st.size, st.mtimeNs, st.ino, st.ctimeNs, ozet]
        .map(String)
        .join('|');
      if (e.isDirectory() && !e.isSymbolicLink()) {
        gez(p);
      }
    }
  };
  gez(kok);
  return out;
}

test(
  'ET1 pilot ornegi: teknoloji, surum (ozgun harf), sayilar, bos tld dizini, web varyantlari',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et1');
    secpanel(path.join(kok, 'vhosting8'));
    const yuk = tara([path.join(kok, 'vhosting'), path.join(kok, 'vhosting8')], {
      EAR_KIP: 'OZET'
    });
    assert.equal(yuk.durum, 'TAM');
    assert.deepEqual(
      yuk.kokler.map((k) => k.durum),
      ['YOK', 'VAR']
    );
    const u = uyg(yuk, 'ORNEKPANEL.ear');
    assert.equal(u.durum, 'TAM');
    assert.equal(u.bicim, 'ACIK');
    assert.equal(u.application_xml, true);
    assert.equal(u.warlar.length, 1);
    const w = u.warlar[0];
    assert.equal(w.ad, 'ORNEKPANEL.war');
    assert.deepEqual(surumler(w, 'spring-boot'), ['4.0.8']);
    assert.deepEqual(surumler(w, 'spring-core'), ['7.0.9']);
    assert.deepEqual(
      surumler(w, 'thymeleaf'),
      ['3.1.5.RELEASE'],
      'surum metni kucuk harfe cevrilmemeli'
    );
    assert.deepEqual(surumler(w, 'javassist'), ['3.29.0-GA']);
    assert.equal(w.jsp, 4);
    assert.equal(w.tld, 0);
    assert.equal(w.tld_dizini, true, 'bos tld dizini "var" sayilmali');
    assert.equal(w.jar, JARLAR.length);
    assert.equal(w.web_xml, true);
    assert.deepEqual([...w.web_varyantlari].sort(), ['prd', 'tst']);
    assert.equal(w.jboss_web_xml, true);
    assert.equal(w.jboss_deployment_structure, true);
    assert.equal(u.satirlar.length, 0, 'OZET kipte agac satiri olmaz');
    assert.ok(
      w.kutuphaneler.every((k) => typeof k[2] === 'number' && k[2] > 0),
      'kutuphane boyutu OZET kipte de okunur'
    );
  }
);

test(
  'ET2 acilmis EAR icindeki paketli .war merkez dizinden listelenir ve sayilir',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et2');
    zipYaz(path.join(kok, 'vhosting8', 'PAKETLI.ear', 'PAKETLI.war'), [
      ['WEB-INF/web.xml', '<web-app/>'],
      ['WEB-INF/lib/spring-core-5.3.39.jar', 'x'],
      ['WEB-INF/lib/log4j-1.2.17.jar', 'x'],
      ['index.jsp', '<html/>'],
      ['WEB-INF/a.tld', '<t/>']
    ]);
    const yuk = tara([path.join(kok, 'vhosting8')], { EAR_KIP: 'OZET' });
    const u = uyg(yuk, 'PAKETLI.ear');
    assert.equal(u.durum, 'TAM');
    assert.equal(u.warlar.length, 1, 'paketli WAR sayilmadi (eski paketin hatasi)');
    const w = u.warlar[0];
    assert.equal(w.bicim, 'ARSIV');
    assert.deepEqual(surumler(w, 'spring-core'), ['5.3.39']);
    assert.deepEqual(surumler(w, 'log4j'), ['1.2.17']);
    assert.equal(w.jsp, 1);
    assert.equal(w.tld, 1);
    assert.equal(w.web_xml, true);
  }
);

test('ET3 .ear arsivi: OZET ic WAR acmaz (KISMI), TAM acar (TAM)', { skip: SKIP }, () => {
  const kok = geciciKok('et3');
  const icWar = path.join(kok, 'ic.war');
  zipYaz(icWar, [
    ['WEB-INF/lib/spring-boot-3.3.4.jar', 'x'],
    ['WEB-INF/web.xml', '<w/>']
  ]);
  zipYaz(path.join(kok, 'vhosting', 'ARSIV.ear'), [
    ['META-INF/application.xml', '<a/>'],
    ['ARSIVWEB.war', icWar],
    ['lib/ortak-2.0.jar', 'x']
  ]);
  fs.rmSync(icWar);
  const ozet = tara([path.join(kok, 'vhosting')], { EAR_KIP: 'OZET' });
  const uo = uyg(ozet, 'ARSIV.ear');
  assert.equal(uo.bicim, 'ARSIV');
  assert.equal(uo.durum, 'ARSIV_ACILMADI');
  assert.equal(uo.warlar[0].durum, 'ARSIV_ACILMADI');
  assert.equal(ozet.durum, 'KISMI', 'acilmayan arsiv varken host TAM gorunmemeli');
  assert.deepEqual(
    uo.ear_kutuphaneleri.map((k) => k[0]),
    ['ortak']
  );
  const tam = tara([path.join(kok, 'vhosting')], { EAR_KIP: 'TAM' });
  const ut = uyg(tam, 'ARSIV.ear');
  assert.equal(ut.durum, 'TAM');
  assert.equal(ut.warlar[0].bicim, 'ARSIV_ICINDE');
  assert.deepEqual(surumler(ut.warlar[0], 'spring-boot'), ['3.3.4']);
  assert.equal(tam.durum, 'TAM');
});

test(
  'ET4 giris siniri: uygulama ve WAR KISMI_SINIR, host KISMI (kesik tarama TAM degil)',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et4');
    for (let i = 0; i < 300; i++) {
      dosya(
        path.join(
          kok,
          'vhosting',
          'BUYUK.ear',
          'BUYUK.war',
          'WEB-INF',
          'classes',
          `p${i % 10}`,
          `C${i}.class`
        ),
        10
      );
    }
    secpanel(path.join(kok, 'vhosting'));
    const yuk = tara([path.join(kok, 'vhosting')], { EAR_KIP: 'OZET', EAR_SINIR_UYGULAMA: '100' });
    const u = uyg(yuk, 'BUYUK.ear');
    assert.equal(u.durum, 'KISMI_SINIR');
    assert.equal(u.warlar[0].durum, 'KISMI_SINIR', 'sinira takilan WAR TAM gorunmemeli');
    assert.ok(u.giris <= 100);
    assert.equal(
      uyg(yuk, 'ORNEKPANEL.ear').durum,
      'TAM',
      'sinir uygulama basina; komsu uygulama etkilenmez'
    );
    assert.equal(yuk.durum, 'KISMI', 'eksik uygulama varken host TAM gorunmemeli');

    // Paketli WAR ayni kurala uyar: merkez dizin sinirda kesilirse WAR TAM kalmaz.
    zipYaz(
      path.join(kok, 'vhosting8', 'PAKETBUYUK.ear', 'PAKETBUYUK.war'),
      Array.from({ length: 150 }, (_, i) => [`WEB-INF/classes/C${i}.class`, 'x'])
    );
    const yuk8 = tara([path.join(kok, 'vhosting8')], {
      EAR_KIP: 'OZET',
      EAR_SINIR_UYGULAMA: '100'
    });
    const p = uyg(yuk8, 'PAKETBUYUK.ear');
    assert.equal(p.warlar[0].bicim, 'ARSIV');
    assert.equal(p.warlar[0].durum, 'KISMI_SINIR', 'kesik paketli WAR TAM gorunmemeli');
    assert.equal(p.durum, 'KISMI_SINIR');

    // Dis .ear merkez dizini de ayni uygulama sinirina uyar; onceki kod tum infolist'i gezip TAM diyordu.
    zipYaz(
      path.join(kok, 'arsiv', 'ARSIVBUYUK.ear'),
      Array.from({ length: 150 }, (_, i) => [`classes/C${i}.class`, 'x'])
    );
    const arsiv = tara([path.join(kok, 'arsiv')], {
      EAR_KIP: 'TAM',
      EAR_SINIR_UYGULAMA: '100'
    });
    const au = uyg(arsiv, 'ARSIVBUYUK.ear');
    assert.equal(au.durum, 'KISMI_SINIR');
    assert.equal(au.giris, 0, 'limit ustu merkez dizini ZipFile ile materialize edildi');
    assert.equal(au.satirlar.length, 0, 'limit ustu merkez dizini TAM cikti uretti');
    assert.equal(arsiv.durum, 'KISMI');

    // Host toplam siniri da dis arsiv dongusunde her giristen once uygulanir.
    zipYaz(
      path.join(kok, 'host', 'HOSTBUYUK.ear'),
      Array.from({ length: 1100 }, (_, i) => [`classes/H${i}.class`, 'x'])
    );
    const host = tara([path.join(kok, 'host')], {
      EAR_KIP: 'OZET',
      EAR_SINIR_UYGULAMA: '500000',
      EAR_SINIR_HOST: '1000'
    });
    const hu = uyg(host, 'HOSTBUYUK.ear');
    assert.equal(hu.durum, 'KISMI_SINIR');
    assert.equal(hu.giris, 0, 'host limitini asan merkez dizini on kapida durmadi');
    assert.equal(host.giris, 0);
    assert.equal(host.durum, 'KISMI');

    // Sure butcesini 10 saniye bekletmeden kaynak kapisini da koru: dis EAR dongusunun
    // icinde sure ve iki giris siniri birlikte bulunmali.
    const arsivFonksiyonu =
      /def arsiv_uygulama\(u, tam\):([\s\S]*?)\ndef bitir\(/.exec(KAYNAK)?.[1] || '';
    assert.match(
      arsivFonksiyonu,
      /for i in sorted\([\s\S]*?if sure_doldu\(\):[\s\S]*?u\['giris'\] >= SINIR_UYGULAMA or HOST\['giris'\] >= SINIR_HOST/
    );

    const sureProbe = (ear, kip) => {
      const kod = [
        'import importlib.util, json, sys',
        'g=json.loads(sys.stdin.read())',
        's=importlib.util.spec_from_file_location("ear_tara_probe", g["betik"])',
        'm=importlib.util.module_from_spec(s); s.loader.exec_module(m)',
        'm.KIP="TAM"; m.HOST={"giris":0,"zaman_doldu":False}',
        'n=[0]',
        'def doldu():',
        ' n[0]+=1',
        ' return True if g["kip"]=="kok" else n[0]>1',
        'm.sure_doldu=doldu',
        'def yasak(*a, **kw): raise AssertionError("sure dolduktan sonra ZipFile acildi")',
        'm.zipfile.ZipFile=yasak',
        'u=m.yeni_uygulama("/probe", "A.ear", "ARSIV")',
        'm.bitir(u, *m.arsiv_uygulama(u, g["ear"]))',
        'print(json.dumps({"durum":u["durum"],"giris":u["giris"],"uyarilar":u["uyarilar"],"war":u["warlar"][0]["durum"] if u["warlar"] else None,"cagri":n[0]}))'
      ].join('\n');
      // -B: betigi import eden sonda AWX'e aynen kopyalanan agaca __pycache__ birakmasin.
      const r = spawnSync(PY.komut, [...PY.on, '-B', '-c', kod], {
        input: JSON.stringify({ betik: BETIK, ear, kip })
      });
      assert.equal(r.status, 0, String(r.stderr));
      return JSON.parse(String(r.stdout));
    };
    const kokEar = path.join(kok, 'sure', 'KOK.ear');
    zipYaz(kokEar, [['/', 'x']]);
    assert.deepEqual(sureProbe(kokEar, 'kok'), {
      durum: 'KISMI_ZAMAN',
      giris: 0,
      uyarilar: ['sure butcesi doldu'],
      war: null,
      cagri: 1
    });
    const icWar = path.join(kok, 'sure', 'IC.war');
    zipYaz(icWar, [
      ['WEB-INF/a.class', 'x'],
      ['WEB-INF/b.class', 'x'],
      ['WEB-INF/c.class', 'x']
    ]);
    const icEar = path.join(kok, 'sure', 'IC.ear');
    zipYaz(icEar, [['IC.war', icWar]]);
    const ic = sureProbe(icEar, 'ic');
    assert.equal(ic.durum, 'KISMI_ZAMAN');
    assert.equal(ic.war, null);
    assert.equal(ic.giris, 0, 'preflight sonrasi dolan surede ZipFile acildi');
    assert.equal(ic.cagri, 2, 'preflight sonrasi sure yeniden olculmedi');

    // ZIP yorumu icindeki sahte bos EOCD son imza olarak gorunebilir. Merkez offset/boyut
    // gercek EOCD konumuyla uyusmuyorsa dolu arsiv bos/TAM sayilmaz.
    const sahte = path.join(kok, 'arsiv', 'SAHTE-EOCD.ear');
    zipYaz(
      sahte,
      Array.from({ length: 150 }, (_, i) => [`classes/S${i}.class`, 'x'])
    );
    const yorum = spawnSync(PY.komut, [
      ...PY.on,
      '-c',
      [
        'import sys, zipfile',
        'with zipfile.ZipFile(sys.argv[1], "a") as z:',
        ' z.comment = b"PK\\x05\\x06" + b"\\x00" * 18'
      ].join('\n'),
      sahte
    ]);
    assert.equal(yorum.status, 0, String(yorum.stderr));
    const sahteSonuc = tara([path.dirname(sahte)], { EAR_KIP: 'TAM', EAR_SINIR_UYGULAMA: '100' });
    const su = uyg(sahteSonuc, 'SAHTE-EOCD.ear');
    assert.equal(su.durum, 'ARSIV_ACILMADI');
    assert.equal(su.giris, 0);
    assert.equal(sahteSonuc.durum, 'KISMI');

    // EOCD'deki ilan edilen sayi dusurulurse de gercek merkez basliklari tavan+1'e
    // kadar sayilmali; aksi halde ZipFile 150 kaydi sinirdan once materialize eder.
    const sayacSahte = path.join(kok, 'arsiv', 'SAYAC-SAHTE.ear');
    zipYaz(
      sayacSahte,
      Array.from({ length: 150 }, (_, i) => [`classes/F${i}.class`, 'x'])
    );
    const sayacYama = spawnSync(PY.komut, [
      ...PY.on,
      '-c',
      [
        'import struct, sys',
        'p=sys.argv[1]',
        'with open(p, "r+b") as f:',
        ' data=f.read()',
        ' yer=data.rfind(b"PK\\x05\\x06")',
        ' assert yer >= 0',
        ' y=bytearray(data)',
        ' struct.pack_into("<HH", y, yer + 8, 1, 1)',
        ' f.seek(0); f.write(y); f.truncate()'
      ].join('\n'),
      sayacSahte
    ]);
    assert.equal(sayacYama.status, 0, String(sayacYama.stderr));
    const sayacSonuc = tara([path.dirname(sayacSahte)], {
      EAR_KIP: 'TAM',
      EAR_SINIR_UYGULAMA: '100'
    });
    const ssu = uyg(sayacSonuc, 'SAYAC-SAHTE.ear');
    assert.equal(ssu.durum, 'KISMI_SINIR');
    assert.equal(ssu.giris, 0, 'sahte EOCD sayaci ZipFile materializasyonunu atlatti');
    assert.equal(sayacSonuc.durum, 'KISMI');

    const probe = (kod, girdi) => {
      const r = spawnSync(PY.komut, [...PY.on, '-B', '-c', kod], { input: JSON.stringify(girdi) });
      assert.equal(r.status, 0, String(r.stderr));
      return JSON.parse(String(r.stdout));
    };

    // Preflight ve ZipFile ayni acik inode'u kullanmali. Preflight sonrasi path atomik
    // degisse bile yeni/sinirsiz arsiv materialize edilmemeli.
    const eski = path.join(kok, 'race', 'DEGISEN.ear');
    const yeni = path.join(kok, 'race', 'YENI.ear');
    zipYaz(eski, [['classes/Eski.class', 'x']]);
    zipYaz(
      yeni,
      Array.from({ length: 150 }, (_, i) => [`classes/Y${i}.class`, 'x'])
    );
    const race = probe(
      [
        'import importlib.util, json, os, sys',
        'g=json.loads(sys.stdin.read())',
        's=importlib.util.spec_from_file_location("ear_tara_probe", g["betik"])',
        'm=importlib.util.module_from_spec(s); s.loader.exec_module(m)',
        'm.KIP="TAM"; m.SINIR_UYGULAMA=100; m.HOST={"giris":0,"zaman_doldu":False}',
        'asil=m.zip_merkez_giris_sayisi',
        'def degistir(kaynak, tavan):',
        ' sonuc=asil(kaynak, tavan)',
        ' os.replace(g["yeni"], g["eski"])',
        ' return sonuc',
        'm.zip_merkez_giris_sayisi=degistir',
        'u=m.yeni_uygulama("/probe", "DEGISEN.ear", "ARSIV")',
        'm.bitir(u, *m.arsiv_uygulama(u, g["eski"]))',
        'print(json.dumps({"durum":u["durum"],"giris":u["giris"]}))'
      ].join('\n'),
      { betik: BETIK, eski, yeni }
    );
    assert.deepEqual(race, { durum: 'TAM', giris: 1 });

    // Direct ve nested WAR limit ustundeyse ZipFile ikinci kez acilmadan on kapida durur.
    const nestedWar = path.join(kok, 'sure', 'NESTED-BIG.war');
    zipYaz(
      nestedWar,
      Array.from({ length: 150 }, (_, i) => [`WEB-INF/classes/N${i}.class`, 'x'])
    );
    const nestedEar = path.join(kok, 'sure', 'NESTED-BIG.ear');
    zipYaz(nestedEar, [['NESTED-BIG.war', nestedWar]]);
    const warProbe = probe(
      [
        'import importlib.util, io, json, sys',
        'g=json.loads(sys.stdin.read())',
        's=importlib.util.spec_from_file_location("ear_tara_probe", g["betik"])',
        'm=importlib.util.module_from_spec(s); s.loader.exec_module(m)',
        'm.KIP="TAM"; m.SINIR_UYGULAMA=100; m.HOST={"giris":0,"zaman_doldu":False}',
        'asil=m.zipfile.ZipFile',
        'def bekci(kaynak, *a, **kw):',
        ' if isinstance(kaynak, io.BytesIO): raise AssertionError("nested WAR materialized")',
        ' return asil(kaynak, *a, **kw)',
        'm.zipfile.ZipFile=bekci',
        'u=m.yeni_uygulama("/probe", "IC.ear", "ARSIV")',
        'm.bitir(u, *m.arsiv_uygulama(u, g["ear"]))',
        'print(json.dumps({"durum":u["durum"],"giris":u["giris"],"war":u["warlar"][0]["durum"]}))'
      ].join('\n'),
      { betik: BETIK, ear: nestedEar }
    );
    assert.deepEqual(warProbe, { durum: 'KISMI_SINIR', giris: 1, war: 'KISMI_SINIR' });

    const directWar = path.join(kok, 'sure', 'DIRECT-BIG.war');
    zipYaz(
      directWar,
      Array.from({ length: 150 }, (_, i) => [`WEB-INF/classes/D${i}.class`, 'x'])
    );
    const directProbe = probe(
      [
        'import importlib.util, json, sys',
        'g=json.loads(sys.stdin.read())',
        's=importlib.util.spec_from_file_location("ear_tara_probe", g["betik"])',
        'm=importlib.util.module_from_spec(s); s.loader.exec_module(m)',
        'm.KIP="TAM"; m.SINIR_UYGULAMA=100; m.HOST={"giris":0,"zaman_doldu":False}',
        'def bekci(*a, **kw): raise AssertionError("direct WAR materialized")',
        'm.zipfile.ZipFile=bekci',
        'u=m.yeni_uygulama("/probe", "A.ear", "ACIK")',
        'm.paketli_war(u, g["war"], "DIRECT-BIG.war", m.Iz())',
        'print(json.dumps({"durum":u["durum"],"giris":u["giris"],"war":u["warlar"][0]["durum"]}))'
      ].join('\n'),
      { betik: BETIK, war: directWar }
    );
    assert.deepEqual(directProbe, { durum: 'KISMI_SINIR', giris: 0, war: 'KISMI_SINIR' });

    const timeWar = path.join(kok, 'sure', 'DIRECT-TIME.war');
    zipYaz(timeWar, [
      ['WEB-INF/a.class', 'x'],
      ['WEB-INF/b.class', 'x']
    ]);
    const timeProbe = probe(
      [
        'import importlib.util, json, sys',
        'g=json.loads(sys.stdin.read())',
        's=importlib.util.spec_from_file_location("ear_tara_probe", g["betik"])',
        'm=importlib.util.module_from_spec(s); s.loader.exec_module(m)',
        'm.KIP="TAM"; m.HOST={"giris":0,"zaman_doldu":False}',
        'm.sure_doldu=lambda: True',
        'def bekci(*a, **kw): raise AssertionError("time-expired WAR materialized")',
        'm.zipfile.ZipFile=bekci',
        'u=m.yeni_uygulama("/probe", "A.ear", "ACIK")',
        'm.paketli_war(u, g["war"], "DIRECT-TIME.war", m.Iz())',
        'print(json.dumps({"durum":u["durum"],"giris":u["giris"],"war":u["warlar"][0]["durum"]}))'
      ].join('\n'),
      { betik: BETIK, war: timeWar }
    );
    assert.deepEqual(timeProbe, { durum: 'KISMI_ZAMAN', giris: 0, war: 'KISMI_ZAMAN' });

    // Per-entry ZIP64 extra da klasik EOCD sayaclari normal gorunse bile reddedilir.
    const zip64 = path.join(kok, 'arsiv', 'ZIP64.ear');
    const zip64Yaz = spawnSync(PY.komut, [
      ...PY.on,
      '-c',
      [
        'import sys, zipfile',
        'with zipfile.ZipFile(sys.argv[1], "w") as z:',
        ' with z.open("classes/Z.class", "w", force_zip64=True) as f: f.write(b"x")'
      ].join('\n'),
      zip64
    ]);
    assert.equal(zip64Yaz.status, 0, String(zip64Yaz.stderr));
    const zip64Sonuc = tara([path.dirname(zip64)], { EAR_KIP: 'TAM', EAR_SINIR_UYGULAMA: '100' });
    const zu = uyg(zip64Sonuc, 'ZIP64.ear');
    assert.equal(zu.durum, 'ARSIV_ACILMADI');
    assert.equal(zu.giris, 0);

    // Bozuk outer/direct/nested arsiv, kaynak siniri gibi degil ARSIV_ACILMADI raporlanir.
    const bozukKok = path.join(kok, 'bozuk');
    fs.mkdirSync(path.join(bozukKok, 'DIRECT.ear'), { recursive: true });
    fs.writeFileSync(path.join(bozukKok, 'BAD.ear'), 'not-a-zip');
    fs.writeFileSync(path.join(bozukKok, 'DIRECT.ear', 'BAD.war'), 'not-a-zip');
    const nestedBad = path.join(kok, 'bozuk', 'NESTED.ear');
    zipYaz(nestedBad, [['BAD.war', 'not-a-zip']]);
    const bozuk = tara([bozukKok], { EAR_KIP: 'TAM' });
    assert.equal(uyg(bozuk, 'BAD.ear').durum, 'ARSIV_ACILMADI');
    const directBad = uyg(bozuk, 'DIRECT.ear');
    assert.equal(directBad.durum, 'ARSIV_ACILMADI');
    assert.equal(directBad.warlar[0].durum, 'ARSIV_ACILMADI');
    const nestedBadU = uyg(bozuk, 'NESTED.ear');
    assert.equal(nestedBadU.durum, 'ARSIV_ACILMADI');
    assert.equal(nestedBadU.warlar[0].durum, 'ARSIV_ACILMADI');
  }
);

test('ET5 kok yok -> KOK_YOK; tek kok yoksa ve gerisi temizse TAM', { skip: SKIP }, () => {
  const kok = geciciKok('et5');
  const yok = tara([path.join(kok, 'vhosting'), path.join(kok, 'vhosting8')]);
  assert.equal(yok.durum, 'KOK_YOK');
  assert.equal(yok.uygulamalar.length, 0);
  fs.mkdirSync(path.join(kok, 'vhosting8'));
  const bos = tara([path.join(kok, 'vhosting'), path.join(kok, 'vhosting8')]);
  assert.equal(bos.durum, 'TAM', 'var olan ama EAR icermeyen kok gecerli bir sonuctur');
});

test(
  'ET6 izin reddi: uygulama ve WAR KISMI_IZIN, host KISMI',
  { skip: SKIP || (ROOT && 'root izin reddini gormez') },
  () => {
    const kok = geciciKok('et6');
    const gizli = path.join(kok, 'vhosting', 'IZINSIZ.ear', 'IZINSIZ.war', 'WEB-INF', 'gizli');
    fs.mkdirSync(gizli, { recursive: true });
    dosya(path.join(kok, 'vhosting', 'IZINSIZ.ear', 'IZINSIZ.war', 'WEB-INF', 'web.xml'), 100);
    fs.chmodSync(gizli, 0);
    try {
      const yuk = tara([path.join(kok, 'vhosting')]);
      const u = uyg(yuk, 'IZINSIZ.ear');
      assert.equal(u.durum, 'KISMI_IZIN');
      assert.equal(u.warlar[0].durum, 'KISMI_IZIN');
      assert.match(u.uyarilar.join('\n'), /listelenemedi .*gizli/);
      assert.equal(yuk.durum, 'KISMI');
    } finally {
      fs.chmodSync(gizli, 0o700);
    }
  }
);

test(
  'ET7 kokteki bag tek adim izlenir; ic bag / dongu izlenmez; koku gosteren bag reddedilir',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et7');
    const surum = path.join(kok, 'releases', 'BAGLI-1.0.ear');
    dosya(path.join(surum, 'BAGLI.war', 'WEB-INF', 'lib', 'spring-boot-3.3.4.jar'), 1000);
    fs.symlinkSync('..', path.join(surum, 'BAGLI.war', 'dongu'));
    fs.mkdirSync(path.join(kok, 'vhosting'));
    fs.symlinkSync(surum, path.join(kok, 'vhosting', 'BAGLI.ear'));
    fs.symlinkSync(path.join(kok, 'vhosting'), path.join(kok, 'vhosting', 'KENDI.ear'));
    const yuk = tara([path.join(kok, 'vhosting')], { EAR_KIP: 'TAM' });
    const u = uyg(yuk, 'BAGLI.ear');
    assert.equal(u.bicim, 'BAG');
    assert.equal(u.bag_hedefi, surum);
    assert.equal(u.durum, 'TAM');
    assert.deepEqual(surumler(u.warlar[0], 'spring-boot'), ['3.3.4']);
    const dongu = u.satirlar.find((s) => s[0] === 'BAGLI.war/dongu');
    assert.ok(
      dongu && dongu[1] === 'L' && dongu[8] === '..',
      'ic bag L olarak kaydedilmeli, izlenmemeli'
    );
    assert.ok(!u.satirlar.some((s) => s[0].startsWith('BAGLI.war/dongu/')), 'ic bag izlendi');
    const k = uyg(yuk, 'KENDI.ear');
    assert.equal(k.durum, 'HATA');
    assert.match(k.uyarilar.join(' '), /kokun kendisini/);
  }
);

// --- JBoss yapilandirma fiksturleri (ET8, ET13-ET15) ---
const NS = 'urn:jboss:domain:1.7';
const xmlKac = (v) =>
  String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** [{ ad, calisma, yol, goreli, grup | gruplar, acik }] -> domain.xml (yol yoksa yonetilen icerik). */
function domainXml(deploymentlar, { ekGruplar = [], ek = '' } = {}) {
  const d = deploymentlar
    .map(
      (x) =>
        `  <deployment name="${xmlKac(x.ad)}" runtime-name="${xmlKac(x.calisma || x.ad)}">` +
        (() => {
          if (x.yol) {
            return `<fs-${x.arsiv ? 'archive' : 'exploded'} path="${xmlKac(x.yol)}"${x.goreli ? ' relative-to="' + x.goreli + '"' : ''}/>`;
          }
          return '<content sha1="0123456789abcdef"/>';
        })() +
        '</deployment>'
    )
    .join('\n');
  const gruplar = new Map(ekGruplar.map((g) => [g, []]));
  for (const x of deploymentlar) {
    for (const g of x.gruplar || (x.grup ? [x.grup] : [])) {
      if (!gruplar.has(g)) {
        gruplar.set(g, []);
      }
      gruplar.get(g).push(x);
    }
  }
  const sg = [...gruplar]
    .map(
      ([g, xs]) =>
        `  <server-group name="${g}" profile="full"><jvm name="default"/><deployments>` +
        xs
          .map(
            (x) =>
              `<deployment name="${xmlKac(x.ad)}" runtime-name="${xmlKac(x.ad)}"${x.acik === false ? ' enabled="false"' : ''}/>`
          )
          .join('') +
        '</deployments></server-group>'
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<domain xmlns="${NS}">\n${ek}<deployments>\n${d}\n</deployments>\n<server-groups>\n${sg}\n</server-groups>\n</domain>\n`;
}
/** [{ ad, grup, auto }] -> host.xml; auto undefined -> nitelik YOK (JBoss varsayilani true). */
function hostXml(sunucular, hostAdi = 'master') {
  const s = sunucular
    .map(
      (x) =>
        `  <server name="${x.ad}" group="${x.grup}"${x.auto === undefined ? '' : ' auto-start="' + x.auto + '"'}><jvm name="default"/></server>`
    )
    .join('\n');
  return `<?xml version="1.0"?>\n<host name="${hostAdi}" xmlns="${NS}">\n<servers>\n${s}\n</servers>\n</host>\n`;
}
/** <kok>/usr/<jboss|jboss8>/AppServer[/jboss]/domain/configuration altina yazar. */
function jbossYaz(kok, nesil, { domain, host, alt = 'domain/configuration' }) {
  const dizin = path.join(kok, 'usr', nesil, 'AppServer', ...alt.split('/'));
  fs.mkdirSync(dizin, { recursive: true });
  if (domain != null) {
    fs.writeFileSync(path.join(dizin, 'domain.xml'), domain);
  }
  if (host != null) {
    fs.writeFileSync(path.join(dizin, 'host.xml'), host);
  }
  return dizin;
}
const jbossKokleri = (kok) =>
  [path.join(kok, 'usr', 'jboss', 'AppServer'), path.join(kok, 'usr', 'jboss8', 'AppServer')].join(
    ':'
  );
const kokler2 = (kok) => [path.join(kok, 'vhosting'), path.join(kok, 'vhosting8')];

test(
  'ET8 SALT OKUNUR: tarama agacta hicbir sey degistirmez, dosya birakmaz',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et8');
    secpanel(path.join(kok, 'vhosting8'));
    zipYaz(path.join(kok, 'vhosting8', 'PAKETLI.ear', 'PAKETLI.war'), [
      ['WEB-INF/web.xml', '<w/>']
    ]);
    dosya(path.join(kok, 'vhosting8', 'ESKI.ear.bak'), 10);
    jbossYaz(kok, 'jboss8', {
      domain: domainXml([
        { ad: 'ORNEKPANEL.ear', yol: path.join(kok, 'vhosting8', 'ORNEKPANEL.ear'), grup: 'g1' }
      ]),
      host: hostXml([{ ad: 'JVM1', grup: 'g1' }])
    });
    const jb = { EAR_JBOSS: jbossKokleri(kok) };
    const once = goruntu(kok);
    const y = tara([path.join(kok, 'vhosting'), path.join(kok, 'vhosting8')], {
      EAR_KIP: 'TAM',
      ...jb
    });
    tara([path.join(kok, 'vhosting'), path.join(kok, 'vhosting8')], { EAR_KIP: 'OZET', ...jb });
    // Korluk: XML gercekten okunmadiysa salt okunur kaniti XML'i kapsamaz.
    assert.equal(uyg(y, 'ORNEKPANEL.ear').xml_eslesme.durum, 'VAR');
    assert.equal(y.kok_girdileri.length, 1);
    const sonra = goruntu(kok);
    assert.deepEqual(
      Object.keys(sonra).sort(),
      Object.keys(once).sort(),
      'giris eklendi ya da silindi'
    );
    for (const [k, v] of Object.entries(once)) {
      assert.equal(sonra[k], v, `degisti: ${k}`);
    }
  }
);

test(
  'ET9 kaynak: Python 3.6 sozdizimi; Jinja isareti / heredoc sonu yok; yazan, silen, calistiran cagri yok',
  { skip: SKIP },
  () => {
    const r = spawnSync(
      PY.komut,
      [...PY.on, '-c', 'import ast, sys; ast.parse(sys.stdin.read(), feature_version=(3, 6))'],
      { input: KAYNAK }
    );
    assert.equal(r.status, 0, `Python 3.6 sozdizimi disi: ${String(r.stderr).slice(-300)}`);
    for (const kotu of ['{{', '{%', '{#', 'EAR_TARA_SON']) {
      assert.ok(!KAYNAK.includes(kotu), `betikte '${kotu}' var (playbook heredoc / Jinja bozulur)`);
    }
    const kod = KAYNAK.split('\n')
      .filter((s) => !/^\s*#/.test(s))
      .join('\n');
    for (const kotu of [
      'os.remove',
      'os.unlink',
      'os.rename',
      'os.replace',
      'os.chmod',
      'os.chown',
      'os.mkdir',
      'os.makedirs',
      'os.utime',
      'os.system',
      'shutil',
      'subprocess',
      'tempfile',
      'os.popen'
    ]) {
      assert.ok(!kod.includes(kotu), `salt okunur betikte yasak cagri: ${kotu}`);
    }
    assert.ok(!/(^|[^\w.])open\(/m.test(kod), 'salt okunur betikte builtin open var');
    const yazanlar = kod.split('\n').filter((s) => s.includes('.write('));
    assert.ok(yazanlar.length > 0, `stdout disinda yazma: ${yazanlar.join(' | ')}`);
    assert.ok(
      yazanlar.every((s) => /sys\.stdout\.(buffer\.)?write\(/.test(s)),
      `stdout disinda yazma: ${yazanlar.join(' | ')}`
    );
    // Tirnaksiz heredoc'a donulse bile hedef kabukta komut calismasin (mutasyonda ters tirnakli
    // yorum gercekten bir dosya yaratti).
    for (const kotu of ['`', '$(']) {
      assert.ok(!KAYNAK.includes(kotu), `betikte '${kotu}' var (kabuk yerine koyma)`);
    }
  }
);

// ET9'un metin listesi bir YASAK listesi: listede olmayan her yazan cagri (pathlib, os.symlink,
// ZipFile(..., 'a') ...) gecerdi. Bu yuzden AST ile IZIN listesi: modul nitelikleri yalniz
// asagidakiler. Yeni bir nitelik gerekiyorsa once salt okunur oldugunu dogrula, sonra ekle.
const AST_DENETIM = `
import ast, json, sys
IZIN = {
    'os': {'O_RDONLY', 'SEEK_END', 'SEEK_SET', 'environ', 'fdopen', 'getuid', 'lstat', 'open', 'path', 'readlink', 'scandir'},
    'os.path': {'isdir', 'isfile', 'join', 'normpath', 'realpath'},
    'sys': {'stdout', 'version'},
    # Faz A (2026-11-07): /proc/net/tcp hex adresini metne cevirmek icin (ag baglantisi ACMAZ).
    'socket': {'gethostname', 'inet_ntop', 'AF_INET', 'AF_INET6'},
    'zipfile': {'ZipFile', 'BadZipFile'},
    'io': {'BytesIO'},
    # sleep: baglanti goruntusunun ornekleri arasi bekleme (yalniz EAR_BAGLANTI=1).
    'time': {'gmtime', 'mktime', 'monotonic', 'strftime', 'sleep'},
    'hashlib': {'sha256'},
    'base64': {'b64encode'},
    'zlib': {'compress'},
    'json': {'dumps'},
    're': {'I', 'compile'},
    'stat': {'filemode', 'S_ISDIR', 'S_ISLNK', 'S_ISREG'},
    'struct': {'unpack_from'},
    # Yalniz ayristirma: ElementTree.parse / iterparse dosya acar (yol izin denetimini atlar).
    'ElementTree': {'fromstring', 'ParseError'},
}
IZINLI_FROM = {'collections': {'deque'}, 'xml.etree': {'ElementTree'}}
YASAK_AD = {'open', '__import__', 'eval', 'exec', 'compile', 'getattr', 'setattr', 'globals', 'vars'}
YASAK_NITELIK = {'write_text', 'write_bytes', 'touch', 'mkdir', 'makedirs', 'unlink', 'rmdir',
                 'symlink_to', 'chmod', 'chown', 'extract', 'extractall', 'writestr', 'truncate'}

def nokta(n):
    if isinstance(n, ast.Name):
        return n.id
    if isinstance(n, ast.Attribute):
        on = nokta(n.value)
        return on + '.' + n.attr if on else None
    return None

def sabit(n):
    return getattr(n, 'value', getattr(n, 's', None))

agac = ast.parse(sys.stdin.read())
ihlal, zip_sayisi, nitelik_sayisi, ac_sayisi = [], 0, 0, 0
# os.open bayragi serbest kalirsa (O_TRUNC = 512, yazma+olustur+kesme = 577) izin listesi
# bunu gormez; os.open / os.fdopen yalniz dogrudan cagri olarak ve sabit okuma kipiyle gecer.
cagrilar = set(id(c.func) for c in ast.walk(agac) if isinstance(c, ast.Call))
for n in ast.walk(agac):
    if isinstance(n, ast.Import):
        ihlal += ['import ' + a.name for a in n.names if a.name not in IZIN]
    elif isinstance(n, ast.ImportFrom):
        ihlal += ['from %s import %s' % (n.module, a.name) for a in n.names
                  if a.name not in IZINLI_FROM.get(n.module, set())]
    elif isinstance(n, ast.Attribute):
        on = nokta(n.value)
        if on in IZIN:
            nitelik_sayisi += 1
            if n.attr not in IZIN[on]:
                ihlal.append(on + '.' + n.attr)
        if n.attr in YASAK_NITELIK:
            ihlal.append('.' + n.attr)
        if nokta(n) in ('os.open', 'os.fdopen') and id(n) not in cagrilar:
            ihlal.append(nokta(n) + ' cagri disinda')
        if n.attr == 'write' and nokta(n.value) not in ('sys.stdout', 'sys.stdout.buffer'):
            ihlal.append(str(nokta(n.value)) + '.write')
    elif isinstance(n, ast.Call):
        if isinstance(n.func, ast.Name) and n.func.id in YASAK_AD:
            ihlal.append(n.func.id + '()')
        if nokta(n.func) == 'zipfile.ZipFile':
            zip_sayisi += 1
            kip = [sabit(n.args[1])] if len(n.args) > 1 else []
            kip += [sabit(k.value) for k in n.keywords if k.arg == 'mode']
            if kip != ['r']:
                ihlal.append('zipfile.ZipFile kip=%r' % (kip,))
        if nokta(n.func) == 'os.open':
            ac_sayisi += 1
            if len(n.args) != 2 or n.keywords or nokta(n.args[1]) != 'os.O_RDONLY':
                ihlal.append('os.open yalniz (yol, os.O_RDONLY)')
        if nokta(n.func) == 'os.fdopen':
            if len(n.args) != 2 or n.keywords or sabit(n.args[1]) != 'rb':
                ihlal.append("os.fdopen yalniz (fd, 'rb')")
print(json.dumps({'ihlal': ihlal, 'zip': zip_sayisi, 'nitelik': nitelik_sayisi, 'ac': ac_sayisi}))
`;

test(
  'ET12 kaynak AST: modul nitelikleri izin listesinde; arsivler yalniz r kipinde',
  { skip: SKIP },
  () => {
    const r = spawnSync(PY.komut, [...PY.on, '-c', AST_DENETIM], { input: KAYNAK });
    assert.equal(r.status, 0, String(r.stderr).slice(-400));
    const s = JSON.parse(String(r.stdout));
    // Korluk: denetci hicbir sey gormezse (ornegin ayristirma degisirse) yesil kalmasin.
    assert.ok(s.zip >= 2, `ZipFile cagrisi bulunamadi (${s.zip}); denetim kor`);
    assert.ok(s.nitelik >= 20, `modul niteligi bulunamadi (${s.nitelik}); denetim kor`);
    assert.ok(s.ac >= 2, `os.open cagrisi bulunamadi (${s.ac}); bayrak denetimi kor`);
    assert.deepEqual(s.ihlal, [], `salt okunur betikte izin disi kullanim: ${s.ihlal.join(', ')}`);
  }
);

test(
  'ET10 TAM satirlari = giris; log degisimi yapi izini bozmaz, sinif ekleme bozar; jar surumu kutuphane izini degistirir',
  { skip: SKIP },
  () => {
    const kokA = geciciKok('et10a');
    const kokB = geciciKok('et10b');
    const wA = secpanel(path.join(kokA, 'vhosting8'));
    secpanel(path.join(kokB, 'vhosting8'));
    const a1 = uyg(tara([path.join(kokA, 'vhosting8')], { EAR_KIP: 'TAM' }), 'ORNEKPANEL.ear');
    const b1 = uyg(tara([path.join(kokB, 'vhosting8')], { EAR_KIP: 'TAM' }), 'ORNEKPANEL.ear');
    assert.equal(a1.satirlar.length, a1.giris);
    assert.equal(a1.yapi_izi, b1.yapi_izi, 'ayni agac iki yerde ayni izi vermeli');
    assert.equal(a1.kutuphane_izi, b1.kutuphane_izi);
    const s = a1.satirlar.find((x) => x[0].endsWith('WEB-INF/web.xml'));
    assert.equal(s[1], 'F');
    assert.match(s[2], /^-[rwx-]{9}$/);
    assert.equal(s[5], 1772);
    assert.ok(Number.isInteger(s[7]), 'inode sayisal');
    assert.ok(s[7] > 0, 'inode sayisal');
    dosya(path.join(wA, 'WEB-INF', 'logs', 'yeni.log'), 10);
    const a2 = uyg(tara([path.join(kokA, 'vhosting8')], { EAR_KIP: 'OZET' }), 'ORNEKPANEL.ear');
    assert.equal(a2.yapi_izi, a1.yapi_izi, 'WEB-INF/logs altindaki degisim yapi izini bozmamali');
    dosya(path.join(wA, 'WEB-INF', 'classes', 'com', 'ornek', 'Yeni.class'), 10);
    const a3 = uyg(tara([path.join(kokA, 'vhosting8')], { EAR_KIP: 'OZET' }), 'ORNEKPANEL.ear');
    assert.notEqual(a3.yapi_izi, a1.yapi_izi, 'yeni sinif dosyasi yapi izini degistirmeli');
    const kokC = geciciKok('et10c');
    secpanel(path.join(kokC, 'vhosting8'), { springCore: 'spring-core-7.0.8.jar' });
    const c1 = uyg(tara([path.join(kokC, 'vhosting8')], { EAR_KIP: 'OZET' }), 'ORNEKPANEL.ear');
    assert.notEqual(
      c1.kutuphane_izi,
      a1.kutuphane_izi,
      'jar surumu farki kutuphane izine yansimali'
    );
  }
);

test('ET11 insan kipi Turkce dosya adini kirmadan basar', { skip: SKIP }, () => {
  const kok = geciciKok('et11');
  dosya(path.join(kok, 'vhosting', 'ÖDEME.ear', 'ÖDEME.war', 'WEB-INF', 'web.xml'), 10);
  const metin = tara([path.join(kok, 'vhosting')], { EAR_CIKTI: 'insan' });
  assert.match(metin, /durum=TAM/);
  assert.ok(metin.includes('ÖDEME.ear'), metin.slice(0, 300));
});

test(
  'ET13 JBoss XML eslemesi: EAR -> deployment -> server-group -> JVM; nesil, yol ve ad ayrimi',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et13');
    const v7 = path.join(kok, 'vhosting');
    const v8 = path.join(kok, 'vhosting8');
    for (const ad of [
      'YOLLU.ear',
      'ADLI.ear',
      'TANIMSIZ.ear',
      'GRUPSUZ.ear',
      'SUNUCUSUZ.ear',
      'IKI.ear'
    ]) {
      dosya(path.join(v7, ad, 'META-INF', 'application.xml'), 10);
    }
    dosya(path.join(v8, 'IKI.ear', 'META-INF', 'application.xml'), 10);
    dosya(path.join(v8, 'SEKIZ.ear', 'META-INF', 'application.xml'), 10);
    // EAR icindeki modul ayri deployment (ODCRAAP11 2026-11-16) ve onek tuzagi (TUZ.ear1 TUZ.ear degil)
    dosya(path.join(v8, 'ALTLI.ear', 'ALTLI.war', 'WEB-INF', 'web.xml'), 10);
    dosya(path.join(v8, 'TUZ.ear', 'META-INF', 'application.xml'), 10);
    const surum = path.join(kok, 'releases', 'BAGLI-2.0.ear');
    dosya(path.join(surum, 'META-INF', 'application.xml'), 10);
    fs.symlinkSync(surum, path.join(v7, 'BAGLI.ear'));
    jbossYaz(kok, 'jboss', {
      domain: domainXml([
        // fs-exploded yolu ile, adi FARKLI (deployment adi diskteki adla ayni olmak zorunda degil)
        { ad: 'yollu-uygulama', yol: path.join(v7, 'YOLLU.ear'), gruplar: ['g-yollu'] },
        // yonetilen icerik: yalniz ad eslesmesi (calisma adi)
        { ad: 'adli-v3', calisma: 'ADLI.ear', gruplar: ['g-adli', 'g-adli-2'] },
        { ad: 'GRUPSUZ.ear' },
        { ad: 'SUNUCUSUZ.ear', grup: 'g-bos' },
        { ad: 'IKI.ear', grup: 'g-iki' },
        // bag hedefinin yolu ile
        { ad: 'bagli', yol: surum, grup: 'g-bagli', acik: false },
        // goreli yol yol eslesmesine girmez
        { ad: 'goreli', yol: path.join(v7, 'TANIMSIZ.ear'), goreli: 'jboss.home.dir' }
      ]),
      host: hostXml([
        { ad: 'YOLLU_JVM', grup: 'g-yollu', auto: 'false' },
        { ad: 'ADLI_JVM1', grup: 'g-adli' },
        { ad: 'ADLI_JVM2', grup: 'g-adli-2', auto: 'TRUE' },
        { ad: 'IKI_JVM7', grup: 'g-iki' },
        { ad: 'BAGLI_JVM', grup: 'g-bagli' }
      ])
    });
    jbossYaz(kok, 'jboss8', {
      alt: 'jboss/domain/configuration',
      domain: domainXml([
        { ad: 'IKI.ear', grup: 'g8' },
        { ad: 'SEKIZ.ear', grup: 'g8' },
        { ad: 'DA-ALTLI-prd.war', yol: path.join(v8, 'ALTLI.ear', 'ALTLI.war'), grup: 'g8' },
        { ad: 'DA-TUZ-prd.war', yol: path.join(v8, 'TUZ.ear1', 'TUZ.war'), grup: 'g8' }
      ]),
      host: hostXml([{ ad: 'IKI_JVM8', grup: 'g8' }], 'primary')
    });
    const yuk = tara(kokler2(kok), { EAR_JBOSS: jbossKokleri(kok) });
    const x = (ad, k = v7) => yuk.uygulamalar.find((u) => u.ad === ad && u.kok === k).xml_eslesme;
    const jv = (e) => e.jvmler.map((j) => [j.ad, j.auto_start]);

    assert.equal(x('YOLLU.ear').durum, 'VAR');
    assert.equal(x('YOLLU.ear').deploymentlar[0].yontem, 'YOL');
    assert.equal(x('YOLLU.ear').deploymentlar[0].tur, 'ACIK');
    assert.deepEqual(jv(x('YOLLU.ear')), [['YOLLU_JVM', false]], 'auto-start="false" okunmali');

    assert.equal(x('ADLI.ear').deploymentlar[0].yontem, 'AD');
    assert.equal(x('ADLI.ear').deploymentlar[0].tur, 'YONETILEN');
    assert.deepEqual(
      jv(x('ADLI.ear')),
      [
        ['ADLI_JVM1', true],
        ['ADLI_JVM2', true]
      ],
      'nitelik yok -> true; TRUE -> true'
    );

    assert.deepEqual(
      { d: x('TANIMSIZ.ear').durum, n: x('TANIMSIZ.ear').neden },
      { d: 'JVM_YOK', n: 'TANIM_YOK' },
      'goreli (relative-to) yol mutlak yol gibi eslesmemeli'
    );
    assert.equal(x('GRUPSUZ.ear').neden, 'GRUPTA_YOK');
    assert.equal(x('SUNUCUSUZ.ear').neden, 'SUNUCU_YOK');

    // Ayni ad iki kokte: ad eslesmesi nesil ASMAZ.
    assert.deepEqual(jv(x('IKI.ear')), [['IKI_JVM7', true]]);
    assert.deepEqual(jv(x('IKI.ear', v8)), [['IKI_JVM8', true]]);
    assert.equal(
      x('SEKIZ.ear', v8).durum,
      'VAR',
      'alternatif jboss/domain/configuration yolu okunmali'
    );
    const alt = x('ALTLI.ear', v8);
    assert.equal(
      alt.durum,
      'VAR',
      'EAR icindeki modulun deployment yolu EAR ile eslesmeli (TANIM_YOK degil)'
    );
    assert.equal(alt.deploymentlar[0].yontem, 'ALT_YOL');
    assert.deepEqual(jv(alt), [['IKI_JVM8', true]]);
    assert.deepEqual(
      { d: x('TUZ.ear', v8).durum, n: x('TUZ.ear', v8).neden },
      { d: 'JVM_YOK', n: 'TANIM_YOK' },
      'TUZ.ear1 altindaki yol TUZ.ear ile eslesmemeli (onek siniri /)'
    );

    const b = x('BAGLI.ear');
    assert.equal(b.deploymentlar[0].yontem, 'YOL', 'bag hedefinin yolu eslesmeli');
    assert.equal(b.jvmler[0].deployment_acik, false, 'enabled="false" tasinmali');

    const k7 = yuk.yapilandirma.find((k) => k.nesil === '7');
    const k8 = yuk.yapilandirma.find((k) => k.nesil === '8');
    assert.deepEqual([k7.domain, k7.host, k7.host_adi], ['OKUNDU', 'OKUNDU', 'master']);
    assert.deepEqual([k8.domain, k8.host, k8.host_adi], ['OKUNDU', 'OKUNDU', 'primary']);
    assert.ok(k8.dizin.endsWith('/jboss/domain/configuration'));
    assert.equal(k7.sunucular.length, 5);
    assert.equal(yuk.durum, 'TAM', 'XML eslemesi host tarama durumunu degistirmez');
  }
);

test(
  'ET14 XML guvenligi: DOCTYPE/ENTITY, 5 MB, bozuk, FIFO, izin; okunamayan yapilandirma JVM_YOK sayilmaz; sir sizmaz',
  { skip: SKIP },
  () => {
    const durumu = (domain, host = hostXml([{ ad: 'J', grup: 'g' }]), hazirla) => {
      const kok = geciciKok('et14');
      dosya(path.join(kok, 'vhosting', 'A.ear', 'META-INF', 'application.xml'), 10);
      const dizin = jbossYaz(kok, 'jboss', { domain, host });
      if (hazirla) {
        hazirla(dizin);
      }
      const yuk = tara([path.join(kok, 'vhosting')], {
        EAR_JBOSS: path.join(kok, 'usr', 'jboss', 'AppServer')
      });
      return { k: yuk.yapilandirma[0], x: yuk.uygulamalar[0].xml_eslesme, yuk };
    };
    const iyi = domainXml([{ ad: 'A.ear', grup: 'g' }]);
    assert.equal(durumu(iyi).x.durum, 'VAR', 'kontrol: temiz yapilandirma eslesir');

    for (const [ad, metin] of [
      [
        'DOCTYPE',
        '<?xml version="1.0"?><!DOCTYPE domain [<!ENTITY a "aaaa">]>' +
          iyi.replace(/^<\?xml[^>]*>/, '')
      ],
      ['kucuk harf doctype', '<!doctype domain>' + iyi.replace(/^<\?xml[^>]*>/, '')],
      ['yalniz ENTITY', iyi.replace('<deployments>', '<!ENTITY x "y"><deployments>')]
    ]) {
      const r = durumu(metin);
      assert.equal(r.k.domain, 'REDDEDILDI', ad);
      assert.equal(r.x.durum, 'OLCULEMEDI', `${ad}: reddedilen domain.xml JVM_YOK sayilmamali`);
      assert.match(r.x.neden, /domain\.xml REDDEDILDI/);
    }
    const buyuk = durumu(
      iyi.replace('</domain>', '<!--' + 'x'.repeat(5 * 1024 * 1024) + '--></domain>')
    );
    assert.equal(buyuk.k.domain, 'BUYUK');
    assert.equal(buyuk.x.durum, 'OLCULEMEDI');
    assert.equal(durumu('<domain><deployments>').k.domain, 'BOZUK');
    // domain.xml YOK + host.xml VAR: dizin secilir ama tanim okunamaz -> olculemedi.
    const domainsiz = durumu(null);
    assert.deepEqual([domainsiz.k.domain, domainsiz.k.host], ['YOK', 'OKUNDU']);
    assert.equal(domainsiz.x.durum, 'OLCULEMEDI');

    const fifo = durumu(null, undefined, (dizin) => {
      const r = spawnSync('mkfifo', [path.join(dizin, 'domain.xml')]);
      assert.equal(r.status, 0, 'mkfifo');
    });
    assert.equal(fifo.k.domain, 'DOSYA_DEGIL', 'FIFO acilmamali (okuma bekler)');
    assert.equal(fifo.x.durum, 'OLCULEMEDI');

    // Tanim bulundu ama host.xml okunamadi -> JVM cozulemez -> olculemedi (SUNUCU_YOK DEGIL).
    const hostBozuk = durumu(iyi, '<host><servers>');
    assert.equal(hostBozuk.k.host, 'BOZUK');
    assert.equal(hostBozuk.x.durum, 'OLCULEMEDI');
    assert.match(hostBozuk.x.neden, /host\.xml BOZUK/);
    // Tanim YOK ise host.xml'e gerek yok: domain.xml tek basina TANIM_YOK der.
    const tanimsiz = durumu(domainXml([{ ad: 'BASKA.ear', grup: 'g' }]), '<host><servers>');
    assert.deepEqual([tanimsiz.x.durum, tanimsiz.x.neden], ['JVM_YOK', 'TANIM_YOK']);

    // Kurulum hic yok -> olculemedi.
    const kok = geciciKok('et14yok');
    dosya(path.join(kok, 'vhosting', 'A.ear', 'META-INF', 'application.xml'), 10);
    const yok = tara([path.join(kok, 'vhosting')], {
      EAR_JBOSS: path.join(kok, 'usr', 'jboss', 'AppServer')
    });
    assert.equal(yok.yapilandirma[0].domain, 'YOK');
    assert.equal(yok.uygulamalar[0].xml_eslesme.durum, 'OLCULEMEDI');

    // Sir sizmaz: yalniz ad / yol / grup / auto-start alinir.
    const sirli = durumu(
      domainXml([{ ad: 'A.ear', grup: 'g' }], {
        ek:
          `<system-properties><property name="db.sifre" value="${gz('DEGER_1')}"/></system-properties>\n` +
          `<profiles><profile name="p"><datasource><password>${gz('DEGER_2')}</password></datasource></profile></profiles>\n`
      }),
      hostXml([{ ad: 'J', grup: 'g' }]).replace(
        '<servers>',
        `<management><secret value="${gz('DEGER_3')}"/></management><servers>`
      )
    );
    assert.equal(sirli.x.durum, 'VAR');
    assert.ok(
      !JSON.stringify(sirli.yuk).includes('GIZLI_DEGER'),
      'yapilandirma degeri pakete girdi'
    );
    assert.ok(!JSON.stringify(sirli.yuk).includes('db.sifre'), 'ozellik adi pakete girdi');
  }
);

test(
  'ET14b izin reddi: okunamayan yapilandirma IZIN, uygulama OLCULEMEDI',
  { skip: SKIP || (ROOT && 'root izin reddini gormez') },
  () => {
    const kok = geciciKok('et14b');
    dosya(path.join(kok, 'vhosting', 'A.ear', 'META-INF', 'application.xml'), 10);
    const dizin = jbossYaz(kok, 'jboss', {
      domain: domainXml([{ ad: 'A.ear', grup: 'g' }]),
      host: hostXml([{ ad: 'J', grup: 'g' }])
    });
    fs.chmodSync(path.join(dizin, 'domain.xml'), 0);
    try {
      const yuk = tara([path.join(kok, 'vhosting')], {
        EAR_JBOSS: path.join(kok, 'usr', 'jboss', 'AppServer')
      });
      assert.equal(yuk.yapilandirma[0].domain, 'IZIN');
      assert.equal(yuk.uygulamalar[0].xml_eslesme.durum, 'OLCULEMEDI');
      assert.match(yuk.uygulamalar[0].xml_eslesme.neden, /domain\.xml IZIN/);
    } finally {
      fs.chmodSync(path.join(dizin, 'domain.xml'), 0o644);
    }
  }
);

test(
  'ET15 kokteki .ear disi girdiler: tip, boyut, mtime, bag; .ear haric; sinir sayilir',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et15');
    const v = path.join(kok, 'vhosting');
    dosya(path.join(v, 'UYG.ear', 'META-INF', 'application.xml'), 10);
    dosya(path.join(v, 'ARSIV.EAR'), 30); // buyuk harf uzanti da EAR
    dosya(path.join(v, 'UYG.ear.bak'), 1234);
    dosya(path.join(v, 'ESKI.war'), 99);
    fs.mkdirSync(path.join(v, 'scripts'));
    fs.symlinkSync('UYG.ear', path.join(v, 'onceki'));
    const yuk = tara([v], { EAR_JBOSS: path.join(kok, 'yok') });
    const g = Object.fromEntries(yuk.kok_girdileri.map((x) => [x.ad, x]));
    assert.deepEqual(Object.keys(g).sort(), ['ESKI.war', 'UYG.ear.bak', 'onceki', 'scripts']);
    assert.deepEqual(
      [g['UYG.ear.bak'].tip, g['UYG.ear.bak'].boyut, g['UYG.ear.bak'].kok],
      ['F', 1234, v]
    );
    assert.equal(g['UYG.ear.bak'].mtime, Math.floor(T.getTime() / 1000));
    assert.equal(g.scripts.tip, 'D');
    assert.deepEqual([g.onceki.tip, g.onceki.hedef], ['L', 'UYG.ear']);
    assert.equal(yuk.kok_girdisi_kesilen, 0);
    assert.equal(yuk.uygulamalar.length, 2, 'kok girdileri uygulama sayilmaz');

    const cok = geciciKok('et15b');
    const vc = path.join(cok, 'vhosting');
    fs.mkdirSync(vc);
    for (let i = 0; i < 505; i++) {
      fs.writeFileSync(path.join(vc, `d${String(i).padStart(3, '0')}.txt`), '');
    }
    const y2 = tara([vc], { EAR_JBOSS: path.join(cok, 'yok') });
    assert.equal(y2.kok_girdileri.length, 500);
    assert.equal(y2.kok_girdisi_kesilen, 5, 'kesilen girdi sayilmali (sessiz kesilme yok)');
  }
);

// --- FAZ A (2026-11-07) ---
const NS8 = 'urn:jboss:domain:20.0';
function faz8Domain({ proxies = 'web1 web2', ofset = '0' } = {}) {
  return `<?xml version="1.0"?>
<domain xmlns="${NS8}">
<profiles>
  <profile name="full-ha">
    <subsystem xmlns="urn:jboss:domain:modcluster:6.0">
      <proxy name="default" advertise="false" listener="ajp" proxies="${proxies}" balancer="mybal"/>
    </subsystem>
    <subsystem xmlns="urn:jboss:domain:undertow:14.0">
      <server name="default-server"><ajp-listener name="ajp" socket-binding="ajp"/><http-listener name="default" socket-binding="http"/></server>
    </subsystem>
  </profile>
</profiles>
<socket-binding-groups>
  <socket-binding-group name="full-ha-sockets" default-interface="public">
    <socket-binding name="ajp" port="\${jboss.ajp.port:8009}"/>
    <socket-binding name="http" port="\${jboss.http.port:8080}"/>
    <socket-binding name="https" port="8443"/>
    <socket-binding name="garip" port="\${tanimsiz}"/>
    <outbound-socket-binding name="web1"><remote-destination host="websrv01" port="6666"/></outbound-socket-binding>
    <outbound-socket-binding name="web2"><remote-destination host="websrv02" port="\${mc.port:6666}"/></outbound-socket-binding>
  </socket-binding-group>
  <socket-binding-group name="ozel-sockets" default-interface="public">
    <socket-binding name="ajp" port="8909"/>
  </socket-binding-group>
</socket-binding-groups>
<deployments>
  <deployment name="APP8.ear" runtime-name="APP8.ear"><fs-exploded path="__YOL__"/></deployment>
  <deployment name="KAYIP.ear" runtime-name="KAYIP.ear"><fs-archive path="__KAYIP__"/></deployment>
  <deployment name="GORELI.ear" runtime-name="GORELI.ear"><fs-archive path="x.ear" relative-to="jboss.home.dir"/></deployment>
</deployments>
<server-groups>
  <server-group name="grp8" profile="full-ha"><jvm name="default"/><socket-binding-group ref="full-ha-sockets" port-offset="${ofset}"/>
    <deployments><deployment name="APP8.ear" runtime-name="APP8.ear"/></deployments></server-group>
  <server-group name="bosgrup" profile="full-ha"><socket-binding-group ref="full-ha-sockets"/></server-group>
</server-groups>
</domain>
`;
}
function faz8Host() {
  return `<?xml version="1.0"?>
<host name="primary" xmlns="${NS8}">
<servers>
  <server name="APP8-JVM1" group="grp8" auto-start="true"><socket-bindings port-offset="100"/></server>
  <server name="APP8-JVM2" group="grp8"/>
  <server name="APP8-JVM3" group="grp8"><socket-bindings socket-binding-group="ozel-sockets" port-offset="0"/></server>
</servers>
</host>
`;
}

test(
  'ET16 Faz A: mod_cluster proxies / proxy-list, soket portlari, ofsetler, deployment yolu',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et16');
    const v8 = path.join(kok, 'vhosting8');
    fs.mkdirSync(path.join(v8, 'APP8.ear'), { recursive: true });
    jbossYaz(kok, 'jboss8', {
      domain: faz8Domain({ ofset: '\${grp.ofset:10}' })
        .replace('__YOL__', path.join(v8, 'APP8.ear'))
        .replace('__KAYIP__', path.join(v8, 'KAYIP.ear')),
      host: faz8Host()
    });
    // EAP 6: mod-cluster-config proxy-list + web connector AJP
    jbossYaz(kok, 'jboss', {
      domain: `<?xml version="1.0"?><domain xmlns="${NS}"><profiles><profile name="ha">
      <subsystem xmlns="urn:jboss:domain:modcluster:1.2"><mod-cluster-config advertise-socket="modcluster" proxy-list="websrv07:6666,websrv08:6666" connector="ajp"/></subsystem>
      <subsystem xmlns="urn:jboss:domain:web:2.2"><connector name="ajp" protocol="AJP/1.3" scheme="http" socket-binding="ajp"/></subsystem>
      </profile></profiles></domain>`,
      host: hostXml([])
    });
    const y = tara(kokler2(kok), { EAR_JBOSS: jbossKokleri(kok) });
    const k8 = y.yapilandirma.find((k) => k.nesil === '8');
    const p = k8.profiller[0];
    assert.deepEqual(p.modcluster, {
      tur: 'proxy',
      proxies: ['web1', 'web2'],
      proxy_list: [],
      balancer: 'mybal',
      advertise: false,
      advertise_soketi: '',
      dinleyici: 'ajp'
    });
    assert.deepEqual([p.ajp, p.http], [['ajp'], ['http']]);
    const sg = k8.soket_gruplari[0];
    assert.deepEqual(sg.soketler, { ajp: 8009, http: 8080, https: 8443, garip: null });
    assert.deepEqual(sg.outbound, [
      { ad: 'web1', host: 'websrv01', port: 6666 },
      { ad: 'web2', host: 'websrv02', port: 6666 }
    ]);
    const g = Object.fromEntries(k8.gruplar.map((x) => [x.ad, x]));
    assert.deepEqual(
      [g.grp8.profil, g.grp8.soket_grubu, g.grp8.port_ofseti],
      ['full-ha', 'full-ha-sockets', 10]
    );
    assert.deepEqual(g.bosgrup.deploymentlar, [], 'bos grup listede');
    const s = Object.fromEntries(k8.sunucular.map((x) => [x.ad, x]));
    assert.equal(s['APP8-JVM1'].port_ofseti, 100);
    assert.equal(
      s['APP8-JVM2'].port_ofseti,
      null,
      'sunucu ofseti yoksa null (grup ofseti PORTAL tarafinda uygulanir)'
    );
    const d = Object.fromEntries(k8.deploymentlar.map((x) => [x.ad, x]));
    assert.equal(d['APP8.ear'].yol_durumu, 'VAR');
    assert.equal(d['KAYIP.ear'].yol_durumu, 'YOK', 'tanim var dosya yok');
    assert.equal(d['GORELI.ear'].yol_durumu, null, 'relative-to: cozulmez, iddia kurulmaz');
    // Izin reddi "yok" DEGIL: kilitli dizindeki yol OLCULEMEDI (root'ta izin uygulanmaz)
    if (!ROOT) {
      const kilitli = path.join(kok, 'kilitli');
      fs.mkdirSync(path.join(kilitli, 'ic'), { recursive: true });
      const d2 = faz8Domain()
        .replace('__YOL__', path.join(kilitli, 'ic', 'APP8.ear'))
        .replace('__KAYIP__', '/yok/x.ear');
      jbossYaz(kok, 'jboss8', { domain: d2, host: faz8Host() });
      fs.chmodSync(kilitli, 0o000);
      try {
        const yk = tara(kokler2(kok), { EAR_JBOSS: jbossKokleri(kok) });
        const dk = yk.yapilandirma
          .find((k) => k.nesil === '8')
          .deploymentlar.find((x) => x.ad === 'APP8.ear');
        assert.equal(dk.yol_durumu, 'OLCULEMEDI');
      } finally {
        fs.chmodSync(kilitli, 0o700);
      }
    }
    const k7 = y.yapilandirma.find((k) => k.nesil === '7');
    assert.deepEqual(k7.profiller[0].modcluster.proxy_list, ['websrv07:6666', 'websrv08:6666']);
    assert.deepEqual(k7.profiller[0].ajp, ['ajp']);
    assert.deepEqual(y.baglanti, { durum: 'KAPALI' }, 'baglanti goruntusu varsayilan KAPALI');
  }
);

/** Sahte /proc/net/tcp: [durum, yerelPort, uzakIp] satirlari. */
function sahteTcp(dizin, satirlar) {
  const hex = (ip) =>
    ip
      .split('.')
      .map((x) => Number(x).toString(16).padStart(2, '0'))
      .reverse()
      .join('')
      .toUpperCase();
  const govde = satirlar
    .map(
      ([d, port, uzak], i) =>
        `  ${i}: 0500000A:${port.toString(16).toUpperCase().padStart(4, '0')} ${hex(uzak)}:D431 ${d} 00000000:00000000 00:00000000 00000000  1000 0 ${i}`
    )
    .join('\n');
  fs.mkdirSync(path.join(dizin, 'net'), { recursive: true });
  fs.writeFileSync(
    path.join(dizin, 'net', 'tcp'),
    `  sl  local_address rem_address   st\n${govde}\n`
  );
}

test(
  'ET17 Faz A baglanti goruntusu: ofsetli portlar, LISTEN / ESTABLISHED, uzak IP; OLCULEMEDI / PORT_YOK',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et17');
    jbossYaz(kok, 'jboss8', {
      domain: faz8Domain({ ofset: '0' }).replace(/__YOL__|__KAYIP__/g, '/yok'),
      host: faz8Host()
    });
    const proc = path.join(kok, 'proc');
    // JVM1: ofset 100 -> ajp 8109, http 8180; JVM2: grup ofseti 0 -> ajp 8009, http 8080
    sahteTcp(proc, [
      ['0A', 8109, '0.0.0.0'],
      ['01', 8109, '10.0.0.21'],
      ['01', 8109, '10.0.0.21'],
      ['01', 8109, '10.0.0.22'],
      ['0A', 8080, '0.0.0.0'],
      ['01', 8080, '10.0.0.40'],
      ['01', 22, '10.0.0.99'],
      ['06', 8109, '10.0.0.77'],
      ['08', 8109, '10.0.0.78']
    ]);
    const ortam = {
      EAR_JBOSS: jbossKokleri(kok),
      EAR_BAGLANTI: '1',
      EAR_BAGLANTI_ORNEK: '2',
      EAR_BAGLANTI_ARA: '0',
      EAR_PROC: proc,
      EAR_WAS: path.join(kok, 'yok')
    };
    const b = tara(kokler2(kok), ortam).baglanti;
    assert.equal(b.durum, 'OLCULDU');
    assert.equal(b.ornek, 2);
    const p = Object.fromEntries(b.portlar.map((x) => [x.port, x]));
    assert.deepEqual(
      Object.keys(p)
        .map(Number)
        .sort((a, c) => a - c),
      [8009, 8080, 8109, 8180, 8443, 8543, 8909]
    );
    // Sunucunun kendi socket-binding-group'u grubunkini ezer (JVM3: ozel-sockets, ajp 8909)
    assert.deepEqual(
      p[8909].sahipler.map((x) => [x.jvm, x.tur]),
      [['APP8-JVM3', 'ajp']]
    );
    assert.deepEqual(p[8109].sahipler, [
      { jvm: 'APP8-JVM1', kurulum: path.join(kok, 'usr', 'jboss8', 'AppServer'), tur: 'ajp' }
    ]);
    assert.equal(p[8109].dinleniyor, true);
    assert.equal(p[8109].en_cok, 3, 'ornek basina en cok eszamanli');
    // TIME_WAIT (06) / CLOSE_WAIT (08) ESTABLISHED degildir: sayilmaz
    assert.deepEqual(p[8109].uzaklar, [
      { ip: '10.0.0.21', gozlem: 4 },
      { ip: '10.0.0.22', gozlem: 2 }
    ]);
    assert.deepEqual([p[8080].dinleniyor, p[8080].uzaklar[0].ip], [true, '10.0.0.40']);
    assert.deepEqual(
      [p[8009].dinleniyor, p[8009].en_cok],
      [false, 0],
      'dinlenmeyen yapilandirilmis port ayri gorunur'
    );
    assert.ok(!p[22], 'yapilandirilmamis port sayilmaz');
    // /proc/net okunamazsa OLCULEMEDI (asla "baglanti yok" degil)
    fs.rmSync(path.join(proc, 'net'), { recursive: true });
    assert.equal(tara(kokler2(kok), ortam).baglanti.durum, 'OLCULEMEDI');
    // Yapilandirilmis port yoksa PORT_YOK
    const bos = geciciKok('et17b');
    assert.equal(
      tara(kokler2(bos), { ...ortam, EAR_JBOSS: jbossKokleri(bos) }).baglanti.durum,
      'PORT_YOK'
    );
  }
);

test(
  'ET18 Faz A WebSphere serverindex.xml: sunucu, WC uc noktalari, uygulamalar; DOCTYPE reddi',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et18');
    const was = path.join(kok, 'WebSphere', 'AppServer');
    const dugum = path.join(
      was,
      'profiles',
      'AppSrv01',
      'config',
      'cells',
      'hucre1',
      'nodes',
      'dugum1'
    );
    fs.mkdirSync(dugum, { recursive: true });
    fs.writeFileSync(
      path.join(dugum, 'serverindex.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<serverindex:ServerIndex xmlns:serverindex="http://www.ibm.com/websphere/appserver/schemas/5.0/serverindex.xmi" hostName="wassrv01">
  <serverEntries serverName="srv1" serverType="APPLICATION_SERVER">
    <deployedApplications>cells/hucre1/applications/APP4.ear/deployments/APP4</deployedApplications>
    <deployedApplications>cells/hucre1/applications/ikinci.ear/deployments/ikinci</deployedApplications>
    <specialEndpoints endPointName="BOOTSTRAP_ADDRESS"><endPoint host="wassrv01" port="2809"/></specialEndpoints>
    <specialEndpoints endPointName="WC_defaulthost"><endPoint host="*" port="9080"/></specialEndpoints>
    <specialEndpoints endPointName="WC_defaulthost_secure"><endPoint host="*" port="9443"/></specialEndpoints>
  </serverEntries>
  <serverEntries serverName="nodeagent" serverType="NODE_AGENT"/>
</serverindex:ServerIndex>`
    );
    const proc = path.join(kok, 'proc');
    sahteTcp(proc, [
      ['0A', 9080, '0.0.0.0'],
      ['01', 9080, '10.0.0.50']
    ]);
    const y = tara(kokler2(kok), {
      EAR_JBOSS: path.join(kok, 'yok'),
      EAR_WAS: `${was}:${path.join(kok, 'yokwas')}`,
      EAR_BAGLANTI: '1',
      EAR_BAGLANTI_ORNEK: '1',
      EAR_PROC: proc
    });
    assert.deepEqual(
      y.was.kokler.map((k) => k.durum),
      ['VAR', 'YOK']
    );
    const s = y.was.sunucular.find((x) => x.ad === 'srv1');
    assert.deepEqual(
      [s.profil, s.hucre, s.dugum, s.tur],
      ['AppSrv01', 'hucre1', 'dugum1', 'APPLICATION_SERVER']
    );
    assert.deepEqual(s.uygulamalar, ['APP4', 'ikinci']);
    assert.deepEqual(
      s.uclar.map((u) => [u.ad, u.port]),
      [
        ['WC_defaulthost', 9080],
        ['WC_defaulthost_secure', 9443]
      ]
    );
    const p = y.baglanti.portlar.find((x) => x.port === 9080);
    assert.deepEqual(
      [p.sahipler[0].tur, p.dinleniyor, p.uzaklar[0].ip],
      ['was_http', true, '10.0.0.50']
    );
    assert.equal(y.baglanti.portlar.find((x) => x.port === 9443).sahipler[0].tur, 'was_https');
    assert.ok(
      !y.baglanti.portlar.some((x) => x.port === 2809),
      'BOOTSTRAP gibi WC_ disi uc noktalar alinmaz'
    );
    fs.writeFileSync(
      path.join(dugum, 'serverindex.xml'),
      '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><a/>'
    );
    const y2 = tara(kokler2(kok), { EAR_JBOSS: path.join(kok, 'yok'), EAR_WAS: was });
    assert.deepEqual(
      y2.was.dosyalar.map((d) => d.durum),
      ['REDDEDILDI']
    );
    assert.deepEqual(y2.was.sunucular, []);
  }
);

test(
  'ET19 WAS JVM: server.xml jvmEntries heap / argumanlar / sistem ozellikleri; deger maskesi; olculemedi ayrimi',
  { skip: SKIP },
  () => {
    const kok = geciciKok('et19');
    const was = path.join(kok, 'WebSphere', 'AppServer');
    const dugum = path.join(
      was,
      'profiles',
      'AppSrv01',
      'config',
      'cells',
      'hucre1',
      'nodes',
      'dugum1'
    );
    const sunucuDizini = (ad) => path.join(dugum, 'servers', ad);
    fs.mkdirSync(sunucuDizini('srv1'), { recursive: true });
    fs.mkdirSync(sunucuDizini('srv3'), { recursive: true });
    fs.mkdirSync(sunucuDizini('srv4'), { recursive: true });
    fs.writeFileSync(
      path.join(dugum, 'serverindex.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<serverindex:ServerIndex xmlns:serverindex="http://www.ibm.com/websphere/appserver/schemas/5.0/serverindex.xmi" hostName="wassrv01">
  <serverEntries serverName="srv1" serverType="APPLICATION_SERVER"/>
  <serverEntries serverName="srv2" serverType="APPLICATION_SERVER"/>
  <serverEntries serverName="srv3" serverType="APPLICATION_SERVER"/>
  <serverEntries serverName="srv4" serverType="APPLICATION_SERVER"/>
  <serverEntries serverName="../srv1" serverType="APPLICATION_SERVER"/>
</serverindex:ServerIndex>`
    );
    const argumanlar = [
      '-Xquickstart',
      '-XX:MaxMetaspaceSize=512m',
      '-Djava.awt.headless=true',
      '-Dapp.ortam=PROD_ACIK_A',
      `-Djavax.net.ssl.keyStorePassword=${gz('B')}`,
      `--password=${gz('C')}`,
      `-javaagent:/opt/a.jar=token=${gz('D')}`,
      '-Dbayrak'
    ].join(' ');
    fs.writeFileSync(
      path.join(sunucuDizini('srv1'), 'server.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<process:Server xmlns:process="http://www.ibm.com/websphere/appserver/schemas/5.0/process.xmi" xmlns:xmi="http://www.omg.org/XMI" name="srv1">
  <processDefinitions xmi:type="processexec:JavaProcessDef" executableName="\${JAVA_HOME}/bin/java">
    <jvmEntries initialHeapSize="512" maximumHeapSize="2048" debugArgs="-agentlib:jdwp=${gz('H')}" genericJvmArguments="${argumanlar}&#10;-Duser.timezone=Europe/Istanbul">
      <systemProperties name="java.security.policy" value="/opt/policy"/>
      <systemProperties name="com.ibm.ozel" value="ACIK_E"/>
      <systemProperties name="javax.net.ssl.trustStorePassword" value="${gz('F')}"/>
      <systemProperties name="jboss.AP&#304;_KEY" value="${gz('G')}"/>
      <systemProperties name="degersiz"/>
    </jvmEntries>
  </processDefinitions>
</process:Server>`
    );
    fs.writeFileSync(
      path.join(sunucuDizini('srv3'), 'server.xml'),
      '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><a/>'
    );
    fs.writeFileSync(
      path.join(sunucuDizini('srv4'), 'server.xml'),
      '<?xml version="1.0"?><process:Server xmlns:process="p" name="srv4"/>'
    );
    const y = tara(kokler2(kok), { EAR_JBOSS: path.join(kok, 'yok'), EAR_WAS: was });
    const s = (ad) => y.was.sunucular.find((x) => x.ad === ad);
    const j1 = s('srv1').jvm;
    assert.equal(j1.durum, 'OKUNDU');
    assert.deepEqual([j1.ilk_heap_mb, j1.en_cok_heap_mb, j1.jvm_girisi], [512, 2048, 1]);
    // MASKE KARARI (e97b2a6a, kullanici): yalniz ADI sir desenine uyan deger gizlenir. app.ortam ve
    // com.ibm.ozel sir degil, acik kalir; GIZLI_* yalniz gercek sirlarda (asagidaki sizinti kontrolu).
    assert.equal(
      j1.jvm_argumanlari,
      '-Xquickstart -XX:MaxMetaspaceSize=512m -Djava.awt.headless=true -Dapp.ortam=PROD_ACIK_A ' +
        '-Djavax.net.ssl.keyStorePassword=*** --password=*** -javaagent:/opt/a.jar=token=*** -Dbayrak ' +
        '-Duser.timezone=Europe/Istanbul'
    );
    assert.deepEqual(j1.sistem_ozellikleri, [
      { ad: 'java.security.policy', deger: '/opt/policy' },
      { ad: 'com.ibm.ozel', deger: 'ACIK_E' },
      { ad: 'javax.net.ssl.trustStorePassword', deger: '***' },
      { ad: 'jboss.APİ_KEY', deger: '***' },
      { ad: 'degersiz', deger: null }
    ]);
    assert.equal(j1.ozellik_kesildi, false);
    // olculemedi ayrimi: dosya yok / DOCTYPE reddi / jvmEntries yok / agac disina cikan ad okunmaz
    assert.equal(s('srv2').jvm.durum, 'YOK');
    assert.equal(s('srv3').jvm.durum, 'REDDEDILDI');
    assert.equal(s('srv4').jvm.durum, 'JVM_YOK');
    assert.deepEqual(s('../srv1').jvm, { yol: '', durum: 'HATA' });
    for (const x of ['srv2', 'srv3', 'srv4']) {
      assert.equal(s(x).jvm.jvm_argumanlari, undefined, `${x} olculemedi ama arguman var`);
    }
    assert.ok(
      !JSON.stringify(y).includes('GIZLI'),
      `sir pakete girdi: ${JSON.stringify(y.was).match(/.{0,40}GIZLI.{0,10}/)}`
    );

    // Sinirlar: 2000 karakteri asan arguman belirtec sinirinda ' ...+N'; 100'den cok ozellik -> ozellik_kesildi
    const uzun = Array.from({ length: 400 }, (_, i) => `-Djava.x${i}=v${i}`).join(' ');
    const cok = Array.from(
      { length: 120 },
      (_, i) => `<systemProperties name="java.p${i}" value="${i}"/>`
    ).join('');
    fs.writeFileSync(
      path.join(sunucuDizini('srv1'), 'server.xml'),
      `<?xml version="1.0"?><process:Server xmlns:process="p"><processDefinitions><jvmEntries genericJvmArguments="${uzun}">${cok}</jvmEntries></processDefinitions></process:Server>`
    );
    const j2 = tara(kokler2(kok), {
      EAR_JBOSS: path.join(kok, 'yok'),
      EAR_WAS: was
    }).was.sunucular.find((x) => x.ad === 'srv1').jvm;
    assert.ok(
      j2.jvm_argumanlari.length <= 2000,
      `arguman siniri asildi: ${j2.jvm_argumanlari.length}`
    );
    const m = j2.jvm_argumanlari.match(/ \.\.\.\+(\d+)$/);
    assert.ok(m, 'kesilme isareti yok');
    assert.equal(
      j2.jvm_argumanlari.split(' ').length - 1 + Number(m[1]),
      400,
      'kesilen sayisi tutmuyor'
    );
    assert.deepEqual(
      [j2.ilk_heap_mb, j2.en_cok_heap_mb],
      [null, null],
      'heap yoksa null (0 DEGIL)'
    );
    assert.equal(j2.sistem_ozellikleri.length, 100);
    assert.equal(j2.ozellik_kesildi, true);
  }
);

// ET20 KULLANIM KANITI (surum 4, 2026-11-17; ODCRPAP01: domain.xml'de olmayan EAR'da canli Node.js sureci). GERCEK
// alt surecler: cwd = EAR/X.war ('sleep'), EAR icindeki dosyayi acik tutan python (fd), arguman yolunda EAR'i
// tasiyan ve cmdline'inda sir gecen python (cmdline). Onek tuzagi (X.ear1). Sahte proc koku: ' (deleted)',
// hidepid notu, okunamayan surec, fd / surec / mtime sinirlari -> KISMI; proc yok / bos -> OLCULEMEDI.
const { spawn } = require('node:child_process');

function bekleyenSurec(komut, args, cwd, hazirMetni) {
  const c = spawn(komut, args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
  if (!hazirMetni) {
    return { c, hazir: Promise.resolve() };
  }
  const hazir = new Promise((coz, red) => {
    c.stdout.on('data', (b) => String(b).includes(hazirMetni) && coz());
    c.on('exit', (k) => red(new Error(`surec erken bitti: ${k}`)));
  });
  return { c, hazir };
}

test(
  'ET20 kullanim kaniti: gercek surec cwd / fd / cmdline; onek siniri; sir yok; son yazma; sinirlar',
  { skip: SKIP },
  async (t) => {
    const kok = geciciKok('et20');
    const v8 = path.join(kok, 'vhosting8');
    const eski = new Date(Date.now() - 10 * 86400000);
    const war = path.join(v8, 'NODEAPP.ear', 'NODEAPP.war');
    const yaz = (p, t) => {
      dosya(p, 8);
      fs.utimesSync(p, t, t);
    };
    yaz(path.join(war, 'server.js'), eski);
    yaz(path.join(v8, 'NODEAPP.ear', 'logs', 'nodejs.log'), new Date());
    fs.mkdirSync(path.join(v8, 'NODEAPP.ear1'), { recursive: true });
    yaz(path.join(v8, 'FDAPP.ear', 'veri.dat'), eski);
    yaz(path.join(v8, 'CMDAPP.ear', 'app.js'), eski);
    yaz(path.join(v8, 'YOKAPP.ear', 'META-INF', 'application.xml'), eski);
    const enYeni = new Date(eski.getTime() + 5000);
    yaz(path.join(v8, 'YOKAPP.ear', 'a', 'b', 'c.txt'), enYeni);
    yaz(path.join(v8, 'BAGLI.ear', 'META-INF', 'application.xml'), eski);
    jbossYaz(kok, 'jboss8', {
      domain: domainXml([{ ad: 'BAGLI.ear', grup: 'g' }]),
      host: hostXml([{ ad: 'J1', grup: 'g' }])
    });
    // ET20 GERCEK /proc'ta surec ESLESMESINI sinar; okunamayan surecin sahibi ET22'nin isi. Makinedeki yabanci
    // uygulama hesabi surecleri (CI kosucusu) YOKAPP'i KISMI yapmasin: UID_MIN en buyuk deger (hicbiri sayilmaz).
    const defs = path.join(kok, 'login.defs');
    fs.writeFileSync(defs, 'UID_MIN 4294967294\n');
    const ORT = {
      EAR_JBOSS: jbossKokleri(kok),
      EAR_WAS: path.join(kok, 'yok'),
      EAR_LOGIN_DEFS: defs
    };
    const k = (yuk, ad) => uyg(yuk, ad).kullanim;
    const saniye = (an) => Math.floor(an.getTime() / 1000);
    if (GERCEK_PROC_YOK) {
      t.diagnostic(GERCEK_PROC_YOK);
    } else {
      const SIR = gz('PAROLA');
      const surecler = [
        bekleyenSurec('sleep', ['60'], war),
        bekleyenSurec('sleep', ['60'], path.join(v8, 'NODEAPP.ear1')),
        bekleyenSurec(
          PY.komut,
          [
            ...PY.on,
            '-I',
            '-c',
            'import sys,time; f=open(sys.argv[1],"rb"); print("hazir", flush=True); time.sleep(60)',
            path.join(v8, 'FDAPP.ear', 'veri.dat')
          ],
          '/',
          'hazir'
        ),
        bekleyenSurec(
          PY.komut,
          [
            ...PY.on,
            '-I',
            '-c',
            'print("hazir", flush=True); import time; time.sleep(60)',
            `--db-password=${SIR}`,
            `--app=${path.join(v8, 'CMDAPP.ear', 'app.js')}`
          ],
          '/',
          'hazir'
        )
      ];
      try {
        await Promise.all(surecler.map((s) => s.hazir));
        await new Promise((coz) => setTimeout(coz, 300));
        const yuk = tara([v8], ORT);
        assert.equal(yuk.tarayici_surum, 4);
        const n = k(yuk, 'NODEAPP.ear');
        assert.equal(n.durum, 'VAR', JSON.stringify(n));
        assert.deepEqual(
          n.surecler.map((p) => [p.pid, p.nasil, p.comm]),
          [[surecler[0].c.pid, 'cwd', 'sleep']],
          'cwd = EAR/X.war sureci (ve YALNIZ o: X.ear1 onek tuzagi degil)'
        );
        assert.ok(n.surecler[0].kullanici, 'kullanici adi / uid');
        assert.deepEqual(Object.keys(n).sort(), [
          'durum',
          'hidepid',
          'not',
          'okunamayan',
          'okunamayan_diger',
          'son_yazma',
          'surecler'
        ]);
        assert.deepEqual(Object.keys(n.surecler[0]).sort(), ['comm', 'kullanici', 'nasil', 'pid']);
        assert.ok(
          n.son_yazma > Date.now() / 1000 - 3600,
          'logs/ altindaki bugunku yazma son_yazma olmali'
        );
        assert.deepEqual(
          k(yuk, 'FDAPP.ear').surecler.map((p) => [p.pid, p.nasil]),
          [[surecler[2].c.pid, 'fd']]
        );
        assert.deepEqual(
          k(yuk, 'CMDAPP.ear').surecler.map((p) => [p.pid, p.nasil]),
          [[surecler[3].c.pid, 'cmdline']]
        );
        const metin = JSON.stringify(yuk);
        assert.ok(!metin.includes(SIR), 'cmdline metni pakete girdi');
        assert.ok(!metin.includes('db-password'), 'cmdline metni pakete girdi');
        const y = k(yuk, 'YOKAPP.ear');
        assert.deepEqual([y.durum, y.surecler, y.son_yazma], ['YOK', [], saniye(enYeni)]);
        assert.equal(uyg(yuk, 'BAGLI.ear').kullanim, undefined, 'JVM_YOK olmayan EAR olculmez');
        const insan = tara([v8], { ...ORT, EAR_CIKTI: 'insan' });
        assert.match(insan, /kullanim=VAR/);
        assert.ok(!insan.includes(SIR), 'insan kipinde sir');
        // TAM kip: ayni geziden; OZET agac siniri -> KISMI; surec sayi siniri -> KISMI
        assert.equal(
          k(tara([v8], { ...ORT, EAR_KIP: 'TAM' }), 'YOKAPP.ear').son_yazma,
          saniye(enYeni)
        );
        const ks = k(tara([v8], { ...ORT, EAR_SON_YAZMA_SINIRI: '1' }), 'YOKAPP.ear');
        assert.equal(ks.durum, 'KISMI');
        assert.match(ks.not, /son yazma kismi/);
        const ss = k(tara([v8], { ...ORT, EAR_SUREC_SINIRI: '1' }), 'YOKAPP.ear');
        assert.equal(ss.durum, 'KISMI');
        assert.match(ss.not, /sayi siniri/);
      } finally {
        for (const s of surecler) {
          s.c.kill('SIGKILL');
        }
      }
    }

    // Sahte proc koku
    const ear = path.join(v8, 'YOKAPP.ear');
    const pidKur = (proc, pid, { cwd = '/', fdler = [], cmd = '' } = {}) => {
      const d = path.join(proc, String(pid));
      fs.mkdirSync(path.join(d, 'fd'), { recursive: true });
      fs.symlinkSync(cwd, path.join(d, 'cwd'));
      fs.symlinkSync('/', path.join(d, 'root'));
      fs.symlinkSync('/usr/bin/java', path.join(d, 'exe'));
      fdler.forEach((h, i) => fs.symlinkSync(h, path.join(d, 'fd', String(i))));
      fs.writeFileSync(path.join(d, 'cmdline'), cmd);
      fs.writeFileSync(path.join(d, 'comm'), 'java\n');
      return d;
    };
    const proc = path.join(kok, 'proc');
    fs.mkdirSync(proc);
    fs.writeFileSync(
      path.join(proc, 'mounts'),
      'proc /proc proc rw,nosuid,nodev,noexec,relatime,hidepid=2 0 0\n'
    );
    pidKur(proc, 100, { fdler: ['/dev/null', `${ear}/a/b/c.txt (deleted)`] });
    pidKur(proc, 101, { cwd: `${ear}1/x` });
    pidKur(proc, 102, { cmd: `java\0-Dx=${ear}/lib\0` });
    const kilitli = pidKur(proc, 103);
    fs.chmodSync(kilitli, 0);
    try {
      const s = k(tara([v8], { ...ORT, EAR_PROC: proc }), 'YOKAPP.ear');
      assert.deepEqual(
        s.surecler.map((p) => [p.pid, p.nasil, p.comm]),
        [
          [100, 'fd', 'java'],
          [102, 'cmdline', 'java']
        ],
        JSON.stringify(s)
      );
      assert.match(s.not, /hidepid=2/);
      if (!ROOT) {
        assert.match(s.not, /1 surec okunamadi/);
      }
      const f1 = k(tara([v8], { ...ORT, EAR_PROC: proc, EAR_FD_SINIRI: '1' }), 'YOKAPP.ear');
      assert.match(f1.not, /fd siniri 1/);
    } finally {
      fs.chmodSync(kilitli, 0o755);
    }
    const proc2 = path.join(kok, 'proc2');
    pidKur(proc2, 200, { fdler: ['/dev/null', '/dev/zero', '/dev/full'] });
    const f2 = k(tara([v8], { ...ORT, EAR_PROC: proc2, EAR_FD_SINIRI: '2' }), 'YOKAPP.ear');
    assert.deepEqual([f2.durum, f2.surecler], ['KISMI', []], 'fd siniri asildiysa YOK denmez');
    assert.equal(
      k(tara([v8], { ...ORT, EAR_PROC: proc2, EAR_FD_SINIRI: '3' }), 'YOKAPP.ear').durum,
      'YOK',
      'kontrol: sinir icinde YOK'
    );
    fs.mkdirSync(path.join(kok, 'procbos'));
    assert.equal(
      k(tara([v8], { ...ORT, EAR_PROC: path.join(kok, 'procbos') }), 'YOKAPP.ear').durum,
      'OLCULEMEDI'
    );
    const yok = k(tara([v8], { ...ORT, EAR_PROC: path.join(kok, 'yokproc') }), 'YOKAPP.ear');
    assert.equal(yok.durum, 'OLCULEMEDI');
    assert.match(yok.not, /okunamadi/);
  }
);

// ET21 INCELEME (2026-11-17): B8 maps (silme betigi de maps'e bakar; fd'si kapatilmis mmap), B3 okunamayan / hidepid
// yapisal alan (Portal "gorulmedi" demez), B6 EAR disina bagli logs/ dizini son yazmaya girer.
test(
  'ET21 kullanim kaniti: maps, okunamayan / hidepid alanlari, dis bag logs/',
  { skip: SKIP },
  async (t) => {
    const kok = geciciKok('et21');
    const v8 = path.join(kok, 'vhosting8');
    const eski = new Date(Date.now() - 30 * 86400000);
    const yaz = (p, t) => {
      dosya(p, 8);
      fs.utimesSync(p, t, t);
    };
    yaz(path.join(v8, 'MAPAPP.ear', 'lib', 'native.so'), eski);
    yaz(path.join(v8, 'LOGBAG.ear', 'app.js'), eski);
    const disLog = path.join(kok, 'dislog', 'LOGBAG');
    yaz(path.join(disLog, 'app.log'), new Date());
    fs.symlinkSync(disLog, path.join(v8, 'LOGBAG.ear', 'logs'));
    yaz(path.join(v8, 'BOS.ear', 'app.js'), eski);
    jbossYaz(kok, 'jboss8', { domain: domainXml([]), host: hostXml([]) });
    const ORT = { EAR_JBOSS: jbossKokleri(kok), EAR_WAS: path.join(kok, 'yok') };
    const k = (yuk, ad) => uyg(yuk, ad).kullanim;
    if (GERCEK_PROC_YOK) {
      t.diagnostic(GERCEK_PROC_YOK);
    } else {
      // Yol ortam degiskeninden: cmdline'da gorunmez, fd mmap'ten sonra kapanir -> yalniz maps yakalar.
      const c = spawn(
        PY.komut,
        [
          ...PY.on,
          '-I',
          '-c',
          "import ctypes,os,time; L=ctypes.CDLL(None); L.mmap.restype=ctypes.c_void_p; L.mmap.argtypes=[ctypes.c_void_p,ctypes.c_size_t,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_long]; fd=os.open(os.environ['MAPYOL'],os.O_RDONLY); a=L.mmap(None,8,1,2,fd,0); os.close(fd); assert a not in (None, ctypes.c_void_p(-1).value); print('hazir', flush=True); time.sleep(60)"
        ],
        {
          cwd: '/',
          stdio: ['ignore', 'pipe', 'ignore'],
          env: { ...process.env, MAPYOL: path.join(v8, 'MAPAPP.ear', 'lib', 'native.so') }
        }
      );
      try {
        await new Promise((coz, red) => {
          c.stdout.on('data', (b) => String(b).includes('hazir') && coz());
          c.on('exit', (x) => red(new Error(`surec erken bitti: ${x}`)));
        });
        const yuk = tara([v8], ORT);
        const mp = k(yuk, 'MAPAPP.ear');
        assert.deepEqual(
          mp.surecler.map((p) => [p.pid, p.nasil]),
          [[c.pid, 'maps']],
          JSON.stringify(mp)
        );
        assert.ok(!JSON.stringify(yuk).includes('MAPYOL'), 'ortam metni pakete girmez');
        const lb = k(yuk, 'LOGBAG.ear');
        assert.ok(
          lb.son_yazma > Date.now() / 1000 - 3600,
          `dis bagli logs/ izlenmeli: ${JSON.stringify(lb)}`
        );
        assert.match(lb.not, /dis bag izlendi: logs/);
        assert.equal(typeof lb.okunamayan, 'number');
        assert.equal(typeof lb.hidepid, 'string');
        assert.ok(
          k(yuk, 'BOS.ear').son_yazma < Date.now() / 1000 - 20 * 86400,
          'dis bag yalniz kendi EAR inda'
        );
      } finally {
        c.kill('SIGKILL');
      }
    }
    // Sahte proc: maps eslesmesi ve siniri; okunamayan yapisal (cekirdek is parcacigi sayilmaz); hidepid alani
    const ear = path.join(v8, 'BOS.ear');
    const proc = path.join(kok, 'proc');
    const pidKur = (pid, { maps = null, cmd = 'java\0', fdKilit = false } = {}) => {
      const d = path.join(proc, String(pid));
      fs.mkdirSync(path.join(d, 'fd'), { recursive: true });
      fs.symlinkSync('/', path.join(d, 'cwd'));
      fs.symlinkSync('/', path.join(d, 'root'));
      fs.symlinkSync('/usr/bin/java', path.join(d, 'exe'));
      fs.writeFileSync(path.join(d, 'cmdline'), cmd);
      fs.writeFileSync(path.join(d, 'comm'), 'java\n');
      if (maps != null) {
        fs.writeFileSync(path.join(d, 'maps'), maps);
      }
      if (fdKilit) {
        fs.chmodSync(path.join(d, 'fd'), 0);
      }
      return d;
    };
    fs.mkdirSync(proc);
    fs.writeFileSync(path.join(proc, 'mounts'), 'proc /proc proc rw,hidepid=invisible 0 0\n');
    pidKur(300, {
      maps: `7f00-7f01 r-xp 00000000 08:01 1234 ${ear}/lib/x.so\n7f01-7f02 r--p 00000000 08:01 1 /usr/lib/libc.so\n`
    });
    pidKur(301, { cmd: '', fdKilit: true });
    pidKur(302, { fdKilit: true });
    try {
      const f = k(tara([v8], { ...ORT, EAR_PROC: proc }), 'BOS.ear');
      assert.deepEqual(
        f.surecler.map((p) => [p.pid, p.nasil]),
        [[300, 'maps']]
      );
      assert.equal(f.hidepid, 'invisible');
      if (!ROOT) {
        assert.equal(f.okunamayan, 1, 'cekirdek is parcacigi (bos cmdline) okunamayan sayilmaz');
        assert.equal(
          f.okunamayan_diger,
          1,
          'status dosyasi yok: sahip bilinmiyor -> root disi (fail-closed)'
        );
      }
      const ms = k(tara([v8], { ...ORT, EAR_PROC: proc, EAR_MAPS_BAYT: '10' }), 'BOS.ear');
      assert.equal(ms.durum, 'KISMI');
      assert.match(ms.not, /maps siniri 10 bayt/);
    } finally {
      for (const p of [301, 302]) {
        fs.chmodSync(path.join(proc, String(p), 'fd'), 0o755);
      }
    }
  }
);

test(
  'ET22 okunamayan surecin sahibi: root / sistem hesabi / oturum zinciri uyari; uygulama hesabi KISMI',
  { skip: SKIP || (ROOT && 'root izin reddi uretemez') },
  () => {
    const kok = geciciKok('et22');
    const v8 = path.join(kok, 'vhosting8');
    const eski = new Date(Date.now() - 30 * 86400000);
    const p = path.join(v8, 'TEK.ear', 'app.js');
    dosya(p, 8);
    fs.utimesSync(p, eski, eski);
    jbossYaz(kok, 'jboss8', { domain: domainXml([]), host: hostXml([]) });
    const ORT = { EAR_JBOSS: jbossKokleri(kok), EAR_WAS: path.join(kok, 'yok') };
    const proc = path.join(kok, 'proc');
    fs.mkdirSync(proc);
    fs.writeFileSync(path.join(proc, 'mounts'), 'proc /proc proc rw 0 0\n');
    const kilitli = [];
    const pidKur = (pid, uid, ppid = 1) => {
      const d = path.join(proc, String(pid));
      fs.mkdirSync(path.join(d, 'fd'), { recursive: true });
      fs.symlinkSync('/', path.join(d, 'cwd'));
      fs.symlinkSync('/', path.join(d, 'root'));
      fs.symlinkSync('/usr/sbin/sshd', path.join(d, 'exe'));
      fs.writeFileSync(path.join(d, 'cmdline'), 'sshd\0');
      fs.writeFileSync(path.join(d, 'comm'), 'sshd\n');
      if (uid !== undefined) {
        fs.writeFileSync(
          path.join(d, 'status'),
          `Name:\tsshd\nPPid:\t${ppid}\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\n`
        );
      }
      fs.chmodSync(path.join(d, 'fd'), 0);
      kilitli.push(path.join(d, 'fd'));
    };
    const defs = path.join(kok, 'login.defs');
    const kul = (ek = {}) =>
      uyg(
        tara([v8], { ...ORT, EAR_PROC: proc, EAR_LOGIN_DEFS: path.join(kok, 'yok.defs'), ...ek }),
        'TEK.ear'
      ).kullanim;
    try {
      pidKur(500, 0);
      pidKur(501, 0);
      const r = kul();
      assert.deepEqual(
        [r.durum, r.okunamayan, r.okunamayan_diger],
        ['YOK', 2, 0],
        JSON.stringify(r)
      );
      assert.match(
        r.not,
        /2 surec okunamadi \(izin; yalniz komut satiri denetlendi; 0 uygulama hesabi\)/
      );
      pidKur(502, 1001);
      const d = kul();
      assert.deepEqual(
        [d.durum, d.okunamayan, d.okunamayan_diger],
        ['KISMI', 3, 1],
        JSON.stringify(d)
      );
      pidKur(503);
      const b = kul();
      assert.deepEqual(
        [b.durum, b.okunamayan, b.okunamayan_diger],
        ['KISMI', 4, 2],
        'status yok: bilinmeyen sahip root sayilmaz'
      );
      // Sistem hesabi (uid < UID_MIN; login.defs yoksa 1000): yalniz uyari.
      pidKur(504, 600);
      const s = kul();
      assert.deepEqual([s.okunamayan, s.okunamayan_diger], [5, 2], 'sistem hesabi engel sayildi');
      // UID_MIN /etc/login.defs'ten: 500 olursa uid 600 uygulama hesabidir.
      fs.writeFileSync(defs, '# yorum\nUID_MIN\t\t\t 500\nUID_MAX 60000\n');
      assert.equal(kul({ EAR_LOGIN_DEFS: defs }).okunamayan_diger, 3);
      // Taramanin kendi oturum zinciri (self -> 700 -> 701 -> 1): 701 okunamasa da uygulama kullanimi degil.
      fs.mkdirSync(path.join(proc, '700'));
      fs.writeFileSync(
        path.join(proc, '700', 'status'),
        'Name:\tpython3\nPPid:\t701\nUid:\t1001\t1001\t1001\t1001\n'
      );
      fs.symlinkSync('700', path.join(proc, 'self'));
      pidKur(701, 1001, 1);
      const z = kul();
      assert.deepEqual(
        [z.okunamayan, z.okunamayan_diger],
        [6, 2],
        'taramanin kendi sshd / kabuk zinciri engel sayildi'
      );
    } finally {
      for (const f of kilitli) {
        fs.chmodSync(f, 0o755);
      }
    }
  }
);
