// server/audit/nginx-inventory-summary.cjs - dbo.nginx_inventory ozetleme (SAF).
//
// Kaynak: bmw_nginx/nginx_metadata playbook'u. Her sunucuda .metadata dosyasi uretilip
// toplaniyor; tablo her kosuda TRUNCATE edilip yeniden yaziliyor (yani GECMIS YOK,
// tablo her zaman "su anki hal").
//
// Ortam bilgisi BU TABLODA VAR (`env` kolonu) - NginxRateLimitInventory'den farkli
// olarak sunucu adindan turetmeye gerek yok. Yine de degerler serbest metin oldugu icin
// normalize edilir (bosluk/harf) ve BOS olanlar '(bilinmiyor)' kovasina duser: sessizce
// atmak sunucu sayilarini oldugundan kucuk gosterirdi.
'use strict';
const { varsayilanSira } = require('../util/siralama.cjs');

const UNKNOWN = '(bilinmiyor)';

function norm(v) {
  const s = String(v == null ? '' : v).trim();
  return s || UNKNOWN;
}

/** Bir alanin deger dagilimi: [{ value, count }] - cok gorulen once. */
function distribution(rows, field, mapper) {
  const m = new Map();
  for (const r of rows) {
    const v = mapper ? mapper(r) : norm(r[field]);
    m.set(v, (m.get(v) || 0) + 1);
  }
  return [...m.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/**
 * "16G" / "512M" gibi degerleri GiB'e cevirir. Cozulemezse null doner - uydurulmus bir
 * sayi toplamlari sessizce bozardi, bu yuzden toplam yalnizca COZULEBILEN satirlardan
 * hesaplanir ve kac satirin disarida kaldigi ayrica bildirilir.
 */
function toGiB(v) {
  const m = /^([\d.]+)\s*([KMGT])i?B?$/i.exec(String(v || '').trim());
  if (!m) {
    return null;
  }
  const n = Number.parseFloat(m[1]);
  if (!Number.isFinite(n)) {
    return null;
  }
  const mult = { k: 1 / 1048576, m: 1 / 1024, g: 1, t: 1024 }[m[2].toLowerCase()];
  return n * mult;
}

function sumGiB(rows, field) {
  let total = 0;
  let parsed = 0;
  for (const r of rows) {
    const g = toGiB(r[field]);
    if (g !== null) {
      total += g;
      parsed += 1;
    }
  }
  return { totalGiB: Math.round(total), parsed, unparsed: rows.length - parsed };
}

/** Bosluk/virgul ile ayrilmis service listesini tekil adlara boler. */
function splitServices(v) {
  return String(v || '')
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function summarizeNginxInventory(recordset) {
  // ORTAM (2026-09-15 duzeltmesi): tablodaki env, nginx_metadata betiginin "*-PROD.conf
  // var mi" kuralindan geliyordu ve servis vhost'u olmayan prod sunuculari (intranet
  // SPA, yeni prod SPA, API gateway) non-production sayiyordu. Sunucu adi kalibi
  // (nginx-hosts.cjs, ORNGXT51=EDU istisnasi dahil) taniyorsa O esas alinir; tablo
  // degeri envRaw'da tutulur ve celisenler sayilir (envCorrected) - sessiz duzeltme yok.
  // 2026-11-30: kalip disi adlar icin genel harf kurali (envOfHostGenel; ..CNOP01 -> PROD).
  const { envOfHostGenel: envOfHost, UNKNOWN_ENV } = require('./nginx-hosts.cjs');
  const toBucket = (e) => {
    if (e === 'PROD') {
      return 'production';
    }
    if (e === UNKNOWN_ENV) {
      return null;
    }
    return 'non-production';
  };
  let envCorrected = 0;
  const rows = (recordset || []).map((r) => {
    const hostname = norm(r.hostname);
    const envRaw = norm(r.env);
    const byName = toBucket(envOfHost(hostname));
    const env = byName || envRaw;
    if (byName && envRaw && byName !== envRaw) {
      envCorrected++;
    }
    return {
      ...r,
      hostname,
      env,
      envRaw,
      envByName: envOfHost(hostname),
      location: norm(r.location)
    };
  });

  // -- ORTAM: env x location kirilimi ---------------------------------------
  const envMap = new Map();
  for (const r of rows) {
    if (!envMap.has(r.env)) {
      envMap.set(r.env, { env: r.env, hosts: 0, locations: new Map() });
    }
    const e = envMap.get(r.env);
    e.hosts += 1;
    e.locations.set(r.location, (e.locations.get(r.location) || 0) + 1);
  }
  const byEnv = [...envMap.values()]
    .map((e) => ({
      env: e.env,
      hosts: e.hosts,
      locations: [...e.locations.entries()]
        .map(([location, hosts]) => ({ location, hosts }))
        .sort((a, b) => b.hosts - a.hosts || a.location.localeCompare(b.location))
    }))
    .sort((a, b) => b.hosts - a.hosts || a.env.localeCompare(b.env));

  // -- SERVICE: hangi service kac sunucuda ----------------------------------
  // `services` bir sunucudaki TUM service'leri tasir; tekil adlara bolunup sayilir.
  const svcMap = new Map();
  for (const r of rows) {
    for (const s of new Set(splitServices(r.services))) {
      if (!svcMap.has(s)) {
        svcMap.set(s, { service: s, hosts: new Set(), envs: new Set() });
      }
      svcMap.get(s).hosts.add(r.hostname);
      svcMap.get(s).envs.add(r.env);
    }
  }
  // hostnames (2026-10-14, kullanici: "servise tikladigimda hangi sunucuda ve hangi versiyonda
  // oldugunu gormek istiyorum"): uyelik KURALI burada (splitServices) kalir; ekran sunucu
  // ayrintisini (nginx surumu, OS, IP) `hosts` satirlarindan bu adlarla bulur.
  const byService = [...svcMap.values()]
    .map((s) => ({
      service: s.service,
      hosts: s.hosts.size,
      envs: [...s.envs].sort(varsayilanSira),
      hostnames: [...s.hosts].sort(varsayilanSira)
    }))
    .sort((a, b) => b.hosts - a.hosts || a.service.localeCompare(b.service));
  // LISTESI TOPLANMAYAN SUNUCULAR: nginx_metadata betigi 5'ten fazla service'i olan sunucuda
  // listeyi yazmaz, `services=too_many` yazar. Bu sunucularda herhangi bir service OLABILIR;
  // bir service'in sunucu listesi bunlari ICERMEZ - ekran bunu ayrica soyler (olculemedi != yok).
  const servicesUnlisted = rows
    .filter((r) => splitServices(r.services).includes('too_many'))
    .map((r) => r.hostname)
    .sort();

  return {
    totals: {
      hosts: rows.length,
      envs: envMap.size,
      // tablodaki env ile ad kalibinin celistigi sunucu sayisi (betik duzeltmesi yayilana kadar)
      envCorrected,
      services: svcMap.size,
      servicesUnlisted,
      nginxVersions: new Set(rows.map((r) => norm(r.nginx_version))).size,
      osVersions: new Set(rows.map((r) => norm(r.os))).size,
      cpuTotal: rows.reduce((a, r) => a + (Number.parseInt(r.cpu, 10) || 0), 0),
      memory: sumGiB(rows, 'memory'),
      diskNginx: sumGiB(rows, 'disk_usr_nginx'),
      diskWebLog: sumGiB(rows, 'disk_web_log')
    },
    byEnv,
    byService,
    // Satirlar DUZELTILMIS env ile (route bunlari gonderir; ham tablo satirlari degil)
    hosts: rows,
    versions: {
      nginx: distribution(rows, 'nginx_version'),
      os: distribution(rows, 'os'),
      kernel: distribution(rows, 'kernel'),
      architecture: distribution(rows, 'architecture'),
      metadata: distribution(rows, 'metadata_version')
    },
    resources: {
      cpu: distribution(rows, 'cpu'),
      memory: distribution(rows, 'memory'),
      diskNginx: distribution(rows, 'disk_usr_nginx'),
      diskWebLog: distribution(rows, 'disk_web_log'),
      configCount: distribution(rows, 'config_count'),
      serviceCount: distribution(rows, 'service_count')
    },
    other: {
      domain: distribution(rows, 'domain'),
      subnet: distribution(rows, 'subnet'),
      nginxUser: distribution(rows, 'nginx_user')
    }
  };
}

// EN YENI KAYIT ZAMANI (2026-12-07): source_last_update mssql'den Date nesnesi gelir. Eskiden
// dizi dogrudan .sort() ile siralaniyordu; Date'ler METIN olarak ("Wed Sep 23 ...") siralandigi
// icin en yeni degil haftanin gunu harfce en buyuk olan seciliyor, String(Date) de ekrana
// "Wed Sep 23 2026 10:" diye dusuyordu. Simdi zaman damgasiyla karsilastirilir ve ISO doner
// (surucu DATETIME'i UTC sayar; toISOString tablodaki duvar saatini aynen verir).
// Cozulemeyen deger yok sayilir; hic gecerli deger yoksa null.
// Metin gelirse ("2026-12-07 19:30:01") ayni duvar saati kurali icin UTC olarak okunur.
function zamanaCevir(d) {
  if (d instanceof Date) {
    return d;
  }
  if (typeof d !== 'string' || d.trim() === '') {
    return null;
  }
  const s = d.trim().replace(' ', 'T');
  return new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : s + 'Z');
}

function enYeniKayitZamani(degerler) {
  let enYeni = null;
  for (const d of degerler || []) {
    const t = zamanaCevir(d);
    if (t && !Number.isNaN(t.getTime()) && (!enYeni || t.getTime() > enYeni.getTime())) {
      enYeni = t;
    }
  }
  return enYeni ? enYeni.toISOString() : null;
}

module.exports = {
  summarizeNginxInventory,
  enYeniKayitZamani,
  _distribution: distribution,
  _toGiB: toGiB,
  _splitServices: splitServices,
  _UNKNOWN: UNKNOWN
};
