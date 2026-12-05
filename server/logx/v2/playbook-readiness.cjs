// server/logx/v2/playbook-readiness.cjs — LogX'in kullandigi AWX job template'lerinin
// launch'a HAZIR olup olmadigi.
//
// NEDEN VAR (2026-08-10, uretim): "Bu namespace'i tara" 503 donuyordu ve sebep hicbir
// ekranda gorunmuyordu. Gercek sebep AWX'teydi: `BMW Portal - LogX_OCP_App_Discovery`
// (template 2193) uzerinde Variables > "Prompt on launch" KAPALI. O kutu kapaliyken AWX
// launch cagrisiyla gelen extra_vars'i SESSIZCE yok sayar; portal isi baslatsa bile
// playbook bos girdiyle calisip duser.
//
// Iki tuketici var ve GORDUKLERI FARKLI:
//   - Admin (`/admin/playbook-readiness`): template adi/ID, AWX sunucu no, bulundu-mu —
//     duzeltmeyi yapacak kisinin ihtiyaci olan her sey.
//   - Sihirbaz (`/playbook-readiness`): yalnizca `{ keyName, ready, reason }`. Sihirbaz
//     doomed bir job'i HIC baslatmasin diye vardir; altyapi ayrintisi sizdirmaz.
'use strict';

// LogX'in bagli oldugu bes playbook kaydi.
const LOGX_KEYS = [
  'logx_legacy_discovery',
  'logx_legacy_transfer',
  'logx_ocp_namespace_discovery',
  'logx_ocp_app_discovery',
  'logx_ocp_discover_fetch'
];

// Ayrintili satirlar (admin gorunumu). AWX okunamazsa alanlar `null` kalir —
// "bilinmiyor" ile "kapali" AYRI gosterilir, fail-open kurali burada da gecerlidir.
//
// HIZ (2026-10-14): sihirbaz OCP uygulama kesfinden ONCE bu ucu bekliyor. Eskiden bes
// kayit SIRAYLA ve her biri icin TUM template listesi (sayfa sayfa) okunuyordu: uretimde
// 9,3-9,7 sn. Artik kayitlar PARALEL ve her biri TEK template okumasi.
//
// "Bulunamadi" (foundOnAwx: false) yalniz AWX 404 dediginde; baska bir okuma hatasi
// (yetki, ag) "bilinmiyor"dur (null) — eski liste yolu ikisini ayirt edemiyordu.
// KAYIT OKUNAMADI (2026-12-05): Playbook Kayitlari satiri veritabanindan okunamazsa satir "devre disi / template
// tanimsiz" DEGIL, kayitOkunamadi: true (bilinmiyor; sihirbazda fail-open HAZIR, admin ekraninda ayri metin).
async function getRows(keys = LOGX_KEYS) {
  const playbookRegistry = require('../../ansible/playbook-registry.cjs');
  const runner = require('../../ansible/runner.cjs');
  return Promise.all(
    keys.map(async (keyName) => {
      let row = null;
      let kayitOkunamadi = false;
      try {
        row = await require('../../ansible/kayit-kesin.cjs').kayitKesin(keyName);
      } catch {
        kayitOkunamadi = true;
      }
      const templateId = row ? playbookRegistry.getEffectiveTemplateId(row) : null;
      const serverId = row?.awxServerId || Number(process.env.AWX_LOGX_SERVER_ID) || 1;
      let tpl = null;
      let foundOnAwx = null;
      if (templateId) {
        try {
          tpl = await runner.getTemplateSummaryOnServer(serverId, templateId);
          foundOnAwx = true;
        } catch (e) {
          foundOnAwx = e?.status === 404 ? false : null;
        }
      }
      return {
        keyName,
        displayName: row?.displayName || keyName,
        enabled: row ? row.enabled !== false : false,
        kayitOkunamadi,
        templateId: templateId || null,
        awxServerId: serverId,
        foundOnAwx,
        templateName: tpl?.name || null,
        // Bayrak ACIKCA false ise "kapali"; alan yok/okunamadi -> null (bilinmiyor).
        promptOnLaunch:
          tpl && typeof tpl.askVariablesOnLaunch === 'boolean' ? tpl.askVariablesOnLaunch : null
      };
    })
  );
}

// Sihirbazin gordugu sadelestirilmis bicim. `ready === false` YALNIZCA kesin bir engel
// varsa doner; "bilinmiyor" (AWX okunamadi) HAZIR sayilir — mesru bir isi metadata
// eksikligi yuzunden durdurmak, cozdugu problemden buyuk olurdu (fail-open).
function toPublic(rows) {
  return rows.map((r) => {
    if (r.kayitOkunamadi) {
      return { keyName: r.keyName, ready: true, reason: null };
    }
    if (r.enabled === false) {
      return { keyName: r.keyName, ready: false, reason: 'disabled' };
    }
    if (!r.templateId) {
      return { keyName: r.keyName, ready: false, reason: 'template_missing' };
    }
    if (r.promptOnLaunch === false) {
      return { keyName: r.keyName, ready: false, reason: 'prompt_on_launch_disabled' };
    }
    return { keyName: r.keyName, ready: true, reason: null };
  });
}

module.exports = { LOGX_KEYS, getRows, toPublic };
