// server/ai-analyst/hedef-kurali.cjs - AI aracinin AWX'e gonderdigi hedefin kurallari.
//
// Degerler LLM'den gelir: sunucu adi AWX'e `limit` olarak gider ("all" ya da bir grup adi butun
// filo demektir), yol ve filtre playbook'a gider. Bu yuzden sunucu envanterde BIREBIR bulunur ve
// AWX'e envanterdeki yazimiyla gider; log okumada LogX'in erisim kurallari da uygulanir.
'use strict';

const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// Mutlak yol; bir log dizini (log, logs, log1, logs2...) icinden gecer.
const YOL_RE = /^\/[\w./@:+=,-]{1,511}$/;
const LOG_DIZINI_RE = /\/logs?\d*\//i;
// Kabuk ve sablon karakterleri; duzenli ifade karakterleri (| . * ^ [ ] ( ) \) serbest.
const FILTRE_YASAK_RE = /[`'";&<>\r\n\0]|\$[({]|\{\{|\{%/;
const FILTRE_AZAMI = 200;
const K8S_AD_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
const ETIKET_RE = /^[\w./=!, ()-]{1,253}$/;

const ret = (mesaj) => Object.assign(new Error(mesaj), { status: 400 });

/** Envanterdeki sunucu: { host, envs, apps }. Yoksa hata; envanter okunamazsa da is baslamaz. */
async function sunucuBul(hostname) {
  const ad = String(hostname || '').trim();
  const kayit = HOST_RE.test(ad)
    ? await require('../inventory/index.cjs').getServerForAiTools(ad)
    : null;
  if (!kayit) {
    throw ret('Sunucu envanterde bulunamadı. Tek bir sunucunun tam adını verin.');
  }
  return kayit;
}

/** Log okuma hedefi: sunucu + yol + filtre + LogX erisim kurallari (uygulama ve ortam). */
async function logHedefi({ hostname, logFilePath, grepPattern }, user) {
  const yol = String(logFilePath || '').trim();
  if (!YOL_RE.test(yol) || !LOG_DIZINI_RE.test(yol) || yol.split('/').includes('..')) {
    throw ret('Geçersiz log yolu: bir log dizini (log, logs) altındaki dosyanın tam yolunu verin.');
  }
  const filtre = String(grepPattern || '');
  if (filtre.length > FILTRE_AZAMI || FILTRE_YASAK_RE.test(filtre) || filtre.startsWith('-')) {
    throw ret('Geçersiz filtre: tırnak, noktalı virgül ve kabuk karakterleri kullanılamaz.');
  }
  const kayit = await sunucuBul(hostname);
  // Yol serbest oldugundan sunucudaki HER uygulamanin kurali aranir.
  const kurallar = require('../logx/v2/restrictions.cjs');
  for (const env of kayit.envs) {
    await kurallar.assertEnvAllowed(env, user);
  }
  for (const app of kayit.apps) {
    await kurallar.assertAllowed('legacy_app', app, user);
  }
  return { host: kayit.host, yol, filtre };
}

/** OpenShift girdisi: bos deger serbest, dolu deger Kubernetes ad / etiket biciminde. */
function ocpGirdisi({ namespace, labelSelector }) {
  if (namespace && !K8S_AD_RE.test(namespace)) {
    throw ret('Geçersiz namespace adı.');
  }
  if (labelSelector && !ETIKET_RE.test(labelSelector)) {
    throw ret('Geçersiz label selector.');
  }
}

module.exports = { sunucuBul, logHedefi, ocpGirdisi };
