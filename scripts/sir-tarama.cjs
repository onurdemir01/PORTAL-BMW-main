// scripts/sir-tarama.cjs — sir ve parola arar; eklenen dosyalarda yasak dosya arar (kalite kapisi K0, K18).
//   node scripts/sir-tarama.cjs --tum             push oncesi / CI (K18): izlenen TUM dosyalar
//   node scripts/sir-tarama.cjs --staged          commit oncesi: sahnelenen fark (pre-commit)
//   node scripts/sir-tarama.cjs --aralik A..B     CI: PR / push araligindaki fark
//   node scripts/sir-tarama.cjs --mesaj <dosya>   commit mesaji (commit-msg)
//   node scripts/sir-tarama.cjs --metin <dosya>   CI (K22): PR basligi / govdesi (# satirlari DAHIL)
//
// Repo PUBLIC: giren sir geri alinamaz (gecmis yazimi gerekir). Bu tarama son savunma degil ilk
// savunmadir; gitleaks kuruluysa --staged ayrica onu da kosturur.
//
// TEK SINIF (2026-12-02): her desen HER dosyada aranir; test, fikstur, belge, betik ayrimi yoktur.
// Kurumsal Sonar testlerdeki sahte parolalari da guvenlik bulgusu sayar ("asla parola olmamali");
// testlerin istedigi sir bicimli girdi calisma aninda uretilir (server/__tests__/fixtures/sahte-sir.cjs).
// Desenler Sonar'in sabit parola (S2068), sabit sir (S6418) ve sir ifsasi kurallarina yaklastirildi.
// --tum izlenen TUM dosyalari tarar (kalite kapisi K18; push oncesi ve CI).
'use strict';

const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');
const { aracYolu } = require('./arac-yolu.cjs');

// Bicimi kendini ele veren belirtecler ve anahtarlar: deger ne olursa olsun bulgudur.
const KESIN = [
  ['AWS erisim anahtari', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub belirteci', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ['Slack belirteci', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Google API anahtari', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['imzali adres (sig=)', /[?&]sig=[A-Za-z0-9%_-]{20,}/],
  ['ozel anahtar', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/]
];

// Parola sozcukleri (Sonar S2068 credentialWords + Turkce karsiliklari) ve sir sozcukleri (S6418).
// `pass` yalniz tek sozcukken (OCP_PASS, become_pass, keystore.pass; bypass / passThrough degil).
const PAROLA = String.raw`(?:password|passwd|pwd|passphrase|parola|sifre|şifre|(?<![a-z])pass(?![a-z]))`;
const SIR = String.raw`(?:secret|token|api[_-]?key|access[_-]?key|private[_-]?key|belirte[cç]|gizli|(?<![a-z])sir)`;
// Ortam degiskeni ADI sayilan degerlerin sozcukleri (DB_PASSWORD, SONAR_TOKEN): yalniz Ingilizce.
const AD_SOZ = String.raw`(?:PASSWORD|PASSWD|PWD|PASSPHRASE|SECRET|TOKEN|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY)`;
// Ad: harf / rakam / _ . - ; yolun ya da base64 blogunun parcasi olamaz (onunde / \ + yok).
// Parola sozcugu adin ICINDE olabilir (dbPassword, password_hash: S2068 gibi); sir sozcugu adin
// SONUNDA olmali (apiToken, AWX_1_TOKEN, client_secret evet; tokenOwner, token_prefixes hayir).
const AD_SONU = { sonda: String.raw`(?![\w])`, icinde: String.raw`[\w.-]*` };
const AD = (soz, sonda) =>
  String.raw`(?<![\w.$/\\+-])([\w.-]*${soz}${sonda ? AD_SONU.sonda : AD_SONU.icinde})`;
// ad: "deger" | ad = 'deger' | "ad": `deger` (tirnakli sabit).
const ATAMA = (soz, sonda) =>
  new RegExp(`${AD(soz, sonda)}["']?\\s*[:=]\\s*(["'\`])((?:(?!\\2).)*)\\2`, 'giu');
// ad=deger (bosluksuz; komut satiri, adres sorgusu, baglanti dizgisi, JVM -D bayragi, yapilandirma).
// Degerin onundeki kacisli tirnak atlanir: password=\"***\" -> ***.
const DIZGIDE = (soz, sonda) =>
  new RegExp(`${AD(soz, sonda)}=(?:\\\\*["'\`])?([^\\s"'\`&;,)<>|\\\\]+)`, 'giu');

// ***, ***gizli*** (maske ciktisi), xxxx, ..., <parola>, [GIZLENDI], [], {}
const MASKE_YER_TUTUCU = [
  /^\*+$/,
  /^\*{3}[^*]*\*{3}$/,
  /^x{3,}$/i,
  /^\.{3}$/,
  /^<[^<>]*>$/,
  /^\[[A-Z_ ]*\]$/,
  /^\{\}$/
];

/** Deger dinamik ya da yer tutucu mu? (sablon / degisken acilimi / maske). Saf islev. */
function yerTutucuMu(v) {
  if (/^[\s,;)\]}]/.test(String(v))) {
    return true;
  } // iki sabitin arasi: ['password=', 'token: "']
  const d = String(v).trim();
  if (d === '') {
    return true;
  }
  if (/\$\{|\{\{|^\$[A-Za-z_(]|^%[A-Za-z_]+%$/.test(d)) {
    return true;
  } // ${x}, {{ x }}, $X, %X%
  if (/^(?:\{[^{}]*\}|%[sd]|%\(\w+\)s|…)$/.test(d)) {
    return true;
  } // bicim yeri: {0}, {%s}, %s, %(ad)s, …
  return MASKE_YER_TUTUCU.some((re) => re.test(d));
}

/**
 * Deger bir ad mi (sir degil)? Kimlik sozcugunun kendisi ('password'), HTML autocomplete belirteci
 * ('current-password'), ortam degiskeni adi ('DB_PASSWORD') ya da bosluk iceren metin (ekran etiketi).
 */
function adMi(v) {
  const d = String(v).trim();
  if (/\s/.test(d)) {
    return true;
  }
  if (/^(?:\/|\.\/|https?:\/\/)/.test(d)) {
    return true;
  } // yol ya da adres (/api/.../tokens)
  if (/^(?:true|false|yes|no|on|off|null|undefined)$/i.test(d)) {
    return true;
  } // ALLOW_WEAK_LOCAL_PASS=true
  // Turkce 'gizli' / 'sir' deger olarak paroladir (parola alaninda 'gizli' degeri); etiket sayilmaz.
  if (
    new RegExp(`^(?:${PAROLA}|${AD_SOZ}|(?:current|new)-password|one-time-code)$`, 'iu').test(d)
  ) {
    return true;
  }
  return /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(d) && new RegExp(AD_SOZ).test(d);
}

// Sir sozcukleri kod adlarinda cok gecer (token: 'write', tokenTipi: 'Bearer'): yalniz sir GIBI deger
// (harf + rakam birlikte ve 8+ karakter, ya da 16+ karakter) bulgudur. Parola sozcuklerinde kosul yok.
// Duzenli ifade / kod parcasi ('(pass|pwd|secret)') sir degildir.
const SIR_GIBI = (v) =>
  !/[()|[\]{}]/.test(v) &&
  ((/\d/.test(v) && /[A-Za-z]/.test(v) && v.length >= 8) || v.length >= 16);

/** Basic degeri gercekten "kullanici:parola" mi (base64 cozulur, iki nokta, yazdirilabilir)? */
function basicMi(v) {
  const c = Buffer.from(v, 'base64').toString('utf8');
  return /^[\x20-\x7e]+:[\x20-\x7e]+$/.test(c) && !yerTutucuMu(c.split(':').slice(1).join(':'));
}

/** @type {Array<[string, RegExp, number, (v: string) => boolean]>} */
const DEGERLI = [
  ['parola atamasi', ATAMA(PAROLA), 3, () => true],
  ['parola (ad=deger)', DIZGIDE(PAROLA), 2, () => true],
  ['sir / belirtec atamasi', ATAMA(SIR, true), 3, SIR_GIBI],
  ['sir / belirtec (ad=deger)', DIZGIDE(SIR, true), 2, SIR_GIBI],
  // Komut satiri bayragi bosluklu: stopServer.sh -password <deger>, --pwd <deger>.
  [
    'parola (komut bayragi)',
    new RegExp(`(?<![\\w-])-{1,2}${PAROLA}\\s+([^\\s"'\`]+)`, 'giu'),
    1,
    // Duz yazida bayrak adi gecer ("--password var"): yalniz rakam iceren deger bulgudur.
    (v) => !v.startsWith('-') && /\d/.test(v)
  ],
  // XML / yapilandirma: <password>***</password>, name="...Password" value="***".
  [
    'parola (XML ogesi)',
    new RegExp(`<(${'[\\w.:-]*'}${PAROLA}[\\w.:-]*)>([^<]+)</`, 'giu'),
    2,
    () => true
  ],
  [
    'parola (ad / deger ozniteligi)',
    new RegExp(
      `name=\\\\?["'][^"']*${PAROLA}[^"']*\\\\?["'][^>]*?value=\\\\?["']([^"'\\\\]*)`,
      'giu'
    ),
    1,
    () => true
  ],
  // HTTP Basic: base64("kullanici:parola").
  ['Basic kimlik bilgisi', /\bBasic\s+([A-Za-z0-9+/]{8,}={0,2})(?![A-Za-z0-9+/=])/g, 1, basicMi],
  ['adreste kimlik bilgisi', /:\/\/[\p{L}\p{N}._%+~-]+:([^@\s/'"`]+)@/gu, 1, () => true],
  ['Bearer belirteci', /\bBearer\s+([A-Za-z0-9._~+/-]{24,})/g, 1, () => true],
  // 2026-12-21: sir sozcugu adin sonunda degil, ORTAM eki onde
  // (INSTANA_API_TOKEN_PROD, API_KEY_NONPROD, SECRET_2). Ek yalniz ortam / sira: TOKEN_YOLU gibi ad degil.
  [
    'sir / belirtec atamasi (ortam ekli ad)',
    new RegExp(
      `(?<![\\w])[A-Z0-9_]*${AD_SOZ}(?:_(?:PROD|NONPROD|PRD|PREPROD|DEV|TEST|QA|UAT|STG|STAGE|LIVE|\\d+))+["']?\\s*[:=]\\s*["']?([^\\s"'\`#,;]+)`,
      'gu'
    ),
    1,
    SIR_GIBI
  ],
  // Adreste belirtec parametresi: dugum / servis adreslerindeki ?auth= / ?apikey= anahtardir.
  [
    'adreste belirtec parametresi',
    /[?&](?:auth|api_?key|apikey|access_token|token)=([a-z0-9._~%+/-]{20,})/gi,
    1,
    SIR_GIBI
  ]
];

// Eklenmesi yasak dosyalar (yol). .env.example serbest.
const YASAK_DOSYA = [
  [/\.har$/i, 'HAR kaydi (oturum cerezi, parola, kisisel veri tasir)'],
  [/(^|\/)\.env(\.[^/]*)?$/, 'ortam dosyasi'],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, 'anahtar / sertifika deposu'],
  [/(^|\/)id_(rsa|ecdsa|ed25519)$/, 'SSH ozel anahtari']
];
const YASAK_ISTISNA = /(^|\/)\.env\.example$/;

/** Tek satir -> bulgu adlari (deger dondurulmez). Saf islev. */
function satirTara(ham) {
  // Dizgi icindeki kacis dizileri ayrac sayilir: 'TASK [x]\\npassword=...' satir basinda paroladir.
  const satir = String(ham).replace(/\\[ntr]/g, ' ');
  const out = [];
  for (const [ad, re] of KESIN) {
    if (re.test(satir)) {
      out.push(ad);
    }
  }
  for (const [ad, re, grup, kosul] of DEGERLI) {
    re.lastIndex = 0;
    for (const m of satir.matchAll(re)) {
      const v = m[grup];
      // Uclu ifadenin dali (`tur ? 'password' : 'text'`) atama degildir.
      if (/\?\s*["'`]?$/.test(satir.slice(0, m.index))) {
        continue;
      }
      // Durum kodu PASS (CIS / test sonucu: `PASS: 'success'`) parola anahtari degildir.
      if (grup > 1 && m[1] === 'PASS') {
        continue;
      }
      if (!yerTutucuMu(v) && !adMi(v) && kosul(v)) {
        out.push(ad);
        break;
      }
    }
  }
  return out;
}

/** Dosya yolu yasak mi? -> sebep ya da null. Saf islev. */
function dosyaYasak(yol) {
  if (YASAK_ISTISNA.test(yol)) {
    return null;
  }
  const hit = YASAK_DOSYA.find(([re]) => re.test(yol));
  return hit ? hit[1] : null;
}

/** `git diff -U0` ciktisi -> eklenen satirlar [{ dosya, satir, metin }]. Saf islev. */
function farkAyristir(fark) {
  const satirlar = [];
  let dosya = null;
  let no = 0;
  for (const s of String(fark).split('\n')) {
    if (s.startsWith('+++ ')) {
      dosya = s === '+++ /dev/null' ? null : s.replace(/^\+\+\+ b\//, '');
    } else if (s.startsWith('@@')) {
      const m = /\+(\d+)/.exec(s);
      no = m ? Number(m[1]) : 0;
    } else if (dosya && s.startsWith('+')) {
      satirlar.push({ dosya, satir: no, metin: s.slice(1) });
      no += 1;
    }
  }
  return satirlar;
}

/** Fark metni + eklenen dosya listesi -> bulgular. Saf islev. */
function farkTara(fark, eklenenDosyalar = []) {
  const bulgular = [];
  for (const yol of eklenenDosyalar) {
    const sebep = dosyaYasak(yol);
    if (sebep) {
      bulgular.push({ dosya: yol, satir: 0, ad: `yasak dosya: ${sebep}` });
    }
  }
  for (const { dosya, satir, metin } of farkAyristir(fark)) {
    for (const ad of satirTara(metin)) {
      bulgular.push({ dosya, satir, ad });
    }
  }
  return bulgular;
}

const git = (args) =>
  execFileSync(aracYolu('git'), args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const metinMi = (buf) => !buf.subarray(0, 8192).includes(0);

/** Metin -> [{ satir, ad }] (deger dondurulmez). Saf islev. */
function metinTara(metin) {
  const bulgular = [];
  String(metin)
    .split('\n')
    .forEach((s, i) => {
      for (const ad of satirTara(s)) {
        bulgular.push({ satir: i + 1, ad });
      }
    });
  return bulgular;
}

/** Izlenen TUM dosyalar: yasak dosya + her satir. */
function tumAgac() {
  const bulgular = [];
  const dosyalar = git(['ls-files', '-z']).split('\0').filter(Boolean);
  for (const dosya of dosyalar) {
    const sebep = dosyaYasak(dosya);
    if (sebep) {
      bulgular.push({ dosya, satir: 0, ad: `yasak dosya: ${sebep}` });
    }
    let buf;
    try {
      buf = fs.readFileSync(dosya);
    } catch {
      continue; // izlenen ama calisma agacinda silinmis dosya: git kendi gosterir
    }
    if (!metinMi(buf)) {
      continue;
    }
    for (const b of metinTara(buf.toString('utf8'))) {
      bulgular.push({ dosya, ...b });
    }
  }
  return { bulgular, baglam: `${dosyalar.length} izlenen dosya` };
}

function rapor(bulgular, baglam) {
  if (!bulgular.length) {
    console.log(`[sir-tarama] temiz (${baglam}).`);
    return 0;
  }
  console.error(
    `[sir-tarama] KIRMIZI (${baglam}): ${bulgular.length} bulgu. Degerler yazdirilmaz.`
  );
  for (const b of bulgular.slice(0, 400)) {
    console.error(`  - ${b.dosya}${b.satir ? ':' + b.satir : ''}  ${b.ad}`);
  }
  console.error(
    '  Sir ise: commit etme, degeri dondur (rotate). Belgede / ornekte: ${DEGISKEN} / <...> / ***.\n' +
      '  Testte: sahte degeri calisma aninda uret (server/__tests__/fixtures/sahte-sir.cjs).'
  );
  return 1;
}

function main(argv) {
  if (argv.includes('--tum')) {
    const { bulgular, baglam } = tumAgac();
    return rapor(bulgular, baglam);
  }
  if (argv.includes('--metin')) {
    const yol = argv[argv.indexOf('--metin') + 1];
    const bulgular = metinTara(fs.readFileSync(yol, 'utf8')).map((b) => ({
      dosya: 'PR metni',
      ...b
    }));
    return rapor(bulgular, 'PR metni');
  }
  if (argv.includes('--mesaj')) {
    const yol = argv[argv.indexOf('--mesaj') + 1];
    const metin = fs.readFileSync(yol, 'utf8');
    const bulgular = [];
    metin.split('\n').forEach((s, i) => {
      if (s.startsWith('#')) {
        return;
      }
      for (const ad of satirTara(s)) {
        bulgular.push({ dosya: 'commit mesaji', satir: i + 1, ad });
      }
    });
    return rapor(bulgular, 'commit mesaji');
  }
  if (argv.includes('--aralik')) {
    const aralik = argv[argv.indexOf('--aralik') + 1];
    const fark = git(['diff', '-U0', '--no-color', '--no-ext-diff', aralik]);
    const eklenen = git(['diff', '--name-only', '--diff-filter=AR', aralik])
      .split('\n')
      .filter(Boolean);
    return rapor(farkTara(fark, eklenen), aralik);
  }
  // --staged (varsayilan)
  const fark = git(['diff', '--cached', '-U0', '--no-color', '--no-ext-diff']);
  const eklenen = git(['diff', '--cached', '--name-only', '--diff-filter=AR'])
    .split('\n')
    .filter(Boolean);
  let rc = rapor(farkTara(fark, eklenen), 'sahnelenen fark');
  // gitleaks istege bagli: kurulu degilse atlanir; kuruluysa hatasi da bulgusu da kirmizidir.
  const gitleaks = aracYolu('gitleaks', { zorunlu: false });
  if (gitleaks) {
    const gl = spawnSync(gitleaks, ['protect', '--staged', '--redact', '--no-banner'], {
      stdio: 'inherit'
    });
    if (gl.error || gl.status !== 0) {
      rc = 1;
    }
  }
  return rc;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  satirTara,
  metinTara,
  dosyaYasak,
  farkAyristir,
  farkTara,
  yerTutucuMu,
  adMi,
  tumAgac,
  main
};
