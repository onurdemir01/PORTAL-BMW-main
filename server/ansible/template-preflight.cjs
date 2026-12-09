// server/ansible/template-preflight.cjs — AWX job template'i launch'tan ONCE dogrular.
//
// NEDEN VAR (2026-08-09 uretim olayi): portal `logx_ocp_app_discovery` job'ini dolu
// extra_vars ile tetikledi, AWX job'i BASLATTI ama degiskenler govdeye HIC ulasmadi —
// job "En az bir bastion ... gerekli" assert'i ile dustu ve AWX arayuzunde degiskenler
// `{}` gorundu. Sebep AWX'in davranisidir: job template'inde
// "Prompt on launch" (`ask_variables_on_launch`) KAPALI ise launch cagrisiyla gonderilen
// extra_vars SESSIZCE YOK SAYILIR. Hata mesaji yok, HTTP 201 doner.
//
// Bu sessiz yutmayi teshis etmek pahaliydi (uc katman: portal → AWX → playbook). Artik
// portal launch'tan once bakar ve isi hic baslatmadan ne yapilmasi gerektigini soyler.
//
// FAIL-OPEN: template metadata'si okunamiyorsa (AWX erisilemez, yetki yok, liste bos)
// launch BLOKLANMAZ. Bu kontrol bir ek emniyettir; mesru bir isi metadata okunamadi diye
// durdurmak, cozdugu problemden buyuk bir problem olurdu.
'use strict';

// AWX'ten tek bir template'in metadata'sini alir. Bulunamazsa/hata olursa null.
// runner.listTemplatesForServer donusundeki `ask_variables` alani
// `ask_variables_on_launch` bayragindan gelir (bkz. runner.cjs).
async function findTemplate(serverId, templateId) {
  try {
    const runner = require('./runner.cjs');
    const target = Number(serverId);
    const server = (runner.getServers?.() || []).find((s) => Number(s.id) === target);
    if (!server) {
      return null;
    }
    const templates = await runner.listTemplatesForServer(server);
    return templates.find((t) => Number(t.id) === Number(templateId)) || null;
  } catch {
    return null;
  }
}

// Gonderilecek extra_vars VARSA ve template onlari kabul etmiyorsa `status: 409` tasiyan
// bir Error firlatir. Bos extra_vars'ta hicbir sey yapmaz (kontrol anlamsizdir).
//
// NEDEN 409, 503 DEGIL (2026-08-10): kurumsal ters-proxy 5xx govdelerini SPA index.html'i
// ile DEGISTIRIYOR. Kontrol 503 dondugunde kullanici bu net mesaj yerine "istek uygulamaya
// ulasamadi" gibi yaniltici bir uyari goruyordu (HAR: 503 + text/html 2185B). Ayni HAR'da
// 401 JSON'u sag salim geldigine gore 4xx yutulmuyor. Anlamca da 409 dogru: sunucu ayakta,
// hedef kaynagin (AWX template) durumu istegi kabul etmeye uygun degil.
//
// `label` yalnizca mesaja girer (or. "logx_ocp_app_discovery") — admin hangi template'i
// duzeltecegini bilsin diye.
async function assertTemplateAcceptsExtraVars(
  serverId,
  templateId,
  extraVars,
  { label = '' } = {}
) {
  if (!extraVars || typeof extraVars !== 'object' || Object.keys(extraVars).length === 0) {
    return;
  }

  const tpl = await findTemplate(serverId, templateId);
  if (!tpl) {
    return;
    // metadata yok → fail-open
  }
  if (tpl.ask_variables !== false) {
    return;
    // acik ya da bilinmiyor → sorun yok
  }

  throw promptKapaliHatasi({
    templateId,
    templateName: tpl.name,
    label,
    degiskenSayisi: Object.keys(extraVars).length
  });
}

// HATANIN KENDISI AYRI (2026-10-13): ScaleX ayni kontrolu TEK sablonu okuyarak yapiyor
// (her baslatmada tum sablon listesini cekmemek icin) ve AYNI metni, AYNI kodu donmeli.
// Metin iki yerde yazilsaydi biri duzeltilince digeri sessizce eskirdi.
function promptKapaliHatasi({ templateId, templateName = '', label = '', degiskenSayisi = 0 }) {
  const who = label ? `"${label}" (template ${templateId})` : `template ${templateId}`;
  return Object.assign(
    new Error(
      `AWX ${who} üzerinde "Prompt on launch" (Variables) kapalı. ` +
        `Bu durumda AWX, portalın gönderdiği ${degiskenSayisi} değişkeni ` +
        `sessizce yok sayar ve playbook boş girdiyle çalışıp hata verir. ` +
        `AWX > Job Templates > ${templateName || templateId} > Variables bölümündeki ` +
        `"Prompt on launch" kutusunu işaretleyip kaydedin.`
    ),
    { status: 409, code: 'awx_prompt_on_launch_disabled' }
  );
}

// ── SABLON DOGRU PLAYBOOK'U MU KOSTURUYOR (2026-10-08 uretim olayi) ────────────────────
// Retirement'in vhost kapatma isi (server_hub_fix) AWX'te "App Retirement - GERI AL"
// playbook'unu kosturdu: Playbook Kayitlari'nda `server_hub_fix` satirina rollback
// sablonunun ID'si girilmisti. Playbook girdi kontrolunde durdugu icin zarar olmadi; ama
// yanlis eslenmis bir sablon, baska bir isin degiskenleriyle baska bir isi KOSTURUR.
// Kayit anahtari -> beklenen playbook dosya ADI (dizin degil: depo yapisi AWX projesinde
// farkli olabilir). Uyusmuyorsa is BASLATILMAZ, mesaj hangi sablonun neyi kosturdugunu soyler.
// FAIL-OPEN (yukaridaki kontrolle ayni gerekce): metadata okunamazsa ya da sablonun playbook
// alani bossa bloklanmaz.
async function assertTemplatePlaybook(serverId, templateId, expectedPlaybook, { label = '' } = {}) {
  const beklenen = String(expectedPlaybook || '')
    .trim()
    .toLowerCase();
  if (!beklenen) {
    return;
  }
  const tpl = await findTemplate(serverId, templateId);
  if (!tpl?.playbook) {
    return;
  }
  const gercek = String(tpl.playbook).split('/').pop().toLowerCase();
  if (gercek === beklenen) {
    return;
  }
  throw Object.assign(
    new Error(
      `Playbook Kayıtları › "${label || '?'}" satırındaki Template ID ${templateId} (${tpl.name || '?'}) ` +
        `"${tpl.playbook}" koşturuyor; beklenen "${expectedPlaybook}". Yanlış şablon eşlenmiş — iş BAŞLATILMADI. ` +
        `Doğru Template ID'yi girin.`
    ),
    { status: 409, code: 'awx_template_playbook_mismatch' }
  );
}

// Kayit anahtari -> beklenen playbook. Listede olmayan anahtar KONTROL EDILMEZ (fail-open).
const BEKLENEN_PLAYBOOK = Object.freeze({
  app_retirement_stop: 'app_retirement_stop.yml',
  app_retirement_delete: 'app_retirement_delete.yml',
  app_retirement_rollback: 'app_retirement_rollback.yml',
  server_hub_scan: 'server_hub_scan.yml',
  server_hub_fix: 'server_hub_fix.yml',
  reboot_check: 'reboot_check.yml',
  // Nginx Hub Yuk Testi: yanlis sablon baska bir isi yuk testi degiskenleriyle kosturmasin.
  nginx_loadtest_run: 'nginx_loadtest.yml',
  // Server Hub > Uygulama Envanteri: salt okunur tarama; yanlis sablon baska isi hedefler listesiyle kosturmasin.
  server_hub_ear_envanter: 'ear_envanter.yml',
  // Application Hub saatlik tarama: her saat kendiliginden baslar; yanlis sablon baska isi kosturmasin.
  app_hub_ocp_filo: 'app_hub_fleet.yml',
  // Intranet SPA paket kurulumu: PROD Nginx'e yazar; yanlis sablon baska isi spi_items ile kosturmasin.
  spa_package_install: 'spa_package_install.yml'
});
/** Playbook Kayitlari anahtarina gore sablonun playbook'unu dogrular. */
function assertRegistryPlaybook(serverId, templateId, key) {
  return assertTemplatePlaybook(serverId, templateId, BEKLENEN_PLAYBOOK[key], { label: key });
}

// -- TEK OKUMA (2026-11-14, Server Hub auto-start yavasligi) --
// assertRegistryPlaybook + assertTemplateAcceptsExtraVars art arda cagrilinca findTemplate IKI KEZ
// AWX'in TUM sablon listesini sayfa sayfa, sirayla okuyordu (2 x N istek, her launch'ta). Burada
// sablon TEK `GET /api/v2/job_templates/<id>/` ile okunur (runner.getTemplateSummaryOnServer) ve ayni
// metadata iki kontrole verilir. Liste okumasi yalniz tek okuma YOKSA ya da DUSERSE yedek yoldur.
// Ek kazanc: tek okuma AWX_READ_ONLY_TEMPLATE_IDS liste suzgecine takilmaz (o suzgec liste ekrani
// icindir); eskiden fix sablonu o listede yoksa iki kapi SESSIZCE devre disi kaliyordu (fail-open).
// FAIL-OPEN korunur: metadata hic okunamazsa null doner, launch bloklanmaz.

/**
 * Sablon metadata'si: { id, name, playbook, ask_variables } ya da null. ask_variables alan yoksa
 * null (bilinmiyor -> bloklamaz). Hata FIRLATMAZ.
 */
async function sablonOku(serverId, templateId) {
  let runner = null;
  try {
    runner = require('./runner.cjs');
  } catch {
    return null;
  }
  if (runner && typeof runner.getTemplateSummaryOnServer === 'function') {
    try {
      const t = await runner.getTemplateSummaryOnServer(serverId, templateId);
      if (t && typeof t === 'object') {
        return {
          id: Number(t.id) || Number(templateId),
          name: t.name || '',
          playbook: t.playbook || '',
          ask_variables: typeof t.askVariablesOnLaunch === 'boolean' ? t.askVariablesOnLaunch : null
        };
      }
    } catch {
      // tek okuma dustu: liste yoluna dus (asagida)
    }
  }
  return findTemplate(serverId, templateId);
}

/**
 * Onceden okunmus metadata ile iki kontrol (ayni sira ve AYNI hatalar): once playbook, sonra
 * extra_vars. tpl null -> hicbir sey yapmaz (fail-open). Senkron; hata FIRLATIR (409).
 */
function sablonKontrol(tpl, { templateId, key, extraVars }) {
  if (!tpl) {
    return;
  }
  const beklenen = String(BEKLENEN_PLAYBOOK[key] || '')
    .trim()
    .toLowerCase();
  if (beklenen && tpl.playbook) {
    const gercek = String(tpl.playbook).split('/').pop().toLowerCase();
    if (gercek !== beklenen) {
      throw Object.assign(
        new Error(
          `Playbook Kayıtları › "${key || '?'}" satırındaki Template ID ${templateId} (${tpl.name || '?'}) ` +
            `"${tpl.playbook}" koşturuyor; beklenen "${BEKLENEN_PLAYBOOK[key]}". Yanlış şablon eşlenmiş — iş BAŞLATILMADI. ` +
            `Doğru Template ID'yi girin.`
        ),
        { status: 409, code: 'awx_template_playbook_mismatch' }
      );
    }
  }
  const degiskenVar =
    !!extraVars && typeof extraVars === 'object' && Object.keys(extraVars).length > 0;
  if (degiskenVar && tpl.ask_variables === false) {
    throw promptKapaliHatasi({
      templateId,
      templateName: tpl.name,
      label: key,
      degiskenSayisi: Object.keys(extraVars).length
    });
  }
}

/** Kayit anahtarina gore TEK okumayla iki kontrol (assertRegistryPlaybook + assertTemplateAcceptsExtraVars). */
async function assertRegistryTemplate(serverId, templateId, key, extraVars) {
  const degiskenVar =
    !!extraVars && typeof extraVars === 'object' && Object.keys(extraVars).length > 0;
  if (!BEKLENEN_PLAYBOOK[key] && !degiskenVar) {
    return;
  }
  sablonKontrol(await sablonOku(serverId, templateId), { templateId, key, extraVars });
}

module.exports = {
  assertTemplateAcceptsExtraVars,
  assertTemplatePlaybook,
  assertRegistryPlaybook,
  assertRegistryTemplate,
  sablonOku,
  sablonKontrol,
  BEKLENEN_PLAYBOOK,
  findTemplate,
  promptKapaliHatasi
};
