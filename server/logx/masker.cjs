// server/logx/masker.cjs - dis AI'ya gitmeden once kisisel veri maskeleme
// PII masking before log lines are sent to external AI APIs.
// All replacements are one-way: original data is never returned.
//
// Kurallar artik DB'den (logx_mask_rules) yuklenir ve admin tarafindan duzenlenebilir;
// asagidaki RULES sabiti yalnizca DB erisilemezken/yuklenmeden onceki fallback'tir
// (ilk kurulum seed'i mssql-setup.cjs MASK_RULES_SEED ile ayni). Kural SIRASI onemlidir:
// PHONE_GEN, TCKN'den sonra kosmali (cifte maskeleme onlenir).
'use strict';

const {
  bayraklariNormallestir,
  icIceSinirsizNiceleyici,
  davranisDenetle
} = require('./maske-deseni.cjs');
const { KEY_ERE, katla, degerAcik, maskText } = require('../server-hub/mask.cjs');

const RULES = [
  // Turkish TCKN (11 digits, starts with non-zero)
  { name: 'TCKN', re: /\b[1-9]\d{10}\b/g, tag: '[TCKN]' },
  // IBAN — TR format with or without spaces (TR33 0006 1005 1978 6457 8413 26)
  { name: 'IBAN', re: /\bTR\d{2}(?:[ -]?\d{4}){5}[ -]?\d{2}\b/gi, tag: '[IBAN]' },
  // IBAN — generic international (no spaces, 15-34 alphanum after 2 letter country code)
  { name: 'IBAN_INTL', re: /\b[A-Z]{2}\d{2}[0-9A-Z]{11,30}\b/g, tag: '[IBAN]' },
  // Card numbers (13-16 digits, optionally separated by space/dash)
  { name: 'CARD', re: /\b(?:\d[ -]?){13,16}\b/g, tag: '[CARD]' },
  // Bearer tokens / JWT (Authorization header values)
  { name: 'BEARER', re: /Bearer\s+[a-z0-9._~+/-]+=*/gi, tag: 'Bearer [TOKEN]' },
  // JWT standalone (three base64url segments)
  { name: 'JWT', re: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, tag: '[JWT]' },
  // Authorization header value
  // Sema (Basic / Bearer / ApiKey ...) VE degeri birlikte: eskiden yalniz sema siliniyordu, Basic'in
  // base64 kimligi (kullanici:parola) acik kaliyordu (2026-12-02).
  {
    name: 'AUTH_HDR',
    re: /Authorization:[ \t]*(?:[a-z]+[ \t]+)?[^\s,;]+/gi,
    tag: 'Authorization: [REDACTED]'
  },
  // Passwords in JSON/query-string patterns
  { name: 'PASSWORD', re: /("password"\s*:\s*)"[^"]*"/gi, tag: '$1"[REDACTED]"' },
  { name: 'PASSWORD2', re: /(password=)[^&\s]+/gi, tag: '$1[REDACTED]' },
  // E-mail addresses
  { name: 'EMAIL', re: /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/g, tag: '[EMAIL]' },
  // Turkish mobile numbers (+90 5xx xxx xx xx or 05xx...)
  {
    name: 'PHONE_TR',
    re: /(\+90|0)[\s-]?(5\d{2})[\s\-]?(\d{3})[\s\-]?(\d{2})[\s\-]?(\d{2})\b/g,
    tag: '[PHONE]'
  },
  // Generic phone-like (10+ consecutive digits not already matched by TCKN rule)
  // Intentionally placed AFTER TCKN to avoid double-masking
  { name: 'PHONE_GEN', re: /(?<!\d)\d{10,12}(?!\d)/g, tag: '[PHONE]' }
];

// ── DB'den yuklenen kural seti (cache) ────────────────────────────────────────
// null → DB henuz yuklenmedi (fallback: RULES sabiti)
let _dbRules = null;
// Guvenlik denetiminden gecemeyen DB kurallari (ad + sebep); admin ekrani bunu gosterir.
let _reddedilen = [];

// Kural deseni admin'den gelir ve her AI log satirina olay dongusunde uygulanir (2026-10-23):
//   - bayrak normallestirilir: `g` her zaman (yoksa replace yalniz ILK eslesmeyi maskeliyordu),
//     `y` atilir (eslesmeyi tek konuma baglar);
//   - yapisal (ic ice sinirsiz niceleyici) ve davranissal (worker'da sure sinirli) denetimden
//     gecemeyen kural UYGULANMAZ; felaket geri izleme butun portali kilitler.
// Ayrintilar: maske-deseni.cjs.
function compileRule(row) {
  const flags = bayraklariNormallestir(row.flags || 'g');
  const yapisal = icIceSinirsizNiceleyici(row.pattern);
  if (yapisal) {
    return { red: { name: row.name, sebep: yapisal } };
  }
  try {
    return {
      kural: { name: row.name, re: new RegExp(row.pattern, flags), tag: row.replacement },
      flags
    };
  } catch (e) {
    return { red: { name: row.name, sebep: `derlenemedi: ${e.message}` } };
  }
}

async function sinirliParalel(ogeler, esZaman, fn) {
  const sonuc = new Array(ogeler.length);
  let sira = 0;
  const isci = async () => {
    while (sira < ogeler.length) {
      const i = sira++;
      sonuc[i] = await fn(ogeler[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(esZaman, ogeler.length) }, isci));
  return sonuc;
}

async function reloadMaskRules() {
  const db = require('../db/index.cjs');
  const { rows } = await db.query(
    `SELECT name, pattern, flags, replacement, sort_order FROM logx_mask_rules WHERE enabled = 1 ORDER BY sort_order, id`
  );
  const reddedilen = [];
  const adaylar = [];
  for (const row of rows) {
    const c = compileRule(row);
    if (c.red) {
      reddedilen.push(c.red);
    } else {
      adaylar.push({ row, ...c });
    }
  }
  const sinamalar = await sinirliParalel(adaylar, 4, (a) =>
    davranisDenetle(a.row.pattern, a.flags)
  );
  const compiled = [];
  for (const [i, a] of adaylar.entries()) {
    if (sinamalar[i].ok) {
      compiled.push(a.kural);
    } else {
      reddedilen.push({ name: a.row.name, sebep: sinamalar[i].sebep });
    }
  }
  for (const r of reddedilen) {
    console.warn(`[Masker] kural UYGULANMIYOR (${r.name}):`, r.sebep);
  }
  _reddedilen = reddedilen;
  // Guvenlik: DB'de hic gecerli kural yoksa fallback sabit set kullanilmaya devam eder —
  // maskeleme hicbir kosulda tamamen devre disi kalmaz.
  _dbRules = compiled.length ? compiled : null;
  return compiled.length;
}

function reddedilenKurallar() {
  return _reddedilen.map((r) => ({ ...r }));
}

async function loadMaskRules() {
  try {
    const n = await reloadMaskRules();
    console.log(`[Masker] ${n} maskeleme kurali DB'den yuklendi.`);
  } catch (e) {
    console.warn("[Masker] kurallar DB'den yuklenemedi, sabit set aktif:", e.message);
  }
}

function activeRules() {
  return _dbRules || RULES;
}

/**
 * Mask a single string.
 * @returns {{ masked: string, counts: Record<string, number> }}
 */
function maskString(input) {
  if (typeof input !== 'string') {
    return { masked: String(input), counts: {} };
  }

  let text = input;
  const counts = {};

  for (const rule of activeRules()) {
    const matches = text.match(rule.re);
    if (matches && matches.length > 0) {
      counts[rule.name] = (counts[rule.name] || 0) + matches.length;
      text = text.replace(rule.re, rule.tag);
    }
  }

  return { masked: text, counts };
}

// SABIT KATMAN: adi belli sir degerleri (`-Dx.password=`, `--password x`, `"token":"x"`, `kullanici:x@sunucu`).
// Admin'in kural listesinden bagimsizdir ve ondan once kosar. Bearer en basta: `token: Bearer x` satirinda
// anahtar deseni yalniz semayi maskelerdi.
const BEARER = /\bBearer\s+[^\s,;"'\\]+/gi;
const JSON_SIR = new RegExp(
  `(${katla(KEY_ERE)}[^"\\\\]*\\\\*"\\s*:\\s*\\\\*")(?:[^"\\\\]|\\\\.)*`,
  'gi'
);

function sirlariMaskele(satir) {
  // Anahtar adi da '@' de yoksa desenlerin hicbiri eslesemez.
  if (degerAcik(satir) && !satir.includes('@')) {
    return satir;
  }
  return maskText(satir.replace(BEARER, 'Bearer [TOKEN]').replace(JSON_SIR, '$1***'));
}

/**
 * Mask an array of log lines (sabit sir katmani + kural listesi).
 * @param {string[]} lines
 * @returns {{ maskedLines: string[], totalMasked: number, countsByRule: Record<string, number> }}
 */
function maskLines(lines) {
  if (!Array.isArray(lines)) {
    return { maskedLines: [], totalMasked: 0, countsByRule: {} };
  }

  const maskedLines = [];
  const countsByRule = {};
  let totalMasked = 0;

  for (const line of lines) {
    const { masked, counts } = maskString(sirlariMaskele(String(line)));
    maskedLines.push(masked);
    for (const [rule, n] of Object.entries(counts)) {
      countsByRule[rule] = (countsByRule[rule] || 0) + n;
      totalMasked += n;
    }
  }

  return { maskedLines, totalMasked, countsByRule };
}

/** Cok satirli metin: satir satir maskelenir (bir satirin degeri sonrakini yutmaz). */
const maskBlock = (metin) => maskLines(metin.split('\n')).maskedLines.join('\n');

module.exports = {
  maskString,
  maskLines,
  maskBlock,
  loadMaskRules,
  reloadMaskRules,
  reddedilenKurallar,
  // Yalniz test: sabit (DB'siz) kurallar seed ile birebir ayni olmali (MD9).
  _SABIT_KURALLAR: RULES
};
