// server/opsx/jvm-kapisi.cjs - OpsX JBoss: hangi JVM'e dokunulabilir (2026-12-22).
//
// uygulamaKapisi (katalog-uclari.cjs) SECILEN uygulamaya bakar; JVM adi ve PID ise istek govdesinde gelir. Acik
// bir uygulama secilip ayni sunucudaki BASKA bir uygulamanin JVM'i yazilabilirdi. Kesif de ada gore arar,
// baska uygulamalarin JVM'lerini getirebilir. Kural:
//   JVM adi  : kapali bir uygulamaya aitse islem 403; kesif listesinde yer almaz, sayisi soylenir.
//   dump PID : yalniz bu kullanicinin BU uygulama icin actigi JVM kesfinin sonucundan (heap dump bellek
//              icerigidir; sunucudaki rastgele bir surecten alinamaz).
'use strict';

const katalog = require('./katalog-uclari.cjs');

const KESIF_PLATFORMU = 'legacy-jvm-discover';

const ret = (status, message) => Object.assign(new Error(message), { status });
const buyuk = (v) =>
  String(v ?? '')
    .trim()
    .toUpperCase();
const jvmAnahtari = (host, j) => `${buyuk(host)}:${buyuk(j?.pid)}:${buyuk(j?.jbossMajor)}`;

/** Surecin JBoss sunucu adi: ".../java -D[Server:KART-T] -Xms..." -> "KART-T"; yoksa ''. */
function surecJvmAdi(cmd) {
  return /-D\[Server:([^\]]+)\]/.exec(String(cmd || ''))?.[1] || '';
}

const kapaliBulucu = (adlar, user) =>
  katalog.kisitSorgusu(() =>
    require('../logx/v2/legacy-kisit.cjs').kapaliAdBulucu(adlar, user || {})
  );

/** Istekteki JVM adlari: biri kapali bir uygulamaya aitse o uygulamanin reddi (403, kim izinli). */
async function jvmAdiKapisi(adlar, user) {
  const kapali = await kapaliBulucu(adlar, user);
  for (const uygulama of new Set(adlar.map(kapali).filter(Boolean))) {
    await katalog.uygulamaKapisi(uygulama, user);
  }
}

/** Kesif listesi, kapali uygulamalarin JVM'leri olmadan; `adi(jvm)` JVM adini verir. */
async function gorunenJvmler(jvmler, adi, user) {
  const kapali = await kapaliBulucu(jvmler.map(adi), user);
  const gorunen = jvmler.filter((j) => !kapali(adi(j)));
  const gizli = jvmler.length - gorunen.length;
  return {
    gorunen,
    uyarilar: gizli ? [`${gizli} JVM size kapalı bir uygulamaya ait olduğu için listelenmedi.`] : []
  };
}

const surecler = (jvmler, user) => gorunenJvmler(jvmler, (j) => surecJvmAdi(j?.cmd), user);

function kayitParametreleri(kayit) {
  try {
    return JSON.parse(kayit?.params || '{}') || {};
  } catch {
    return {};
  }
}

/**
 * Dump istegindeki her (host, pid, surum) kullanicinin JVM kesfinde OLMALI. `sonucOku(artifacts)`: kesif
 * playbook'unun sonucu (extractOpsxJvmResult). Kesif satiri okunamadiysa (gecmis yazilamadi) sahiplik
 * bellekten dogrulanir ve uygulama eslesmesi aranmaz: kesif acilirken uygulama kapisindan zaten gecti.
 */
async function dumpPidKapisi({ kesif, application, pidMap, user, sonucOku }) {
  const serverId = Number(kesif?.serverId);
  const jobId = Number(kesif?.jobId);
  if (!Number.isInteger(serverId) || !Number.isInteger(jobId) || jobId <= 0) {
    throw ret(400, 'JVM keşfi belirtilmedi — sayfayı yenileyip JVM listesini yeniden alın.');
  }
  const erisim = await require('../ansible/is-sahipligi.cjs').isErisimi(
    require('../db/index.cjs'),
    { serverId, jobId, user }
  );
  if (!erisim.ok) {
    throw ret(erisim.status, erisim.message);
  }
  if (erisim.kayit) {
    const p = kayitParametreleri(erisim.kayit);
    if (p.platform !== KESIF_PLATFORMU || buyuk(p.application) !== buyuk(application)) {
      throw ret(
        409,
        'Seçim bu uygulamanın JVM keşfine ait değil — listeyi yenileyip yeniden seçin.'
      );
    }
  }
  const { artifacts } = await require('../ansible/runner.cjs').getJobStatusOnServer(
    serverId,
    jobId
  );
  const { gorunen } = await surecler(sonucOku(artifacts)?.results || [], user);
  const kesfedilen = new Set(gorunen.map((j) => jvmAnahtari(j.host, j)));
  const yabanci = Object.entries(pidMap).flatMap(([host, secilen]) =>
    secilen.filter((j) => !kesfedilen.has(jvmAnahtari(host, j))).map((j) => `${host} PID ${j.pid}`)
  );
  if (yabanci.length) {
    throw ret(
      409,
      `JVM keşfinde olmayan seçim: ${yabanci.join(', ')}. Listeyi yenileyip yeniden seçin.`
    );
  }
}

module.exports = { KESIF_PLATFORMU, jvmAdiKapisi, gorunenJvmler, surecler, dumpPidKapisi };
