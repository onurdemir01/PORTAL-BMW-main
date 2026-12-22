// server/logx/v2/ocp-health.cjs — OCP katalogundaki bir cluster satirinin CANLI kontrolu:
//   (1) Baglanti Testi — cluster'in kendi API adresine GET /version
//   (2) Pod Durumu     — `ocp_pod_status` playbook'u, cluster'in jump server'i uzerinden
//
// TEK KATALOG: ocp_cluster_index (Admin > OCP Yapilandirma). Ayri duran eski katalog
// (ansible_ocp_clusters) 2026-12-22'de tumuyle kaldirildi.
'use strict';

const http = require('node:http');
const https = require('node:https');

const db = require('../../db/index.cjs');
const { tlsSecenekleri, tlsHatasiAcikla } = require('../../util/tls-guven.cjs');
const { readResponseLimited } = require('../../util/bounded-read.cjs');
const { ocpGirdisi } = require('../../util/ocp-girdi.cjs');

/** Saglik yoklamasi yanit tavani. Yanittan yalnizca 150 karakter kullaniliyor. */
const HEALTH_MAX_BYTES = 256 * 1024;

// Satiri KATALOGDAN okur (client'in gonderdigi degerlere guvenilmez).
async function getClusterRow(id) {
  const { rows } = await db.query(
    `SELECT TOP 1 id, env, tenant, cluster_name, api_url, token, terminal_host, default_namespace
     FROM ocp_cluster_index WHERE id = $1`,
    [Number(id)]
  );
  return rows[0] || null;
}

// Cluster'in kendi API adresine hafif bir erisilebilirlik testi.
//
// TOKENSIZ CALISIR ve bu BILEREK boyledir: portal katalogunda cluster token'i tutulmasi
// ZORUNLU degil (parola/token portalda tutulmama ilkesi). Token yoksa OCP 401/403 doner —
// bu da "adres ayakta ve TLS el sikismasi tamam" demektir, yani ERISILEBILIR sayilir.
// Sertifika DOGRULANIR (2026-11-12; eskiden kapaliydi ve katalogdaki token dogrulanmamis
// baglantidan gidiyordu). Kurumsal cluster'lar ic CA kullaniyorsa CA sistem paketinde ya da
// OCP_TLS_CA'da olmali (server/util/tls-guven.cjs). Dogrulanamazsa el sikisma biter, token HIC
// gonderilmez ve sonuc cozum yoluyla birlikte "erisilemedi" olur.
function probeApiUrl(apiUrl, token) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL('/version', apiUrl);
    } catch {
      resolve({ ok: false, message: 'Geçersiz API URL.' });
      return;
    }
    const lib = parsed.protocol === 'https:' ? https : http;
    let tlsAlanlari;
    try {
      tlsAlanlari = tlsSecenekleri('ocp', parsed);
    } catch (err) {
      resolve({ ok: false, message: err.message });
      return;
    }
    const request = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname,
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        ...tlsAlanlari,
        timeout: 5000
      },
      (response) => {
        // SINIRLI OKUMA. Bu bir SAGLIK YOKLAMASIDIR: yanittan yalnizca ilk 150
        // karakter kullaniliyor, ama eski hali govdeyi SINIRSIZ tamponluyordu.
        //
        // SINSI NOKTA: yukaridaki `timeout: 5000` bir HAREKETSIZLIK zaman
        // asimidir. Surekli akan bir yanit o sayaci her chunk'ta sifirlar →
        // timeout ASLA tetiklenmez ve tampon sinirsiz buyur. "Timeout var"
        // demek "sinir var" DEMEK DEGILDIR.
        //
        // Yanlis yapilandirilmis ya da bozuk tek bir uc yeterliydi.
        readResponseLimited(response, {
          maxBytes: HEALTH_MAX_BYTES,
          label: 'OCP saglik yoklamasi',
          onAbort: () => request.destroy()
        })
          .then((data) => {
            const code = response.statusCode || 0;
            if (code && code < 400) {
              resolve({ ok: true });
            } else if (code === 401 || code === 403) {
              resolve({
                ok: true,
                message: `Erişilebilir (HTTP ${code} — kimlik doğrulama beklenen davranış, token portalda tutulmaz).`
              });
            } else {
              resolve({ ok: false, message: `HTTP ${code}: ${data.slice(0, 150)}` });
            }
          })
          .catch((err) => resolve({ ok: false, message: err.message }));
      }
    );
    request.on('error', (err) =>
      resolve({ ok: false, message: tlsHatasiAcikla(err, 'ocp', parsed.hostname).message })
    );
    request.on('timeout', () => {
      request.destroy();
      resolve({ ok: false, message: 'Bağlantı zaman aşımına uğradı.' });
    });
    request.end();
  });
}

async function testConnection(id) {
  const row = await getClusterRow(id);
  if (!row) {
    throw Object.assign(new Error('Cluster bulunamadı.'), { status: 404 });
  }
  if (!row.api_url) {
    throw Object.assign(
      new Error('Bu cluster için API URL tanımlı değil — satırdaki "API URL" alanını doldurun.'),
      { status: 400 }
    );
  }

  const startedAt = Date.now();
  const result = await probeApiUrl(row.api_url, row.token);
  const responseTimeMs = Date.now() - startedAt;
  const status = result.ok ? 'ok' : 'unreachable';

  // Durum best-effort yazilir: yazamamak testi basarisiz saymaz.
  await db
    .query(
      `UPDATE ocp_cluster_index SET connection_status = $1, last_checked_at = GETUTCDATE() WHERE id = $2`,
      [status, Number(id)]
    )
    .catch(() => {});

  return { ok: result.ok, message: result.message, responseTimeMs, status };
}

/**
 * Pod durumu isinin girdisi. Admin ekrani ve AI Analist araci AYNI yoldan gecer: atlama sunucusu katalogun
 * kendi kapisindan cozulur (satirda bos ise tenant/env yedegi), bicim denetlenir, sablonun degiskenleri
 * kabul ettigi dogrulanir. Uymayan girdide firlatir.
 */
async function podIsGirdisi(row, { namespace, labelSelector, awxServerId, templateId }) {
  const { hosts, missing } = await require('./admin.cjs').resolveTerminalHosts(
    row.env,
    row.tenant,
    [row.cluster_name]
  );
  if (missing.length) {
    throw Object.assign(
      new Error(
        `Bu cluster için Jump Server tanımlı değil: ${row.cluster_name} — satırdaki ` +
          `"Jump Server" alanını doldurun ya da "${row.tenant}/${row.env}" için yedek eşleme tanımlayın.`
      ),
      { status: 400 }
    );
  }
  const jumpHost = hosts[row.cluster_name];
  const extraVars = {
    jump_host: jumpHost,
    namespace: String(namespace || row.default_namespace || ''),
    label_selector: String(labelSelector || '')
  };
  ocpGirdisi({ namespace: extraVars.namespace, labelSelector: extraVars.label_selector });
  // AWX "Prompt on launch" kapaliysa bu degiskenler sessizce yutulur ve playbook
  // --all-namespaces ile calisir (yanlis sonuc) — once uyar.
  await require('../../ansible/template-preflight.cjs').assertTemplateAcceptsExtraVars(
    awxServerId ?? 0,
    templateId,
    extraVars,
    { label: 'ocp_pod_status' }
  );
  return { jumpHost, extraVars };
}

// Pod durumu: salt-okunur `oc get`.
async function podStatus(id, { namespace = '', labelSelector = '', kullanici } = {}) {
  const row = await getClusterRow(id);
  if (!row) {
    throw Object.assign(new Error('Cluster bulunamadı.'), { status: 404 });
  }

  const runner = require('../../ansible/runner.cjs');
  const playbookRegistry = require('../../ansible/playbook-registry.cjs');
  const registryRow = await playbookRegistry.getByKey('ocp_pod_status');
  const templateId = registryRow && playbookRegistry.getEffectiveTemplateId(registryRow);
  if (!templateId) {
    throw Object.assign(
      new Error(
        'OCP pod durumu için template ID tanımlı değil (Admin > Playbook Kayıtları veya AWX_OCP_POD_STATUS_TEMPLATE_ID).'
      ),
      { status: 503 }
    );
  }

  const { jumpHost, extraVars } = await podIsGirdisi(row, {
    namespace,
    labelSelector,
    awxServerId: registryRow.awxServerId,
    templateId
  });

  const launch = await runner.launchJob(Number(templateId), extraVars, jumpHost, {
    kaynak: 'Admin › OCP pod durumu',
    kullanici
  });

  // AWX job'i kisa surer (salt-okunur `oc get`); 60 sn ustu bekleme anlamsiz.
  let jobStatus = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((r) => setTimeout(r, 2000));
    jobStatus = await runner.getJobStatus(launch.jobId);
    if (['successful', 'failed', 'error', 'canceled'].includes(jobStatus.status)) {
      break;
    }
  }
  if (jobStatus?.status !== 'successful') {
    throw Object.assign(
      new Error(`AWX job ${jobStatus?.status || 'zaman aşımı'} (job ${launch.jobId}).`),
      { status: 502 }
    );
  }
  const output = await runner.getJobOutput(launch.jobId);
  return { ok: true, output: output.output, jobId: launch.jobId, jumpHost };
}

module.exports = {
  testConnection,
  podStatus,
  podIsGirdisi,
  getClusterRow,
  _probeApiUrl: probeApiUrl
};
