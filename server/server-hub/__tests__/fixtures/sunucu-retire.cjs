// server/server-hub/__tests__/fixtures/sunucu-retire.cjs - SUNUCU_RETIRE_ADAYI fiksturleri (2026-11-28).
// Kullanan: __tests__/sunucu-retire.test.js (SR1-SR3) ve __tests__/ui-v2.test.js (EK-6.13 DAVRANIS capraz
// denetimi). Tam kanitli iki dunya: 3 katman (JBoss 7 makinesi + IHS makinesi) ve 2 katman (ayni makinede).
'use strict';

const BUGUN = '2026-11-28';
const NOW = Date.parse(`${BUGUN}T10:00:00Z`);
// Uydurma adlar: 3 katman (5. harf A -> W) ve 2 katman (ayni makinede IHS + JBoss 7).
const APP = 'TSJBAP01';
const WEB = 'TSJBWP01';
const IKI = 'TSKBAP01';

const H = (host, products, ek = {}) => ({
  host,
  scan_date: BUGUN,
  products,
  wall_s: 1,
  cpu_s: 0.1,
  note: '',
  scan_ver: '2.6',
  rec_counts: '',
  scan_errors: '',
  proc_visibility: 'FULL',
  sock_visibility: 'PID',
  loaded_at: `${BUGUN}T06:00:00Z`,
  ...ek,
});
const W = (host, product = 'IHS', ek = {}) => ({
  host,
  product,
  running: 1,
  syntax: 'OK',
  detail: 'vhost',
  check_class: 'OK',
  syntax_verification: 'VERIFIED',
  run_as: 'www',
  check_rc: 0,
  vhost_trust: 'FULL',
  running_src: 'PS',
  ...ek,
});
const V = (host, server_name, ek = {}) => ({
  host,
  product: 'IHS',
  listen: '10.0.0.1:443',
  server_name,
  aliases: '',
  access_log: `/l/${server_name}`,
  proxy_targets: '',
  req_24h: 0,
  req_7d: 0,
  hc_24h: 3,
  shared: 0,
  sampled: 0,
  conf_file: `/c/${server_name}.conf`,
  traffic_state: 'NO_RECENT_TRAFFIC',
  traffic_reason: 'OK',
  cover_from_epoch: 1,
  last_req_epoch: null,
  last_line_epoch: null,
  log_read_as: 'www',
  repeat_7d: 0,
  repeat_uris: '',
  ...ek,
});
const J = (host, jvm, ek = {}) => ({
  host,
  gen: 7,
  jvm,
  grp: 'g',
  running: 0,
  auto_start: 'false',
  server_state: 'stopped',
  ports: '',
  running_src: 'PS_ABSENT',
  cfg_src: 'CLI_WILDCARD',
  ...ek,
});
/** JBoss kurulum satiri (CLI OK); domain kapaliysa cli SKIP + 'host controller calismiyor'. */
const B = (host, ek = {}) => ({
  host,
  gen: 7,
  host_name: 'master',
  host_state: 'running',
  cli: 'OK',
  note: '',
  ...ek,
});
/** IP satiri (www fazi check_ips); birincil satir yoksa IP envanteri olculmemis sayilir. */
const IP = (host, ip, ek = {}) => ({
  host,
  ip,
  iface: 'eth0',
  primary: 1,
  is_primary: 1,
  used_by: 'vhost',
  ...ek,
});
const taranma = (gunOnce = 0) =>
  new Date(Date.parse(`${BUGUN}T06:00:00Z`) - gunOnce * 86400000).toISOString();
const U7 = (ad, jvm, ek = {}) => ({
  kok: '/vhosting',
  jboss: '7',
  ad,
  durum: 'TAM',
  warSayisi: 1,
  xml: { durum: 'VAR', jvmler: [{ ad: jvm, auto_start: false }] },
  ...ek,
});
const earHost = (host, uygulamalar, gunOnce = 0) => ({
  host,
  kosuId: 3,
  taranma: taranma(gunOnce),
  durum: 'TAM',
  kokGirdileri: null,
  uygulamalar,
});

/** 3 katman: APP'te iki durmus JVM, WEB'teki iki bos vhost'a Web-App ile esli. */
const ucKatman = () => ({
  hosts: [H(APP, 'JBOSS7'), H(WEB, 'IHS')],
  init: [],
  jboss: [B(APP)],
  jvms: [J(APP, 'oldapp'), J(APP, 'oldcrm')],
  web: [W(WEB)],
  vhosts: [V(WEB, 'oldapp.test.local'), V(WEB, 'oldcrm.test.local')],
  ips: [IP(APP, '10.0.0.2'), IP(WEB, '10.0.0.1')],
  sshd: [],
  ear: {
    okunamadi: false,
    hostlar: [earHost(APP, [U7('OLDAPP.ear', 'oldapp'), U7('OLDCRM.ear', 'oldcrm')])],
  },
});
/** 2 katman: IKI'de IHS vhost'u localhost:8180 ile ayni makinedeki durmus JVM'e proxy eder. */
const ikiKatman = () => ({
  hosts: [H(IKI, 'IHS JBOSS7')],
  init: [],
  jboss: [B(IKI)],
  jvms: [J(IKI, 'billing', { cfg_ports: '8180', cfg_ports_src: 'CLI' })],
  web: [W(IKI)],
  vhosts: [V(IKI, 'billing.test.local', { proxy_targets: 'localhost:8180' })],
  ips: [IP(IKI, '10.0.0.1')],
  sshd: [],
  ear: { okunamadi: false, hostlar: [earHost(IKI, [U7('BILLING.ear', 'billing')])] },
});

module.exports = { BUGUN, NOW, APP, WEB, IKI, H, W, V, J, B, IP, U7, earHost, ucKatman, ikiKatman };
