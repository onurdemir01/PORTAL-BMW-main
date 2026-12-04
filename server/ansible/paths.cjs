// server/ansible/paths.cjs — AWX'e kopyalanan playbook agacinin TEK adres kaynagi.
//
// NEDEN VAR: bu agacin yollari onceden en az 10 dosyaya dagilmisti (testler,
// preflight, dokumanlar). Bir playbook tasindiginda hepsinin ayni anda
// guncellenmesi gerekiyordu; biri unutulunca test "dosya yok" diye degil,
// SESSIZCE "kontrol edilecek dosya yok" diye yesil kaliyordu.
//
// AGAC AWX REPOSUNUN AYNASIDIR. `server/ansible/playbooks/bmw_portal/` klasoru, AWX
// projesindeki `bmw_portal/` ile BIREBIR AYNI yapidadir — klasor oldugu gibi
// kopyalanabilir. Bu, kozmetik bir tercih degil:
//
//   Playbook'lar kimlik dosyasini `playbook_dir`e GORELI arar
//   (`../../../bmw_openshift_jobs/global_variables/credentials.yaml` gibi).
//   Iki repoda derinlik AYNI olmazsa, burada gecen bir test AWX'te patlayabilir —
//   nitekim uretimde tam olarak bu oldu (AWX #3296360): playbook `logx/ocp/`
//   altina (uc seviye) tasinmisti ama yolu iki seviye varsayiyordu, kimlik
//   dosyasi bulunamadi, parola BOS kaldi ve ekran yaniltici bir kubeconfig
//   hatasi gosterdi.
//
// YENI PLAYBOOK EKLERKEN: once AWX'teki yerini ogren, sonra buraya ayni yolla
// ekle. `playbook-tree.test.js` bu listeyi agacin gercegiyle karsilastirir.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ANSIBLE_DIR = __dirname;

/** AWX'e kopyalanan agacin koku. Bu klasorun ICERIGI `bmw_portal/` olur. */
const AWX_TREE = path.join(ANSIBLE_DIR, 'playbooks', 'bmw_portal');

/**
 * AWX'e KOPYALANMAYAN, yalnizca portal/AI tanilama icin duran playbook'lar.
 * Bunlar bilerek duz bir klasorde durur: AWX projesinde karsiliklari YOK.
 */
const LOCAL_PLAYBOOKS = path.join(ANSIBLE_DIR, 'playbooks');

/**
 * Modul -> AWX agacindaki yol (AWX_TREE'ye goreli).
 * Anahtarlar portalin ic adlari, degerler AWX'teki GERCEK dosya adlaridir.
 * Ikisi her yerde ayni degil: telnet portal tarafinda `ocp_telnet_control`
 * diye anilir ama AWX'te `telnet_openshift/telnet_openshift.yaml`dir.
 */
const PLAYBOOKS = {
  logxLegacyDiscovery: 'logx/legacy/logx_legacy_discovery.yml',
  logxLegacyTransfer: 'logx/legacy/logx_legacy_transfer.yml',
  logxOcpAppDiscovery: 'logx/ocp/logx_ocp_app_discovery.yml',
  logxOcpDiscoverFetch: 'logx/ocp/logx_ocp_discover_fetch.yml',
  logxOcpNamespaceDiscovery: 'logx/ocp/logx_ocp_namespace_discovery.yml',
  opsxLegacyDump: 'opsx_legacy_dump/opsx_legacy_dump.yml',
  opsxLegacyJvmDiscover: 'opsx_legacy_dump/opsx_legacy_jvm_discover.yml',
  opsxOpenshiftDump: 'opsx_openshift_dump/opsx_openshift_dump.yaml',
  opsxOpenshiftPods: 'opsx_openshift_dump/opsx_openshift_pods.yaml',
  opsxOpenshiftPodDelete: 'opsx_openshift_pod_delete/opsx_openshift_pod_delete.yaml',
  // OpsX WAS (2026-10-02): salt okunur kesif + tek host/tek JVM restart/stop/start.
  // AWX'e limit GITMEZ; hedef target_host(s) extra_var'i + add_host ile kurulur.
  opsxWasDiscover: 'opsx_was/opsx_was_discover.yml',
  opsxWasOperation: 'opsx_was/opsx_was_operation.yml',
  // Nginx Hub (2026-09-19): dokum (salt okunur) + tek dosya push
  nginxConsoleFetch: 'nginx_console/nginx_console_fetch.yml',
  nginxConsolePush: 'nginx_console/nginx_console_push.yml',
  // Nginx Hub Yuk Testi (k6): tek playbook, uc kip (yuk_islem on_kontrol|kosu|durdur).
  // AWX'e limit GITMEZ; hedef ve yuk makinesi extra_var + add_host ile. Ayna Ansible deposuyla
  // BAYT BAYT ayni (nginx-loadtest-ayna.test.js).
  nginxLoadtest: 'nginx_loadtest/nginx_loadtest.yml',
  telnetOpenshift: 'telnet_openshift/telnet_openshift.yaml',
  // Server Hub > Uygulama Envanteri (2026-11-04): /vhosting + /vhosting8 EAR/WAR, SALT OKUNUR.
  // Hedefe tek `raw` (python3 -B - + heredoc); sonuc ORLABT02 uzerinden /sw'ye. AWX'e limit GITMEZ.
  earEnvanter: 'ear_envanter/ear_envanter.yml',
  // Application Hub (2026-11-08): OpenShift canli okuma (bastion, salt okunur). Iki seviye derinlik.
  appHubOcp: 'app_hub/app_hub_ocp.yml',
  // Application Hub (2026-11-18): saatlik filo taramasi (bastion, salt okunur; sonuc /sw'ye). Iki seviye derinlik.
  appHubFleet: 'app_hub/app_hub_fleet.yml',
  // Intranet SPA paket kurulumu (2026-11-23; Portal tarafi nginx-console/spa-paket-kurulum.cjs): Artifactory paketi +
  // route /config'ten application.json -> PROD intranet Nginx (ilk kurulum; mevcut HYSUXSCRIPTS betikleri; bastion
  // yok). AWX'e limit GITMEZ.
  // Bir seviye derinlik.
  spaPackageInstall: 'spa_package_install/spa_package_install.yml'
};

/** ScaleX AWX paketi — klasor olarak kopyalanir (tek dosya degil). */
const SCALEX_PKG = path.join(AWX_TREE, 'scalex');
const SCALEX_APP = path.join(SCALEX_PKG, 'scalex_app');

/**
 * Her playbook'un AWX agacindaki DERINLIGI (bmw_portal'a goreli klasor sayisi).
 * `credentials.yaml` aramasi bu derinlige gore cozulur; degistirmeden once
 * playbook'un `vars_files` blogundaki aday yollari da gozden gecir.
 */
function depthOf(relPath) {
  return relPath.split('/').length - 1;
}

const abs = (relPath) => path.join(AWX_TREE, relPath);

/**
 * Iki agactaki TUM playbook dosyalari (mutlak yol), OZYINELI.
 *
 * NEDEN OZYINELI: agac duzlestirilmisken testler `readdirSync(playbooks)` ile
 * tarama yapiyordu. Agac `bmw_portal/<modul>/<alt>/` haline gelince o cagri
 * DAHA AZ dosya dondurur ve testler SESSIZCE kucuk bir kumeyi kontrol edip
 * yesil kalirdi — kontrol edilmeyen playbook, kontrol edilen kadar guvenli
 * gorunurdu. Tek toplayici + asagidaki alt sinir bunu engeller.
 */
function allPlaybookFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full);
      } else if (/\.(yml|yaml)$/.test(e.name)) {
        out.push(full);
      }
    }
  };
  for (const root of [LOCAL_PLAYBOOKS, AWX_TREE]) {
    if (fs.existsSync(root)) {
      walk(root);
    }
  }
  return out.sort((a, b) => Number(a > b) - Number(a < b));
}

/**
 * AWX'e kopyalanan playbook'larin SURUM DAMGALARI (bkz. scripts/playbook-rev.cjs).
 *
 * Portal, AWX job'inin yayinladigi `logx_playbook_revision` degerini buradakiyle
 * karsilastirir; uyusmuyorsa (ya da HIC gelmiyorsa) AWX'teki kopya bayattir.
 * Dosya yoksa harita BOS kalir — karsilastirma yapilmaz, yanlis suclama olmaz.
 */
let REVISIONS = {};
try {
  REVISIONS = require('./playbook-revisions.json');
} catch {
  /* damga dosyasi yoksa surum kontrolu sessizce devre disi kalir */
}

/**
 * AWX'in bildirdigi playbook yolundan beklenen damgayi cozer.
 *
 * AWX yolu proje kokune goredir (`bmw_portal/logx/ocp/x.yml`), manifest anahtarlari
 * ise `bmw_portal/`ye goredir (`logx/ocp/x.yml`) — SONEK eslesmesi kullanilir.
 * Bilinmeyen playbook icin `null` doner: susmak, yanlis suclamaktan iyidir.
 */
function expectedRevisionFor(awxPlaybookPath) {
  const p = String(awxPlaybookPath || '')
    .replaceAll('\\', '/')
    .trim();
  if (!p) {
    return null;
  }
  for (const [rel, info] of Object.entries(REVISIONS)) {
    if (p === rel || p.endsWith('/' + rel)) {
      return info.revision || null;
    }
  }
  return null;
}

// Toplam playbook sayisinin ALT SINIRI. Bir toplayici yanlis dizine bakmaya
// baslarsa test "kontrol edilecek sey yok" diye yesil kalmasin.
const MIN_PLAYBOOK_COUNT = 25;

module.exports = {
  ANSIBLE_DIR,
  AWX_TREE,
  LOCAL_PLAYBOOKS,
  PLAYBOOKS,
  SCALEX_PKG,
  SCALEX_APP,
  depthOf,
  abs,
  /** AWX agacindaki tum playbook'larin MUTLAK yollari. */
  allAwxPlaybooks: () => Object.values(PLAYBOOKS).map(abs),
  allPlaybookFiles,
  REVISIONS,
  expectedRevisionFor,
  MIN_PLAYBOOK_COUNT
};
