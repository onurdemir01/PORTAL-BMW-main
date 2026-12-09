// server/nginx-console/ratelimit.cjs — Nginx Hub › Rate Limit (2026-09-26, v2).
//
// KULLANICI DUZELTMESI: ilk surum yanlis kaynaktan besleniyordu.
//   * dbo.NginxRateLimitInventory = APIGW'lerdeki API location'larinin limitleri
//   * Istenen = TUM nginx sunucularindaki /usr/nginx/conf/rate_limits.conf degerleri
// Kullanici: "bunlar birbirinden komple farkli; tum Nginx'lerin taranmasini ve
// rate_limits.conf icindeki degerleri gormek istiyorum. Istersen nginx -T ciktisiyla
// runtime'da uygulanip uygulanmadigini da test edebilirsin."
//
// YENI JOB GEREKMEDI: nginx_audit zaten tum filoda `nginx -T` kosuyor (yani DOSYAYI degil
// CALISAN konfigurasyonu okuyor) ve limit_* direktiflerini dbo.Nginx_Audit_Settings'e
// yaziyor. Yani "tanimli mi" ile "runtime'da uygulaniyor mu" AYNI kaynaktan gelir.
//
// OOM DERSI (ilk surum): ekran ~50.000 location satirini tarayiciya yigiyordu ve sayfa
// cokuyordu. Bu surum SUNUCU BASINA tek satir uretir (~300 satir): soru zaten
// "hangi sunucuda hangi limit var", location basina dokum degil.
'use strict';

const TABLE = 'dbo.Nginx_Audit_Settings';
const LIMIT_FILE = '/usr/nginx/conf/rate_limits.conf';

// Estate standardi — bmw_nginx/configuration_delivery/files/rate_limits.conf.
// Ucu de http seviyesinde tanimlanir VE uygulanir; her server/location miras alir.
const ZONE_CATALOG = Object.freeze([
  {
    key: 'request_limit',
    kind: 'req',
    variable: '$binary_remote_addr',
    size: '20m',
    rate: '500r/s',
    burst: 200,
    nodelay: true,
    label: 'IP başına istek',
    desc: 'Aynı IP saniyede 500 istek (burst 200, nodelay)'
  },
  {
    key: 'server_limit',
    kind: 'req',
    variable: '$server_name',
    size: '50m',
    rate: '5000r/s',
    burst: 200,
    nodelay: true,
    label: 'Sunucu adı başına istek',
    desc: 'Bir vhost saniyede 5000 istek (burst 200, nodelay)'
  },
  {
    key: 'limit_connection_perip',
    kind: 'conn',
    variable: '$binary_remote_addr',
    size: '20m',
    conn: 200,
    label: 'IP başına eşzamanlı bağlantı',
    desc: 'Aynı IP en fazla 200 eşzamanlı bağlantı'
  }
]);

const DIRECTIVES = [
  'limit_req_zone',
  'limit_conn_zone',
  'limit_req',
  'limit_conn',
  'limit_req_status',
  'limit_conn_status'
];

// BILEREK KAPALI (2026-11-09, rate_limit_enabled). Kurulum / configuration_delivery / upgrade
// nginx.conf'taki `include /usr/nginx/conf/rate_limits.conf;` satirini yoruma alabilir. nginx -T
// yorumlu satiri GOSTERMEZ; "dosya kaybolmus" ile "bilerek kapatilmis" ancak ham nginx.conf'tan
// ayrilir. nginx_audit_analyze.py bunu her sunucu icin Nginx_Audit_Settings'e tek satir yazar
// (bmw_nginx/nginx_audit/README.md "Rate limit include durumu"):
//   conf_file=/usr/nginx/nginx.conf, context=http, directive=rate_limits_include,
//   value = enabled | disabled | missing. Satir yoksa = olculmedi (eski analiz surumu), "missing" DEGIL.
// Bunlar analizcinin HAM degerleridir; Portal'in kendi durum kodu (durum: 'kapali' ...) ayridir.
const INCLUDE_SIGNAL = 'rate_limits_include';
const INCLUDE_VALUES = new Set(['enabled', 'disabled', 'missing']);
// Eski analizci (b8f8148e9) degerleri: acik/kapali/yok. AWX'e eski zip gittiyse ya da eski tarihli
// tarama secilirse DB'de bu degerler olabilir; yenilerine cevrilir (yoksa kapali sunucu "eksik" gorunur).
const INCLUDE_ALIASES = Object.freeze({ acik: 'enabled', kapali: 'disabled', yok: 'missing' });
const SORGU_DIREKTIFLERI = [...DIRECTIVES, INCLUDE_SIGNAL];

// LITERAL IN (2026-11-13, SlowQuery): direktif listesi parametre (@x0..@x6) yerine SQL'e literal
// gomulur. Degerler kullanici girdisi DEGIL, kod sabitidir ve /^[a-z_]+$/ ile dogrulanir.
// Neden: filtrelenmis indeks (WHERE directive IN (...)) ancak literal listeyle eslesir (DBA onerisi
// P5); parametreli IN ile plan onu kullanamaz.
const DIREKTIF_RE = /^[a-z_]+$/;
for (const d of SORGU_DIREKTIFLERI) {
  if (!DIREKTIF_RE.test(d)) {
    throw new Error('ratelimit: gecersiz direktif sabiti ' + d);
  }
}
const DIREKTIF_IN = SORGU_DIREKTIFLERI.map((d) => `'${d}'`).join(',');
// Tarih listesi tarama basina tek satir tutan Hosts tablosundan (Settings 1,56M satir/gun).
const HOSTS_TABLE = 'dbo.Nginx_Audit_Hosts';

// HAM SATIR ONBELLEGI: anahtar = tarih + nginx_audit degisim belirteci (audit/nginx-audit-token.cjs).
// Belirtec ayniysa tarama degismemistir; ayni gunun ayni satirlari yeniden okunmaz. Belirtec
// okunamazsa onbellek kullanilmaz (her istek eskisi gibi okur). Satirlar salt okunur kullanilir.
const HAM_MAKS = 4;
const _ham = new Map();

async function hamSatirlar({ query, sql, effectiveDate }) {
  let tk = null;
  try {
    tk = await require('../audit/nginx-audit-token.cjs').nginxAuditToken(query);
  } catch {
    tk = null;
  }
  const anahtar = tk ? `${effectiveDate}|${tk}` : null;
  if (anahtar && _ham.has(anahtar)) {
    return _ham.get(anahtar);
  }
  const [setRes, datesRes] = await Promise.all([
    query(
      `SELECT host, conf_file, context, directive, value, reference_value, matches
         FROM ${TABLE}
        WHERE scan_date = @d AND directive IN (${DIREKTIF_IN})
        ORDER BY host, directive`,
      [{ name: 'd', type: sql.NVarChar(10), value: effectiveDate }]
    ),
    query(
      `SELECT DISTINCT TOP 30 CONVERT(varchar(10), scan_date, 23) AS d FROM ${HOSTS_TABLE} ORDER BY d DESC`
    )
  ]);
  const v = { setRows: setRes.recordset || [], dates: (datesRes.recordset || []).map((x) => x.d) };
  if (anahtar) {
    _ham.set(anahtar, v);
    while (_ham.size > HAM_MAKS) {
      _ham.delete(_ham.keys().next().value);
    }
  }
  return v;
}

const rx = {
  zone: /zone=([\w.-]+)(?::([0-9]+[kmg]?))?/i,
  rate: /rate=([0-9]+r\/[sm])/i,
  burst: /burst=([0-9]+)/i,
  firstWord: /^\s*(\S+)/
};

/** `$binary_remote_addr zone=request_limit:20m rate=500r/s` → {name,size,rate,variable} */
function parseReqZone(value) {
  const v = String(value || '');
  const z = rx.zone.exec(v);
  return {
    name: z ? z[1] : null,
    size: z?.[2] ? z[2] : null,
    rate: (rx.rate.exec(v) || [])[1] || null,
    variable: (rx.firstWord.exec(v) || [])[1] || null
  };
}

/** `limit_conn limit_connection_perip 200` → {name, conn} */
function parseConnApply(value) {
  const p = String(value || '')
    .trim()
    .split(/\s+/);
  return { name: p[0] || null, conn: p[1] != null && /^\d+$/.test(p[1]) ? Number(p[1]) : null };
}

/** `zone=request_limit burst=200 nodelay` → {name, burst, nodelay} */
function parseReqApply(value) {
  const v = String(value || '');
  const z = rx.zone.exec(v);
  return {
    name: z ? z[1] : null,
    burst: (rx.burst.exec(v) || [])[1] ? Number((rx.burst.exec(v) || [])[1]) : null,
    nodelay: /\bnodelay\b/i.test(v)
  };
}

/**
 * Sunucu basina durum. Uc ayri soruyu AYRI AYRI cevaplar:
 *   tanimli  — zone `nginx -T` ciktisinda var mi (limit_req_zone / limit_conn_zone)
 *   uygulanan— o zone GERCEKTEN uygulaniyor mu (limit_req / limit_conn)
 *   standart — deger estate standardiyla ayni mi
 * "Tanimli ama uygulanmamis" sessiz ve tehlikeli bir durumdur: zone bellekte durur,
 * hicbir istegi sinirlamaz. Bu yuzden ayri bir durum olarak gosterilir.
 */
function hostStatus(h, olculdu = true, hostDurum = null) {
  // SUNUCU DURUMU OLCUMU BASTIRIR (2026-09-26, kullanici). nginx kurulu degilse ya da
  // durum hic olculmediyse "limit eksik" DEMEK yanlistir: eksik olan limit degil, olcum.
  // Calisan ama duran bir nginx'te konfigurasyon okunabilir, o yuzden onu bastirmayiz -
  // degerleri gosteririz, ama ekran "su an uygulanmiyor" der.
  if (hostDurum === 'kurulumyok') {
    return { durum: 'kurulumyok', eksikler: [], farklar: [] };
  }
  if (hostDurum === 'configbozuk') {
    return { durum: 'configbozuk', eksikler: [], farklar: [] };
  }
  if (hostDurum === 'bilinmiyor') {
    return { durum: 'bilinmiyor', eksikler: [], farklar: [] };
  }
  // OLCULMEDI != EKSIK (2026-09-26). nginx_audit'in WATCH listesinde limit_req_zone /
  // limit_conn_zone / limit_req / limit_conn YOKTU; tabloda hic satir olmadigi icin ilk
  // surum TUM FILOYU "eksik" diye kirmiziya boyadi - oysa sunucularda limitler duruyordu.
  // Direktifler henuz taranmamissa hicbir iddiada BULUNMAYIZ.
  // KAPALI != EKSIK (2026-11-09): include yorumlu VE estate zone'larinin hicbiri ne tanimli ne
  // uygulaniyor -> bilincli secim. "Uc zone yok" tek basina yetmez (dosya kaybolmus olabilir);
  // "include yorumlu" tek basina yetmez (zone'lar baska dosyadan gelebilir, o zaman olculur).
  const zones = h.zones || {};
  const applied = h.applied || {};
  if (h.include === 'disabled' && ZONE_CATALOG.every((z) => !zones[z.key] && !applied[z.key])) {
    return { durum: 'kapali', eksikler: [], farklar: [] };
  }
  if (!olculdu) {
    return { durum: 'bilinmiyor', eksikler: [], farklar: [] };
  }
  const eksikler = [];
  const farklar = [];
  for (const z of ZONE_CATALOG) {
    const tanim = zones[z.key];
    if (!tanim) {
      eksikler.push(`${z.key} tanımlı değil`);
      continue;
    }
    const uyg = applied[z.key];
    if (!uyg) {
      eksikler.push(`${z.key} tanımlı ama UYGULANMIYOR`);
      continue;
    }
    if (z.kind === 'req') {
      if (z.rate && tanim.rate && tanim.rate !== z.rate) {
        farklar.push(`${z.key} rate=${tanim.rate} (standart ${z.rate})`);
      }
      if (z.burst != null && uyg.burst != null && uyg.burst !== z.burst) {
        farklar.push(`${z.key} burst=${uyg.burst} (standart ${z.burst})`);
      }
      if (z.nodelay && uyg.nodelay === false) {
        farklar.push(`${z.key} nodelay YOK`);
      }
    } else if (z.conn != null && uyg.conn != null && uyg.conn !== z.conn) {
      farklar.push(`${z.key} ${uyg.conn} bağlantı (standart ${z.conn})`);
    }
  }
  // Satir HIC yoksa sebep yazilir: toggle satiri eklemez, elle duzeltilmesi gerekir.
  if (eksikler.length && h.include === 'missing') {
    eksikler.unshift("nginx.conf'ta rate_limits.conf include satırı yok");
  }
  const durum = (() => {
    if (eksikler.length) {
      return 'eksik';
    }
    if (farklar.length) {
      return 'farkli';
    }
    return 'standart';
  })();
  return { durum, eksikler, farklar };
}

async function loadRateLimits({ scanDate, suz } = {}) {
  const { query, sql } = require('../inventory/mssql.cjs');

  // Varsayilan tarih Hosts'tan (tarama basina host satiri; tarih listesiyle ayni kaynak). Settings'te
  // MAX(scan_date) IX_Nginx_Audit_Settings_scan yoksa (1M+ satirda otomatik yaratilmaz) tam tarama.
  const dRes = await query(
    scanDate
      ? `SELECT CONVERT(varchar(10), CAST(@d AS DATE), 23) AS d`
      : `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM ${HOSTS_TABLE}`,
    scanDate ? [{ name: 'd', type: sql.NVarChar(10), value: scanDate }] : []
  );
  const effectiveDate = dRes.recordset?.[0]?.d || null;
  if (!effectiveDate) {
    return {
      ok: true,
      scanDate: null,
      availableDates: [],
      hosts: [],
      summary: emptySummary(),
      catalog: { file: LIMIT_FILE, zones: ZONE_CATALOG }
    };
  }

  const ham = await hamSatirlar({ query, sql, effectiveDate });

  const byHost = new Map();
  const al = (host) => {
    if (!byHost.has(host)) {
      byHost.set(host, {
        host,
        zones: {},
        applied: {},
        files: new Set(),
        status: null,
        mismatch: 0,
        raw: [],
        include: null
      });
    }
    return byHost.get(host);
  };

  for (const r of ham.setRows) {
    const h = al(r.host);
    // Include sinyali bir nginx -T direktifi DEGIL: zone ayristirmasina, dosya listesine ve
    // "nginx -T ciktisindaki limit direktifleri" detayina girmez. Sapma sayisi audit ile ayni.
    if (r.directive === INCLUDE_SIGNAL) {
      const ham = String(r.value || '')
        .trim()
        .toLowerCase();
      const iv = Object.hasOwn(INCLUDE_ALIASES, ham) ? INCLUDE_ALIASES[ham] : ham;
      h.include = INCLUDE_VALUES.has(iv) ? iv : null;
      if (r.matches === false || r.matches === 0) {
        h.mismatch += 1;
      }
      continue;
    }
    if (r.conf_file) {
      h.files.add(r.conf_file);
    }
    if (r.matches === false || r.matches === 0) {
      h.mismatch += 1;
    }
    const v = r.value || '';
    switch (r.directive) {
      case 'limit_req_zone': {
        const z = parseReqZone(v);
        if (z.name) {
          h.zones[z.name] = { kind: 'req', ...z, file: r.conf_file, context: r.context };
        }
        break;
      }
      case 'limit_conn_zone': {
        const z = parseReqZone(v);
        if (z.name) {
          h.zones[z.name] = { kind: 'conn', ...z, file: r.conf_file, context: r.context };
        }
        break;
      }
      case 'limit_req': {
        const a = parseReqApply(v);
        if (a.name) {
          h.applied[a.name] = { kind: 'req', ...a, context: r.context };
        }
        break;
      }
      case 'limit_conn': {
        const a = parseConnApply(v);
        if (a.name) {
          h.applied[a.name] = { kind: 'conn', ...a, context: r.context };
        }
        break;
      }
      default:
        // limit_*_status: ekranda ayrica gosterilmiyor
        break;
    }
    // Ham satirlar yalnizca DETAY icin tutulur; sunucu basina en fazla 20 satir - ekran
    // bir sunucuyu acinca gosterir, listeye HEPSI birden gonderilmez (OOM dersi).
    // nginx_audit_analyze.py, referansta olup sunucuda bulunmayan direktif icin SENTETIK
    // bir satir yazar: conf_file bos, value bos, reference_value standart deger. Bu bir
    // OLCUM degil, bir YOKLUK kaydidir - degeri bos oldugu icin yukarida zone olarak
    // ayristirilmaz (sahte "standart" uretmez), ama detayda bos satir gibi gorunmesin.
    const sentetik = !r.conf_file && !v;
    if (h.raw.length < 20) {
      h.raw.push({
        file: r.conf_file || (sentetik ? '(sunucuda yok)' : ''),
        context: r.context,
        directive: r.directive,
        value: sentetik ? `— referansta: ${r.reference_value || ''}` : v,
        matches: r.matches === true || r.matches === 1
      });
    }
  }

  // Filodaki HICBIR sunucuda zone/uygulama satiri yoksa: direktifler taranmamis demektir
  // (eski nginx_audit surumu). Tek tek sunucularda eksiklik ARAMAYIZ.
  // Include sinyali de OLCUM sayilir: sinyali yazan analiz surumu limit direktiflerini de
  // tarar. Tum filoda include kapaliyken zone satiri hic olmaz; sinyal sayilmasaydi ekran
  // "nginx_audit surumu henuz kosmamis" derdi (yanlis).
  const olculdu = [...byHost.values()].some(
    (h) => Object.keys(h.zones).length > 0 || Object.keys(h.applied).length > 0 || h.include != null
  );

  // SUNUCU DURUMLARI: nginx kurulu degilse o sunucunun HIC ayar satiri olmaz ve eski
  // surumde listeden TAMAMEN dusuyordu - "sorun yok" gibi gorunuyordu. Artik host
  // listesi Nginx_Audit_Hosts'tan gelir; ayar satiri olmayan sunucu da sebebiyle cikar.
  const { loadHostStates } = require('../audit/nginx-host-state.cjs');
  let durumlar = new Map();
  try {
    durumlar = await loadHostStates({ query, sql, scanDate: effectiveDate });
  } catch (e) {
    console.warn('[ratelimit] sunucu durumlari okunamadi:', e.message);
  }
  for (const [host] of durumlar) {
    if (!byHost.has(host)) {
      al(host);
    }
  }

  // suz: eski (kapatilmis) sunuculari ozetten ONCE duser (eski-sunucu.cjs; Nginx Hub).
  const tumHosts = [...byHost.values()];
  const hosts = (typeof suz === 'function' ? suz(tumHosts) : tumHosts)
    .map((h) => {
      const d = durumlar.get(String(h.host || '').toUpperCase()) || null;
      const st = hostStatus(h, olculdu, d ? d.durum : null);
      return {
        host: h.host,
        env: envOfHost(h.host),
        // Ayri gercekler, ayri alanlar: "kurulu mu", "calisiyor mu", "konfigurasyon gecerli mi".
        kurulu: d ? d.durum !== 'kurulumyok' : null,
        calisiyor: (() => {
          if (d) {
            if (d.runState === 'running') {
              return true;
            }
            if (d.runState === 'stopped') {
              return false;
            }
            return null;
          }
          return null;
        })(),
        hostDurum: d ? d.durum : 'bilinmiyor',
        hostDurumLabel: d ? d.label : 'ölçülmedi',
        hostDurumHint: d ? d.hint : 'Bu sunucu için tarama kaydı yok.',
        hostDurumMsg: d ? d.statusMsg || d.runMsg || null : null,
        // Estate zone'larinin OZETI: ekranda sutun olarak gosterilir.
        requestRate: h.zones.request_limit?.rate || null,
        serverRate: h.zones.server_limit?.rate || null,
        connLimit: h.applied.limit_connection_perip?.conn ?? null,
        applied: Object.keys(h.applied),
        zoneCount: Object.keys(h.zones).length,
        // rate_limits.conf gercekten yuklenmis mi (nginx -T dokumu bu dosyayi gosteriyor mu)
        fileLoaded: [...h.files].some((f) => String(f || '').includes('rate_limits.conf')),
        // nginx.conf'taki include satiri (ham): enabled | disabled | missing; null = olculmedi (eski analiz).
        rateLimitInclude: h.include,
        mismatch: h.mismatch,
        durum: st.durum,
        eksikler: st.eksikler,
        farklar: st.farklar,
        detay: h.raw
      };
    })
    .sort((a, b) => a.host.localeCompare(b.host));

  const ozet = summarize(hosts);
  return {
    ok: true,
    scanDate: effectiveDate,
    availableDates: ham.dates,
    hosts,
    summary: summarize(hosts),
    // Bilgi (uyari degil): kac sunucuda rate limit bilerek kapali.
    kapaliMessage: kapaliMesaji(ozet),
    catalog: { file: LIMIT_FILE, zones: ZONE_CATALOG },
    // Ekran bunu gorursa "eksik" DEMEZ, "henuz olculmedi" der.
    directivesMissing: !olculdu && hosts.length > 0,
    message:
      !olculdu && hosts.length > 0
        ? "Bu taramada limit direktifleri yok: nginx_audit'in WATCH listesine limit_req_zone / " +
          'limit_conn_zone / limit_req / limit_conn eklendi, ama o sürüm henüz koşmamış. ' +
          'Sunucularda limit OLMADIĞI anlamına GELMEZ.'
        : undefined
  };
}

// ORTAM, SUNUCU ADINDAN OKUNUR (2026-09-26, kullanici kurali):
// "sunucunun sayilardan onceki ilk harf P ise Production, Q-T-D ise Non-Production".
//
// Onceki surum bir on-ek kalibiydi (`^ORNGX?P|^ORRVP`) ve UYDURMAYDI: ORNGXAP32 kalibi
// tutmuyordu (ORNGX + optional X + P), ORNGXQ01 hic taninmiyordu. Ikisi de "DIGER"
// olarak dusuyordu - yani ekran, adindan ortami OKUNABILEN sunucular icin "bilmiyorum"
// diyordu. Kural artik tek ve net: SAYILARDAN HEMEN ONCEKI HARF.
//
//   ORNGXP40 -> P   Production      ORRVPAP01 -> P   Production
//   ORNGXAP34 -> P  Production      ORNGXT33  -> T   Non-Production
//   ORNGXQ01 -> Q   Non-Production  ORNGXD01  -> D   Non-Production
//
// DIGER yalnizca adi bu kalibi hic tutmayan sunucu icin kalir (harf+sayi degil). Bu bir
// tahmin degil, "olcemedim" demektir.
const ENV_HARF = { P: 'Production', Q: 'Non-Production', T: 'Non-Production', D: 'Non-Production' };

function envOfHost(host) {
  const h = String(host || '')
    .trim()
    .toUpperCase();
  // Sondaki sayi grubu ve ondan hemen onceki harf.
  const m = /^([A-Z]+)(\d+)[A-Z]*$/.exec(h);
  if (!m) {
    return 'DIGER';
  }
  return ENV_HARF[m[1].slice(-1)] || 'DIGER';
}

function emptySummary() {
  return {
    hosts: 0,
    standart: 0,
    farkli: 0,
    eksik: 0,
    kapali: 0,
    bilinmiyor: 0,
    kurulumyok: 0,
    calismiyor: 0,
    configbozuk: 0,
    dosyaYuklenmemis: 0,
    byEnv: {},
    rates: []
  };
}

/** Bilerek kapali sunucu varsa bilgi metni (uyari degil); yoksa undefined. */
function kapaliMesaji(s) {
  if (!s?.kapali) {
    return undefined;
  }
  const hepsi = s.kapali === s.hosts;
  return (
    `${hepsi ? 'Tüm sunucularda' : s.kapali + ' sunucuda'} rate limit bilerek kapatılmış: ` +
    "nginx.conf'ta rate_limits.conf include satırı yorumlu (#include). Bu sunucular eksik sayılmaz. " +
    "Yeniden açmak için configuration_delivery'de rate_limit_enabled = true."
  );
}

function summarize(hosts) {
  const s = emptySummary();
  s.hosts = hosts.length;
  const rate = new Map();
  for (const h of hosts) {
    s[h.durum] += 1;
    // Bilerek kapali sunucuda rate_limits.conf'un yuklenmemesi beklenen sonuctur; "dosya
    // yuklu degil" (kaybolmus) sayacina girmez, kendi sayacinda (kapali) sayilir.
    if (!h.fileLoaded && h.durum !== 'kapali') {
      s.dosyaYuklenmemis += 1;
    }
    const e = (s.byEnv[h.env] = s.byEnv[h.env] || {
      hosts: 0,
      standart: 0,
      farkli: 0,
      eksik: 0,
      kapali: 0,
      bilinmiyor: 0,
      kurulumyok: 0,
      calismiyor: 0,
      configbozuk: 0
    });
    // "Calismiyor" bir DURUM degil bir BAYRAK: limit degerleri yine olculmustur, ama
    // su an uygulanmiyor. Ayri sayilir ki ozet "her sey standart" demesin.
    if (h.calisiyor === false && h.durum !== 'kurulumyok') {
      s.calismiyor += 1;
    }
    e.hosts += 1;
    e[h.durum] += 1;
    const k = `${h.requestRate || '—'} / ${h.serverRate || '—'}`;
    rate.set(k, (rate.get(k) || 0) + 1);
  }
  // Filoda kac FARKLI limit kombinasyonu var: tek satirda "filo tek tip mi" cevabi.
  s.rates = [...rate.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => ({ combo: k, hosts: n }));
  return s;
}

function csvField(v) {
  const t = v == null ? '' : String(v);
  return /[";\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
}

/** Rapor: sunucu basina tek satir (TR Excel: noktali virgul + UTF-8 BOM). */
function toCsv(hosts, scanDate) {
  const head = [
    'Tarama',
    'Sunucu',
    'Ortam',
    'IP istek limiti/kullanıcı başına',
    'Sunucu limiti',
    'Concurrent bağlantı limiti/kullanıcı başına',
    'Uygulanan zone sayısı',
    'rate_limits.conf yüklü',
    'Durum',
    'Eksikler',
    'Farklar'
  ];
  const lines = [head.join(';')];
  for (const h of hosts) {
    lines.push(
      [
        scanDate,
        h.host,
        h.env,
        h.requestRate,
        h.serverRate,
        h.connLimit,
        h.applied.length,
        (() => {
          if (h.fileLoaded) {
            return 'evet';
          }
          if (h.durum === 'kapali') {
            return 'hayır (bilerek kapalı)';
          }
          return 'HAYIR';
        })(),
        {
          standart: 'standart',
          farkli: 'FARKLI',
          eksik: 'EKSİK',
          kapali: 'Kapalı (bilerek)',
          bilinmiyor: 'ölçülmedi',
          kurulumyok: 'NGINX KURULU DEĞİL',
          calismiyor: 'nginx ÇALIŞMIYOR',
          configbozuk: 'KONFİGÜRASYON GEÇERSİZ'
        }[h.durum] +
          (h.calisiyor === false && h.durum !== 'kurulumyok' ? ' (nginx çalışmıyor)' : ''),
        h.eksikler.join(' | '),
        h.farklar.join(' | ')
      ]
        .map(csvField)
        .join(';')
    );
  }
  // BOM Excel icin GEREKLI, ama KACISLA yazilir: kaynakta literal olarak durdugunda
  // gorunmez bir karakterdir ve kopyala-yapistirda sessizce kaybolur ya da cogalir.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

module.exports = {
  loadRateLimits,
  summarize,
  toCsv,
  csvField,
  envOfHost,
  hostStatus,
  ENV_HARF,
  kapaliMesaji,
  parseReqZone,
  parseReqApply,
  parseConnApply,
  ZONE_CATALOG,
  LIMIT_FILE,
  DIRECTIVES,
  TABLE,
  INCLUDE_SIGNAL,
  SORGU_DIREKTIFLERI
};
