// server/ansible/__tests__/ocp-gercek-kosum.test.js - OpenShift ve ag tanilama playbook'lari GERCEK ansible-playbook ile
// (duzenek: fixtures/ansible-kosum.cjs). Kimlik dosyasindaki deger calisma aninda uretilir; `oc`, `telnet`, `getent`
// sahte betiklerdir.
//   OG1 is olaylari yalniz isin sonucunu tasir, baglanti bilgisini tasimaz; yayinlanan sonuc yerindedir; oturum
//       dosyasi (KUBECONFIG) rastgele adli 0700 dizindedir ve is bitince kalmaz; giris reddedilse ya da giris
//       komutu olse de boyledir, sonrasinda listeleme denenmez. Parola `oc login`e STDIN'den ulasir: hicbir komutun
//       argumaninda ve surec listesinde yer almaz; arka plan islerinin sonuc dosyalari bastion'da kalmaz
//   OG2 telnet: hedef ve port tek arguman; giris reddinde sebep gorunur; gecici pod her durumda silinir; baglanti
//       bilgisi eksikse hicbir komut calismaz, eksik olan sonucta yazar. Cozulemeyen hedef adi, imajda olmayan komut
//       ve kaybolan pod "kapali port" degildir; portal her birini kendi sebebiyle gosterir
//   OG3 pod durumu: namespace ve etiket secici tek arguman; secici namespace bosken de uygulanir; sorunlu pod secilir,
//       liste okunamadiysa "yok" denmez, sebep yazar
//   OG4 ag baglantisi: hedef ve port tek arguman; acik ve kapali port ayirt edilir
//   OG5 calisma dizini: gunluk ve dump dosyalari rastgele adli 0700 dizinde toplanir, arsive girer, dizin silinir
//   OG6 bastion'a ulasilamadiysa sebep sonuca yazilir, hicbir hedef sonuctan dusmez
//   OG7 uygulama kesfi: bos namespace "ok" + bos listedir; okunamayan namespace sebebiyle "error"dur, tek tip
//       okunamadiysa digerlerinin satirlari kalir; portal bunlari ayni ayirimla okur
//   OG8 LogX: her cluster'a bir kez girilir, hedefler oturumu paylasir; girilemeyen cluster'in hedefleri sebebiyle
//       "error"dur, otekiler okunur; yarida kalmis isten kalan eski oturum dizini silinir
// Ansible yoksa gerekceli atlanir.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const { PLAYBOOKS } = require('../paths.cjs');
const { explainTelnetRow } = require('../../telnet/index.cjs');
const { parseAppDiscoveryResult } = require('../../logx/v2/ocp-app-parse.cjs');
const {
  HAS_ANSIBLE,
  ATLA,
  isNo,
  duzenekKur,
  ozelVeSilinmis,
  argumanlar,
  sonuclar,
  mesaj
} = require('./fixtures/ansible-kosum.cjs');

const DEGER = sahteSir('Kume');
const POD = 'ornek-app-7c9f6b8d4b-x2kq8';
const UYARI = 'Warning: apps.openshift.io/v1 DeploymentConfig is deprecated';
const YETKISIZ = 'Error from server (Forbidden): routes.route.openshift.io is forbidden';
const SORUNLU = 'a ImagePullBackOff b ErrImagePull c OOMKilled d Evicted e Pending f Unknown';
const BETIKLER = {
  oc: `
[ "$SAHTE_LISTE" != yetkisiz ] || case "$*" in
  whoami|version|*"get pods"*) echo "${YETKISIZ}" >&2; exit 1 ;;
esac
case "$*" in
  *login*) IFS= read -r girdi
    yaz oc-girdi "$KUBECONFIG" - "$girdi"
    : > "$KUBECONFIG"; [ "$SAHTE_GIRIS" != olum ] || kill -9 $$
    case "$SAHTE_GIRIS $*" in "red "*|"ilki "*//ornek.invalid:*) echo "error: Unauthorized" >&2; exit 1 ;; esac ;;
  "exec "*telnet*)
    [ "$SAHTE_LISTE" != podsuz ] || { echo 'Error from server (NotFound): pods "x" not found' >&2; exit 1; }
    while [ "$1" != "--" ]; do shift; done; shift; exec "$@" ;;
  "exec "*Thread.print*) echo "Full thread dump" ;;
  *"get projects"*) echo "project.project.openshift.io/ornek-ns" ;;
  *"get pods"*"--output=name"*) echo "pod/${POD}" ;;
  *"get pods"*) echo "${POD} 1/1 Running 0 1d"
    [ "$SAHTE_LISTE" != sorunlu ] || printf '%s 0/1 %s 0 1d\\n' ${SORUNLU} ;;
  *"get pod "*) echo "pod/${POD}" ;;
  *get*) [ "$SAHTE_LISTE" != olum ] || kill -9 $$
    echo "${UYARI}" >&2
    [ "$SAHTE_LISTE" != bos ] || exit 0
    [ "$SAHTE_LISTE" = yetkisiz ] || echo "Deployment|ornek-app|1|img||ornek-app|2026-01-01T00:00:00Z"
    [ "$SAHTE_LISTE" = tam ] || { echo "${YETKISIZ}" >&2; exit 1; } ;;
  *logs*) echo "ornek gunluk satiri" ;;
esac`,
  telnet: `
case "$SAHTE_LISTE" in
  adsiz) echo "telnet: bad address '$1'" >&2; exit 1 ;;
  adsiz2) echo "telnet: could not resolve $1: Name or service not found" >&2; exit 1 ;;
  komutsuz) echo "sh: telnet: not found" >&2; exit 127 ;;
  ret) echo "telnet: can't connect to remote host: Connection refused" >&2; exit 1 ;;
esac
echo Connected`,
  getent: 'echo 127.0.0.1',
  timeout: '[ "$1" = -k ] && shift 2; shift; exec "$@"'
};

const KUME = {
  env: 'test',
  tenant: 'ornek',
  cluster_name: 'c1',
  terminal_host: 'bastion1',
  api_url: 'https://ornek.invalid:6443',
  credential_key: 'ornek_anahtar',
  username: 'ornek-kul',
  namespaces: ['ornek-ns']
};
// Dosya adina donusurken temizlenmesi gereken kume adi.
const EGRI_KUME = { ocp_clusters: [{ ...KUME, cluster_name: 'c/1 a' }] };
const KAPALI = {
  terminal_host: 'kapali',
  terminal_hosts: ['kapali'],
  ocp_clusters: [{ ...KUME, terminal_host: 'kapali' }]
};
const HEDEF = [{ cluster_name: 'c1', namespace: 'ornek-ns', pod: POD }];
const TELNET = {
  ...EGRI_KUME,
  namespaces: ['ornek-ns'],
  target_host: 'ornek.invalid ek',
  target_port: '443 ek'
};
const DUMP = { ocp_pod_targets: HEDEF, choose: 'cpu', dump_count: 1, dump_interval: 0 };
const LOGLAR = {
  logx_targets: [{ namespace: 'ornek-ns', app_name: 'ornek-app' }],
  archive_id: 'a1b2c3'
};
// Ilk kumeye girilemez (SAHTE_GIRIS=ilki), otekine girilir; her kumede iki hedef vardir.
const IKI_NS = ['ornek-ns', 'ornek-ns2'];
const IKI_KUME = {
  ocp_clusters: [
    { ...KUME, namespaces: IKI_NS },
    { ...KUME, cluster_name: 'c2', api_url: 'https://ornek2.invalid:6443', namespaces: IKI_NS }
  ]
};
const IKI_HEDEF = IKI_NS.map((namespace) => ({ namespace, app_name: 'ornek-app' }));
const awx = (anahtar) => path.join('bmw_portal', PLAYBOOKS[anahtar]);
const POD_DURUMU = 'ocp_pod_status.yml';
const AG = 'network_connectivity_check.yml';

const KESIF = {
  playbook: awx('logxOcpAppDiscovery'),
  ev: { ocp_scan_targets: [{ cluster_name: 'c1', namespace: 'ornek-ns' }] },
  yayin: 'logx_result'
};

// `giris` ve `liste` sahte `oc`nin davranisidir (olum: surec SIGKILL ile olur). OG1 senaryolari ayrica `yayin`
// (set_stats adi), `beklenen` ([genel sonuc, ilk hedefin durumu]) ve basarisiz biten iste `kod` tasir.
const SENARYOLAR = {
  telnet: {
    playbook: awx('telnetOpenshift'),
    ev: TELNET,
    yayin: 'telnet_result',
    beklenen: ['open', 'open']
  },
  telnetRed: {
    playbook: awx('telnetOpenshift'),
    ev: TELNET,
    giris: 'red',
    yayin: 'telnet_result',
    beklenen: ['error', 'error'],
    kod: 2
  },
  ...Object.fromEntries(
    ['adsiz', 'adsiz2', 'komutsuz', 'podsuz', 'ret'].map((liste) => [
      `telnet-${liste}`,
      {
        playbook: awx('telnetOpenshift'),
        ev: TELNET,
        liste,
        yayin: 'telnet_result',
        ...(liste === 'ret'
          ? { beklenen: ['closed', 'closed'] }
          : { beklenen: ['error', 'error'], kod: 2 })
      }
    ])
  ),
  telnetEksik: {
    playbook: awx('telnetOpenshift'),
    ev: { ...TELNET, ocp_clusters: [{ ...KUME, credential_key: 'olmayan_anahtar' }] }
  },
  telnetKapali: { playbook: awx('telnetOpenshift'), ev: { ...TELNET, ...KAPALI } },
  podlar: {
    playbook: awx('opsxOpenshiftPods'),
    ev: { namespaces: ['ornek-ns'] },
    yayin: 'opsx_pods_result',
    beklenen: ['ok', true]
  },
  podlarOlum: {
    playbook: awx('opsxOpenshiftPods'),
    ev: { namespaces: ['ornek-ns'] },
    giris: 'olum',
    yayin: 'opsx_pods_result',
    beklenen: ['failed', false],
    kod: 2
  },
  dump: {
    playbook: awx('opsxOpenshiftDump'),
    ev: DUMP,
    yayin: 'opsx_dump_result',
    beklenen: ['ok', true]
  },
  dumpRed: {
    playbook: awx('opsxOpenshiftDump'),
    ev: DUMP,
    giris: 'red',
    yayin: 'opsx_dump_result',
    beklenen: ['failed', false],
    kod: 2
  },
  dumpOlum: {
    playbook: awx('opsxOpenshiftDump'),
    ev: DUMP,
    giris: 'olum',
    yayin: 'opsx_dump_result',
    beklenen: ['failed', false],
    kod: 2
  },
  dumpKapali: { playbook: awx('opsxOpenshiftDump'), ev: { ...DUMP, ...KAPALI } },
  podSil: {
    playbook: awx('opsxOpenshiftPodDelete'),
    ev: { ocp_pod_targets: HEDEF, pod_delete_consent: true },
    yayin: 'opsx_pod_delete_result',
    beklenen: ['ok', true]
  },
  namespaceler: {
    playbook: awx('logxOcpNamespaceDiscovery'),
    ev: {},
    yayin: 'logx_result',
    beklenen: ['success', undefined]
  },
  uygulamalar: { ...KESIF, beklenen: ['success', undefined] },
  uygulamalarBos: { ...KESIF, liste: 'bos', beklenen: ['success', undefined] },
  uygulamalarKismi: { ...KESIF, liste: 'kismi', beklenen: ['success', undefined] },
  uygulamalarYetkisiz: { ...KESIF, liste: 'yetkisiz', beklenen: ['failed', undefined] },
  uygulamalarOlum: { ...KESIF, liste: 'olum', beklenen: ['failed', undefined] },
  namespacelerOlum: { playbook: awx('logxOcpNamespaceDiscovery'), ev: {}, giris: 'olum' },
  ikiKumeNamespaceler: { playbook: awx('logxOcpNamespaceDiscovery'), ev: IKI_KUME, giris: 'ilki' },
  ikiKumeUygulamalar: { playbook: KESIF.playbook, ev: IKI_KUME, giris: 'ilki' },
  ikiKumeLoglar: {
    playbook: awx('logxOcpDiscoverFetch'),
    ev: { ...IKI_KUME, ...LOGLAR, logx_targets: IKI_HEDEF },
    giris: 'ilki'
  },
  loglar: {
    playbook: awx('logxOcpDiscoverFetch'),
    ev: LOGLAR,
    yayin: 'logx_result',
    beklenen: ['success', undefined]
  },
  loglarRed: { playbook: awx('logxOcpDiscoverFetch'), ev: LOGLAR, giris: 'red' },
  appHub: {
    playbook: awx('appHubOcp'),
    ev: { app_hub_targets: [{ cluster: 'c1', namespace: 'ornek-ns' }], app_hub_app: 'ornek-app' },
    yayin: 'app_hub_ocp_result',
    beklenen: ['ok', true]
  },
  podDurumu: {
    playbook: POD_DURUMU,
    ev: { namespace: 'ornek ns', label_selector: 'env in (a, b),!eski' }
  },
  podDurumuTumu: { playbook: POD_DURUMU, ev: { label_selector: 'app=x' }, liste: 'sorunlu' },
  podDurumuYetkisiz: { playbook: POD_DURUMU, ev: { namespace: 'ornek-ns' }, liste: 'yetkisiz' },
  agAcik: { playbook: AG, ev: { target_hosts: 'localhost', dest_host: '127.0.0.1' } },
  agKapali: {
    playbook: AG,
    ev: { target_hosts: 'localhost', dest_host: '127.0.0.1 ek', dest_port: '1;echo ek' }
  }
};

const [ESKI_OTURUM, SUREN_OTURUM] = ['eski', 'suren'].map(
  (ad) => `/tmp/logx-oturum.${ad}-${process.pid}`
);

let duzenek;
let dinleyen;
let SONUC = {};
let surecte;
const staging = (ad) => path.join(duzenek.kok, `staging-${ad}`);

before(async () => {
  if (!HAS_ANSIBLE) {
    return;
  }
  duzenek = duzenekKur({
    betikler: BETIKLER,
    yerel: ['bastion1'],
    kapali: ['kapali'],
    gizli: DEGER,
    hazirla: (kok) => {
      const kimlik = path.join(kok, 'agac', 'bmw_openshift_jobs', 'global_variables');
      fs.mkdirSync(kimlik, { recursive: true });
      fs.writeFileSync(path.join(kimlik, 'credentials.yaml'), `ornek_anahtar: '${DEGER}'\n`);
    }
  });
  for (const [dizin, saat] of [
    [ESKI_OTURUM, 4],
    [SUREN_OTURUM, 1]
  ]) {
    fs.mkdirSync(dizin);
    const zaman = new Date(Date.now() - saat * 3600e3);
    fs.utimesSync(dizin, zaman, zaman);
  }
  dinleyen = net.createServer((s) => s.end()).listen(0, '127.0.0.1');
  await once(dinleyen, 'listening');
  SENARYOLAR.agAcik.ev.dest_port = dinleyen.address().port;
  const hazir = Object.entries(SENARYOLAR).map(([ad, s]) => {
    fs.mkdirSync(staging(ad));
    const ortak = {
      terminal_host: 'bastion1',
      terminal_hosts: ['bastion1'],
      ocp_clusters: [KUME],
      oc_binary: path.join(duzenek.kok, 'bin', 'oc'),
      staging_dir: staging(ad),
      fallback_dir: path.join(staging(ad), 'yedek')
    };
    const ortam = { SAHTE_GIRIS: s.giris || 'ok', SAHTE_LISTE: s.liste || 'tam' };
    return [ad, { playbook: s.playbook, ev: { ...ortak, ...s.ev }, ortam }];
  });
  ({ sonuc: SONUC, surecte } = await duzenek.hepsiniOynat(Object.fromEntries(hazir)));
});

after(() => {
  dinleyen?.close();
  fs.rmSync(ESKI_OTURUM, { recursive: true, force: true });
  fs.rmSync(SUREN_OTURUM, { recursive: true, force: true });
  // Yalniz kirmizi kosuda: silinmeyen oturum dizini geride kalmasin.
  for (const { oturum } of Object.values(SONUC).flatMap((r) => r.cagrilar)) {
    if (fs.existsSync(oturum) && /\/(logx|opsx|telnet|app-hub)-[^/]+\/[^/]+$/.test(oturum)) {
      fs.rmSync(path.dirname(oturum), { recursive: true, force: true });
    }
  }
  duzenek?.kapat();
});

for (const [ad, { giris, yayin, beklenen, kod = 0 }] of Object.entries(SENARYOLAR)) {
  if (!yayin) {
    continue;
  }
  test(`OG1 ${ad}: olaylar baglanti bilgisi tasimaz, sonuc yayinlanir`, ATLA, () => {
    const r = SONUC[ad];
    assert.equal(r.kod, kod, r.cikti.slice(-2000));
    const { overall_status: genel, targets, results, clusters } = r.yayin[yayin];
    const [ilk, ...fazla] = targets || results || clusters;
    assert.deepEqual([genel, ilk.state ?? ilk.ok], beklenen);
    assert.deepEqual(fazla, [], 'tek hedefin tek sonucu olur');
    if (giris) {
      assert.deepEqual(argumanlar(r, 'oc', 'get'), [], 'giris dustu, listeleme denenmez');
    }
    const oturumAcma = r.cagrilar.find((c) => c.arg.includes('login'));
    assert.deepEqual(
      oturumAcma.arg.filter((a) => /^--(server|username)=/.test(a)),
      [`--server=${KUME.api_url}`, `--username=${KUME.username}`]
    );
    assert.deepEqual(argumanlar(r, 'oc-girdi'), [[DEGER]], 'deger oc login komutuna ulasmadi');
    const komutlar = r.cagrilar.filter((c) => c.betik !== 'oc-girdi');
    assert.ok(!JSON.stringify(komutlar).includes(DEGER), 'deger komut satirinda');
    assert.deepEqual(r.kalan, [], 'arka plan isinin sonuc dosyasi kaldi');
    assert.equal(oturumAcma.izin, 'drwx------', oturumAcma.oturum);
    ozelVeSilinmis(ad, path.dirname(oturumAcma.oturum));
    const tasiyan = r.olaylar.filter((o) => JSON.stringify(o.sonuc).includes(DEGER));
    assert.deepEqual([...new Set(tasiyan.map((o) => o.gorev))], []);
  });
}

test('OG1 baglanti bilgisi hicbir kosuda surec listesinde gorunmez', ATLA, () => {
  assert.equal(surecte, false);
});

test('OG2 telnet: hedef ve port tek arguman, ret sebebi gorunur, gecici pod silinir', ATLA, () => {
  assert.deepEqual(argumanlar(SONUC.telnet, 'telnet'), [['ornek.invalid ek', '443 ek']]);
  assert.match(mesaj(SONUC.telnet, 'Show login outcome'), /^c\/1 a login rc=0/);
  assert.deepEqual(argumanlar(SONUC.telnetRed, 'telnet'), []);
  assert.match(
    mesaj(SONUC.telnetRed, 'Show login outcome'),
    /^c\/1 a login rc=1 \| error: Unauthorized/
  );
  for (const ad of ['telnet', 'telnetRed']) {
    assert.deepEqual(argumanlar(SONUC[ad], 'oc', 'delete'), [
      ['delete', 'pod', `telnet-test-${isNo(ad)}`, '-n', 'ornek-ns', '--ignore-not-found=true']
    ]);
  }
  assert.deepEqual(SONUC.telnetEksik.cagrilar, []);
  const [eksik] = SONUC.telnetEksik.yayin.telnet_result.targets;
  assert.equal(eksik.state, 'error');
  assert.match(eksik.detail, /vault parolası çözülemedi: c1 \|/);
  // Yayinlanan ayrinti, ekrandaki ipucu ve is gunlugundeki satir ayni sonucu anlatir.
  for (const [ad, ayrinti, ipucu, gunluk] of [
    ['adsiz', /^telnet: bad address/, /^hedef adi cozulemedi \(DNS\)/, 'TEST YAPILAMADI'],
    ['adsiz2', /^telnet: could not resolve/, /^hedef adi cozulemedi \(DNS\)/, 'TEST YAPILAMADI'],
    ['komutsuz', /^sh: telnet: not found/, /^test imajinda telnet komutu yok/, 'TEST YAPILAMADI'],
    [
      'podsuz',
      /^Test pod bulunamadi/,
      /^test pod’u ayaga kalkmadi ya da kayboldu/,
      'TEST YAPILAMADI'
    ],
    ['ret', /^telnet: can't connect/, /^baglanti reddedildi$/, 'KAPALI']
  ]) {
    const kosu = SONUC[`telnet-${ad}`];
    const [satir] = kosu.yayin.telnet_result.targets;
    assert.match(satir.detail, ayrinti, ad);
    assert.match(explainTelnetRow(satir), ipucu, ad);
    assert.ok(mesaj(kosu, 'Show telnet outcome').includes(` = ${gunluk} | ${satir.detail}`), ad);
  }
  assert.match(mesaj(SONUC.telnet, 'Show telnet outcome'), / = ACIK \| /);
});

test('OG3 pod durumu: namespace ve etiket secici tek arguman', ATLA, () => {
  assert.deepEqual(argumanlar(SONUC.podDurumu, 'oc', 'get').slice(0, 2), [
    ['get', 'pods', '-n', 'ornek ns', '-l', 'env in (a, b),!eski', '-o', 'wide'],
    ['get', 'pods', '-n', 'ornek ns']
  ]);
  assert.deepEqual(argumanlar(SONUC.podDurumuTumu, 'oc', 'get').slice(0, 2), [
    ['get', 'pods', '--all-namespaces', '-l', 'app=x', '-o', 'wide'],
    ['get', 'pods', '--all-namespaces']
  ]);
});

test('OG3 pod durumu: sorunlu pod secilir; okunamayan liste "sorun yok" sayilmaz', ATLA, () => {
  const sorunlu = (ad) => mesaj(SONUC[ad], "Sorunlu pod'lar");
  assert.equal(sorunlu('podDurumu'), 'Sorunlu pod yok');
  assert.equal(sorunlu('podDurumuTumu'), SORUNLU.replace(/(\w) (\w+)/g, '$1 0/1 $2 0 1d'));
  assert.equal(sorunlu('podDurumuYetkisiz'), `Pod listesi okunamadı: ${YETKISIZ}`);
  for (const adim of [
    'bağlantı durumu',
    'versiyon bilgisi',
    'Pod listesi',
    'Node listesi',
    "operator'lar"
  ]) {
    assert.ok(mesaj(SONUC.podDurumuYetkisiz, adim).includes(YETKISIZ), adim);
  }
});

test('OG4 ag baglantisi: hedef ve port tek arguman, acik ve kapali port', ATLA, () => {
  const { port } = dinleyen.address();
  const acik = `BAŞARILI: 127.0.0.1:${port} açık`;
  const kapali = 'BAŞARISIZ: 127.0.0.1 ek:1;echo ek kapalı/ulaşılamıyor';
  assert.ok(mesaj(SONUC.agAcik, 'Port testi sonucu').endsWith(acik));
  assert.ok(mesaj(SONUC.agKapali, 'Port testi sonucu').endsWith(kapali));
  const hedef = ['127.0.0.1 ek', '1;echo ek'];
  assert.deepEqual(argumanlar(SONUC.agKapali, 'getent').at(-1), ['hosts', hedef[0]]);
  assert.deepEqual(argumanlar(SONUC.agKapali, 'timeout')[0].slice(-2), hedef);
});

for (const [ad, gorev, icerik] of [
  ['loglar', 'Create a private working directory', /ornek gunluk satiri/],
  ['dump', 'Yerel çalışma dizinini oluştur', /Full thread dump/]
]) {
  test(`OG5 ${ad}: calisma dizini ozel, arsiv dolu, dizin silinir`, ATLA, () => {
    const [{ path: dizin, mode }] = sonuclar(SONUC[ad], gorev);
    assert.equal(mode, '0700');
    ozelVeSilinmis(ad, dizin);
    const [arsiv, ...fazla] = fs.readdirSync(staging(ad));
    assert.deepEqual(fazla, []);
    const metin = spawnSync('unzip', ['-p', path.join(staging(ad), arsiv)], { encoding: 'utf8' });
    assert.match(metin.stdout, icerik);
  });
}

test('OG5 loglarRed: log toplanmadiysa calisma dizini kalmaz, sebep sonucta', ATLA, () => {
  const [{ path: dizin }] = sonuclar(SONUC.loglarRed, 'Create a private working directory');
  ozelVeSilinmis('loglarRed', dizin);
  const [kume] = SONUC.loglarRed.yayin.logx_result.clusters;
  assert.equal(kume.status, 'error');
  assert.match(kume.error, /LOGIN_FAILED: error: Unauthorized/);
});

test('OG6 bastion ulasilamadi: sebep sonucta, hicbir hedef dusmez, komut calismaz', ATLA, () => {
  const [telnet] = SONUC.telnetKapali.yayin.telnet_result.targets;
  assert.equal(telnet.state, 'error');
  assert.match(telnet.detail, /Connection refused/);
  const { overall_status: genel, results } = SONUC.dumpKapali.yayin.opsx_dump_result;
  assert.equal(genel, 'failed');
  assert.deepEqual(
    results.map(({ cluster, pod, ok }) => ({ cluster, pod, ok })),
    [{ cluster: 'c1', pod: POD, ok: false }]
  );
  assert.match(results[0].error, /Connection refused/);
  for (const ad of ['telnetKapali', 'dumpKapali']) {
    assert.notEqual(SONUC[ad].kod, 0);
    assert.deepEqual(SONUC[ad].cagrilar, []);
  }
});

test(
  'OG7 uygulama kesfi: bos, yetkisiz ve sebepsiz olum ayirt edilir; kismi sonuc kalir',
  ATLA,
  () => {
    const oku = (ad) => {
      const [{ status, error, objects }] = parseAppDiscoveryResult(
        SONUC[ad].yayin.logx_result
      ).entries;
      return [status, error.replaceAll('\n', ' '), objects.length];
    };
    assert.deepEqual(oku('uygulamalar'), ['ok', '', 1]);
    assert.deepEqual(oku('uygulamalarBos'), ['ok', '', 0]);
    const red = `oc get rc=1: ${UYARI} ${YETKISIZ}`;
    assert.deepEqual(oku('uygulamalarKismi'), ['ok', red, 1]);
    assert.deepEqual(oku('uygulamalarYetkisiz'), ['error', red, 0]);
    assert.deepEqual(oku('uygulamalarOlum'), ['error', 'oc get rc=137:', 0]);
  }
);

test(
  'OG8 LogX: kume basina tek giris; girilemeyen kumenin hedefleri sebebiyle hatali, otekiler okunur',
  ATLA,
  () => {
    for (const [ad, hedefSayisi] of [
      ['ikiKumeNamespaceler', 1],
      ['ikiKumeUygulamalar', 2],
      ['ikiKumeLoglar', 2]
    ]) {
      const { overall_status: genel, clusters, results } = SONUC[ad].yayin.logx_result;
      assert.equal(genel, 'partial', ad);
      const beklenen = [
        ['c1', 'error', 'LOGIN_FAILED: error: Unauthorized'],
        ['c2', 'ok', '']
      ];
      assert.deepEqual(
        (clusters || results).map((h) => [h.cluster_name, h.status, h.error]),
        beklenen.flatMap((h) => Array(hedefSayisi).fill(h)),
        ad
      );
      assert.equal(argumanlar(SONUC[ad], 'oc', 'login').length, 2, `${ad}: kume basina tek giris`);
    }
    const [olum] = SONUC.namespacelerOlum.yayin.logx_result.clusters;
    assert.match(olum.error, /^LOGIN_FAILED: oc login rc=137 /);
  }
);

test('OG8 LogX: yarida kalan isin oturum dizini silinir, suren isinki kalir', ATLA, () => {
  assert.deepEqual([fs.existsSync(ESKI_OTURUM), fs.existsSync(SUREN_OTURUM)], [false, true]);
});
