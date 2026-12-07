// server/audit/nginx-audit.cjs - "Nginx Audit": TUM nginx sunucularinin -T tabanli denetimi.
//
// VERI: dbo.Nginx_Audit_Hosts / Servers / Locations / Upstreams / Settings.
// Ureten is: bmw_nginx/nginx_audit. Bes tablo, bes tane; burada bir HOST icin
// birlestirilir ki ekran "sunucuyu ac -> server bloklari -> location'lar ->
// upstream'ler -> ayarlar" seklinde akabilsin.
//
// Kaldirilan legacy denetimiyle (dbo.Nginx_Legacy_*) karistirilmasin: o ekran d69097d ile,
// job'i da 2026-09-24'te kaldirildi.
'use strict';

const {
  envOfHost,
  envFromInventory,
  siteOfHost,
  tierOfHost,
  UNKNOWN_ENV
} = require('./nginx-hosts.cjs');

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const bit = (v) => v === true || v === 1 || v === '1';

function isMissingTableError(err) {
  const number = err?.number ?? err?.originalError?.info?.number;
  return number === 208 || /invalid object name/i.test(String(err?.message || ''));
}

async function readLatestAuditDate(query) {
  try {
    return await query(
      `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM dbo.Nginx_Audit_Hosts`
    );
  } catch (err) {
    if (isMissingTableError(err)) {
      return { recordset: [], _missing: true };
    }
    throw err;
  }
}

/** Yol yerine dosya adi: ekranda "/usr/nginx/conf.d/GLOMO-PROD.conf" yerine
 *  "GLOMO-PROD.conf". Tam yol ipucunda durur. */
/** Deger karsilastirmasi: bosluk/tirnak/noktali virgul farki ve buyuk-kucuk harf goz ardi (10m = 10M). */
function normVal(v) {
  return String(v == null ? '' : v)
    .trim()
    .replace(/;$/, '')
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function baseName(p) {
  const s = String(p || '');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(i + 1) : s;
}

/**
 * Alti tablonun satirlarini host bazinda birlestirir.
 * @param inventory  [{host, env}] dbo.Inventory - ad kalibi tutmayan hostlarin ortami
 * @param files      dbo.Nginx_Audit_Files satirlari (tablo yoksa bos)
 * @param exceptions [{host, note, created_by, created_at, updated_by, updated_at}] - istisnali
 *                   sunucular: metrikler gosterilmez, toplamlara girmez, puan 0 (listede sona)
 * @returns {{hosts: Array, totals: Object}}
 */
function summarizeAudit({
  hosts,
  servers,
  locations,
  upstreams,
  settings,
  files,
  inventory,
  exceptions,
  allowed
}) {
  // KABUL EDILEN DEGERLER (2026-09-22): directive -> Set(value). Referansla eslesmeyen ama listede
  // olan global deger bulgu sayilmaz (accepted); host'un settingsMismatch sayaci ona gore duser.
  const allowedMap = new Map();
  for (const a of allowed || []) {
    const d = String(a.directive || '')
      .trim()
      .toLowerCase();
    if (!d) {
      continue;
    }
    if (!allowedMap.has(d)) {
      allowedMap.set(d, new Set());
    }
    allowedMap.get(d).add(normVal(a.value));
  }
  const isAllowed = (directive, value) => {
    const s = allowedMap.get(
      String(directive || '')
        .trim()
        .toLowerCase()
    );
    return !!s && s.has(normVal(value));
  };
  const byHost = new Map();
  const H = (h) =>
    String(h || '')
      .trim()
      .toUpperCase();

  // ORTAM: once ad kalibi (istisnalari bilir), tutmuyorsa envanter. Ikisi de
  // bilmiyorsa BILINMIYOR - ve kaynak ekranda gorunur (envSource), sessiz atama yok.
  const invEnv = new Map();
  for (const r of inventory || []) {
    const h = H(r.host);
    if (h) {
      invEnv.set(h, envFromInventory(r.env));
    }
  }
  const envOf = (host) => {
    const byName = envOfHost(host);
    if (byName !== UNKNOWN_ENV) {
      return { env: byName, envSource: 'name' };
    }
    const byInv = invEnv.get(host);
    if (byInv && byInv !== UNKNOWN_ENV) {
      return { env: byInv, envSource: 'inventory' };
    }
    return { env: UNKNOWN_ENV, envSource: invEnv.has(host) ? 'inventory-unknown' : 'none' };
  };

  for (const r of hosts || []) {
    const host = H(r.host);
    if (!host) {
      continue;
    }
    byHost.set(host, {
      host,
      ...envOf(host),
      site: siteOfHost(host),
      tier: tierOfHost(host),
      status: String(r.status || '?'),
      statusMsg: String(r.status_msg || ''),
      files: num(r.files),
      serverBlocks: num(r.server_blocks),
      locations: num(r.locations),
      locationsProxy: num(r.locations_proxy),
      upstreams: num(r.upstreams),
      upsNoResolve: num(r.ups_no_resolve),
      upsNoKeepalive: num(r.ups_no_keepalive),
      upsNoZone: num(r.ups_no_zone),
      unusedUpstreams: num(r.unused_upstreams),
      proxyFqdn: num(r.proxy_fqdn),
      proxyUndefined: num(r.proxy_undefined),
      settingsMismatch: num(r.settings_mismatch),
      settingsAccepted: 0,
      servers: [],
      locationsByFile: [],
      upstreamList: [],
      settingsMismatched: [],
      settingsOverrides: [],
      // TUM global (main/http/events) referans direktifleri: uyumlu olanlar dahil.
      // Kullanici (2026-09-16): "standart degerleri alt alta, net gormek istiyorum".
      settingsAll: [],
      // Kurulum dosyasi uyumu (nginx_installation/operations/files, licences haric)
      refFiles: [],
      refFilesDiff: 0,
      refFilesMissing: 0
    });
  }

  for (const r of servers || []) {
    const h = byHost.get(H(r.host));
    if (!h) {
      continue;
    }
    h.servers.push({
      file: baseName(r.conf_file),
      filePath: String(r.conf_file || ''),
      seq: num(r.seq),
      listen: String(r.listen || ''),
      serverName: String(r.server_name || ''),
      ssl: bit(r.ssl),
      cert: baseName(r.cert_file),
      certPath: String(r.cert_file || ''),
      locations: num(r.locations)
    });
  }

  // "Hangi dosyada kac location" + her location'in hedef turu; dosya bazinda toplanir.
  // host|file -> agg
  const locAgg = new Map();
  for (const r of locations || []) {
    const host = H(r.host);
    const h = byHost.get(host);
    if (!h) {
      continue;
    }
    const k = `${host}|${String(r.conf_file || '')}`;
    if (!locAgg.has(k)) {
      locAgg.set(k, {
        file: baseName(r.conf_file),
        filePath: String(r.conf_file || ''),
        total: 0,
        proxy: 0,
        toUpstream: 0,
        toFqdn: 0,
        undefined: 0,
        other: 0,
        // Bulgu olan location'lar ADIYLA listelenir; "3 tane var" demek yetmez.
        fqdnList: [],
        undefinedList: []
      });
    }
    const a = locAgg.get(k);
    a.total += 1;
    const beh = String(r.behaviour || '');
    const kind = String(r.target_kind || 'none');
    if (beh === 'proxy') {
      a.proxy += 1;
    } else {
      a.other += 1;
    }
    if (kind === 'upstream') {
      a.toUpstream += 1;
    } else if (kind === 'fqdn') {
      a.toFqdn += 1;
      a.fqdnList.push({ location: String(r.location || ''), target: String(r.proxy_target || '') });
    } else if (kind === 'undefined') {
      a.undefined += 1;
      a.undefinedList.push({
        location: String(r.location || ''),
        target: String(r.proxy_target || '')
      });
    }
  }
  for (const [k, a] of locAgg) {
    byHost.get(k.split('|')[0]).locationsByFile.push(a);
  }

  for (const r of upstreams || []) {
    const h = byHost.get(H(r.host));
    if (!h) {
      continue;
    }
    h.upstreamList.push({
      file: baseName(r.conf_file),
      name: String(r.name || ''),
      server: String(r.server || ''),
      resolve: bit(r.resolve),
      keepalive: bit(r.keepalive),
      zone: bit(r.zone),
      used: bit(r.used)
    });
  }

  // Ayarlar: global uyumsuzluk (bulgu) ile yerel override (bilgi) AYRI listelenir.
  // Override'lar direktif+deger bazinda SAYILIR: 241 location ayni 60s'i tekrar
  // ediyorsa 241 satir degil "proxy_read_timeout 60s x241" gorunmeli.
  // host|ctx|directive|value -> count
  const overAgg = new Map();
  const reference = [];
  const refSeen = new Set();
  for (const r of settings || []) {
    const host = H(r.host);
    const h = byHost.get(host);
    if (!h) {
      continue;
    }
    const ctx = String(r.context || '');
    const directive = String(r.directive || '');
    const value = String(r.value || '');
    const ref = r.reference_value == null ? null : String(r.reference_value);
    let matches = r.matches == null ? null : bit(r.matches);
    const isGlobal = ctx === 'main' || ctx === 'http' || ctx === 'events' || ctx === 'global';
    // kabul edilen deger: referansla eslesmiyor ama listede -> bulgu degil
    const accepted = matches === false && String(r.conf_file || '') && isAllowed(directive, value);
    if (accepted) {
      matches = true;
      if (isGlobal) {
        h.settingsAccepted += 1;
      }
    }
    if (isGlobal) {
      if (ref !== null) {
        h.settingsAll.push({
          directive,
          context: ctx,
          value: String(r.conf_file || '') ? value : null,
          reference: ref,
          matches: matches === true,
          accepted: !!accepted,
          file: baseName(r.conf_file)
        });
        // Referans listesi (tum sunucular icin ayni kurulum dosyalarindan gelir): ilk gorulen
        // deger. Farkli bir referans degeri gorulurse (kurulum dosyasi degisti ve eski tarama
        // karisti) ikisi de listelenir.
        const rk = `${directive}|${ref}`;
        if (!refSeen.has(rk)) {
          refSeen.add(rk);
          reference.push({ directive, context: ctx, value: ref });
        }
      }
      if (matches === false) {
        h.settingsMismatched.push({
          directive,
          value,
          reference: ref,
          file: baseName(r.conf_file),
          missing: !String(r.conf_file || '')
        });
      }
    } else if (matches === false) {
      const k = [host, ctx, directive, value].join('|');
      if (!overAgg.has(k)) {
        overAgg.set(k, { context: ctx, directive, value, reference: ref, count: 0 });
      }
      overAgg.get(k).count += 1;
    }
  }
  for (const [k, o] of overAgg) {
    byHost.get(k.split('|')[0]).settingsOverrides.push(o);
  }
  for (const h of byHost.values()) {
    if (h.settingsAccepted > 0) {
      h.settingsMismatch = Math.max(0, h.settingsMismatch - h.settingsAccepted);
    }
  }

  // Kurulum dosyalari: identical NULL = referans yok, hukum yok (ne bulgu ne temiz).
  for (const r of files || []) {
    const h = byHost.get(H(r.host));
    if (!h) {
      continue;
    }
    let details = [];
    try {
      const d = JSON.parse(String(r.details || '[]'));
      details = Array.isArray(d) ? d : [];
    } catch {
      details = [];
    }
    const exists = bit(r.file_exists);
    const identical = r.identical == null ? null : bit(r.identical);
    h.refFiles.push({
      refFile: String(r.ref_file || ''),
      path: String(r.path || ''),
      exists,
      identical,
      missing: num(r.n_missing),
      changed: num(r.n_changed),
      extra: num(r.n_extra),
      details: details.map((d) => ({
        kind: String(d.kind || ''),
        key: String(d.key || ''),
        ref: d.ref == null ? null : String(d.ref),
        server: d.server == null ? null : String(d.server)
      }))
    });
    if (!exists) {
      h.refFilesMissing += 1;
    }
    if (identical === false) {
      h.refFilesDiff += 1;
    }
  }

  // ISTISNALAR (2026-09-15, ikinci tur): kayit varsa host.exception dolar. Istisna YALNIZ
  // "Atlayan" (proxyFqdn) ve "Tanimsiz" (proxyUndefined) metriklerini sifirlar — eski
  // reverse proxy'de upstream katmani bilerek yok; bunlar bulgu degil. "Ayar sapmasi" ve
  // "Dosya farki" GOSTERILMEYE ve sayilmaya DEVAM eder (kullanici karari: kurulum referansi
  // istisnali sunucuda da gecerli). Ham degerler *Raw alanlarinda korunur (sunucu sayfasi).
  const excMap = new Map();
  for (const e of exceptions || []) {
    const h = H(e.host);
    if (h) {
      excMap.set(h, {
        note: String(e.note || ''),
        by: e.updated_by || e.created_by || null,
        at: (() => {
          if (e.updated_at) {
            return new Date(e.updated_at).toISOString();
          }
          if (e.created_at) {
            return new Date(e.created_at).toISOString();
          }
          return null;
        })()
      });
    }
  }

  const list = [...byHost.values()];
  for (const h of list) {
    h.exception = excMap.get(h.host) || null;
    h.servers.sort((a, b) => a.seq - b.seq);
    h.locationsByFile.sort((a, b) => b.total - a.total || a.file.localeCompare(b.file));
    h.upstreamList.sort((a, b) => a.name.localeCompare(b.name));
    h.settingsMismatched.sort((a, b) => a.directive.localeCompare(b.directive));
    h.settingsAll.sort((a, b) => a.directive.localeCompare(b.directive));
    h.settingsOverrides.sort((a, b) => b.count - a.count || a.directive.localeCompare(b.directive));
    h.refFiles.sort((a, b) => a.refFile.localeCompare(b.refFile));
    h.proxyFqdnRaw = h.proxyFqdn;
    h.proxyUndefinedRaw = h.proxyUndefined;
    if (h.exception) {
      h.proxyFqdn = 0;
      h.proxyUndefined = 0;
    }
    // Sunucunun "sorun puani": once nginx davranisini bozanlar. Istisnali sunucuda
    // atlayan/tanimsiz zaten 0; ayar sapmasi ve dosya farki puana girmeye devam eder.
    h.issues =
      (h.status === 'fail' ? 1000 : 0) +
      h.proxyUndefined * 100 +
      h.settingsMismatch * 10 +
      h.refFilesDiff * 10 +
      h.proxyFqdn +
      h.unusedUpstreams +
      h.upsNoResolve;
    // UYUM ORANI (kullanici, 2026-09-22): "sunucularin uyum oranini %'sel olarak satirda gor."
    // Denetlenen her "kontrol" bir tane: her upstream 3 kontrol (resolve/keepalive/zone) + 1
    // kullanim, her proxy location 1 (hedef tanimli mi), her global referans direktifi 1, her
    // kurulum referans dosyasi 1. Gecen kontrol / toplam kontrol. nginx -T dusen sunucu 0 alir
    // (konfigurasyon hic yuklenmiyor), veri yoksa null (hukum yok).
    const parts = [];
    if (h.upstreams > 0) {
      parts.push(['upstream resolve', h.upstreams - h.upsNoResolve, h.upstreams]);
      parts.push(['upstream keepalive', h.upstreams - h.upsNoKeepalive, h.upstreams]);
      parts.push(['upstream zone', h.upstreams - h.upsNoZone, h.upstreams]);
      parts.push(['upstream kullanımı', h.upstreams - h.unusedUpstreams, h.upstreams]);
    }
    if (h.locationsProxy > 0) {
      parts.push([
        'proxy hedefi',
        h.locationsProxy - h.proxyUndefined - h.proxyFqdn,
        h.locationsProxy
      ]);
    }
    const refTotal = h.settingsAll.length;
    if (refTotal > 0) {
      parts.push(['global ayarlar', h.settingsAll.filter((s) => s.matches).length, refTotal]);
    }
    if (h.refFiles.length > 0) {
      parts.push([
        'kurulum dosyaları',
        h.refFiles.filter((f) => f.identical === true).length,
        h.refFiles.length
      ]);
    }
    const passed = parts.reduce((a, x) => a + Math.max(0, x[1]), 0);
    const total = parts.reduce((a, x) => a + x[2], 0);
    h.complianceParts = parts.map(([label, ok, tot]) => ({
      label,
      ok: Math.max(0, ok),
      total: tot,
      pct: tot > 0 ? Math.round((Math.max(0, ok) / tot) * 100) : null
    }));
    h.complianceChecks = total;
    h.compliance = (() => {
      if (h.status === 'fail') {
        return 0;
      }
      if (total > 0) {
        return Math.round((passed / total) * 100);
      }
      return null;
    })();
  }
  list.sort((a, b) => b.issues - a.issues || a.host.localeCompare(b.host));

  // Toplamlar: istisnali sunucunun atlayan/tanimsiz degerleri zaten 0; diger metrikleri
  // (ayar sapmasi, dosya farki, -T hatasi...) HERKES gibi sayilir. Kac sunucunun istisna
  // oldugu ayrica bildirilir.
  const sum = (f) => list.reduce((a, h) => a + f(h), 0);
  const totals = {
    hosts: list.length,
    excepted: list.filter((h) => h.exception).length,
    complianceAvg: (() => {
      const v = list.filter((h) => h.compliance != null);
      return v.length ? Math.round(v.reduce((a, h) => a + h.compliance, 0) / v.length) : null;
    })(),
    complianceUnder90: list.filter((h) => h.compliance != null && h.compliance < 90).length,
    configInvalid: list.filter((h) => h.status === 'fail').length,
    serverBlocks: sum((h) => h.serverBlocks),
    locations: sum((h) => h.locations),
    upstreams: sum((h) => h.upstreams),
    proxyUndefined: sum((h) => h.proxyUndefined),
    proxyFqdn: sum((h) => h.proxyFqdn),
    unusedUpstreams: sum((h) => h.unusedUpstreams),
    upsNoResolve: sum((h) => h.upsNoResolve),
    upsNoKeepalive: sum((h) => h.upsNoKeepalive),
    settingsMismatch: sum((h) => h.settingsMismatch),
    hostsWithMismatch: list.filter((h) => h.settingsMismatch > 0).length,
    refFilesDiff: sum((h) => h.refFilesDiff),
    refFilesMissing: sum((h) => h.refFilesMissing),
    hostsWithFileDiff: list.filter((h) => h.refFilesDiff > 0 || h.refFilesMissing > 0).length,
    hostsEnvUnknown: list.filter((h) => h.env === UNKNOWN_ENV).length
  };

  reference.sort(
    (a, b) => a.directive.localeCompare(b.directive) || a.value.localeCompare(b.value)
  );
  return { hosts: list, totals, reference };
}

module.exports = {
  summarizeAudit,
  readLatestAuditDate,
  _isMissingTableError: isMissingTableError,
  _baseName: baseName
};
