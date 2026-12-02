// server/nginx-console/__tests__/conf-imza.test.js - SPA Envanter Ozeti S6 / S7 conf icerik imzasi
// (conf-imza.cjs; 2026-12-01).
//
// Kilitler (sentetik ad: sunucu ORNGX.., ns '<x>-prod', gercek ad / IP yok):
//   CI1  listen <ip1>:443 ile <ip2>:443 ayni imza (parity norm_server)
//   CI2  yorum, CRLF, girinti ve satir kirilimi ayni imza; add_header degeri farkli imza
//   CI3  sertifika dizini farki ayni imza; sertifika dosya adi farki farkli imza
//   CI4  application-confs -1 / -2 eki (ayni icerik) ayni imza; icerik farkli farkli imza
//   CI5  paylasilan servis vhost'u: baska uygulamanin location'i farkli -> bu uygulamanin imzasi ayni; bu
//        uygulamanin location'i ya da sunucu duzeyi direktif farkli -> farkli
//   CI6  ust vhost (conf.d/<app>-<ns>.conf) server_name farki imzayi degistirir; kokler uygulamaya giden
//        dosyalari listeler
//   CI7  fail-loud: yuklenen (ya da yukleme listesi bilinmeyen) dosyanin icerigi yok / sha bos -> TUM
//        uygulamalar olculemedi (yol sebepte); yuklenmeyen dosya yok sayilir; kokte kirik include olculemedi;
//        dongu sonlanir ve olculemedi
//   CI8  sunucunun kendi host adi (access_log yolu '_' ve '-' ile, server_name '-' ile) normalize; baska host
//        adi ve ad parcasi (ORNGXP400) normalize DEGIL
//   CI9  onek capali: /baska/applications/x/y uygulama referansi sayilmaz
//   CI10 bicim entegrasyonu: sentetik dokum metni -> parseDump -> confImzalari
//   CI11 http duzeyindeki glob'un R'si bos kardes vhost'u (status, default) imzaya girmez; acik include'un R'si
//        bos snippet'i girer
//   CI12 dokum kapsaminda (conf/, conf.d/) eslesmeyen '*.conf' glob'u kanitli bos: olculdu, imza degismez;
//        kapsam disi glob, '.conf' ile bitmeyen glob, agacsiz dokum ve eksik acik *.conf kirik kalir
//   CI13 server duzeyindeki glob'un R'si bos hedefi (snippet) imzaya girer (kardes atlama yalniz http / ust)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { confImzalari } = require('../conf-imza.cjs');
const { parseDump } = require('../dump-parse.cjs');

const P = '/usr/nginx';
const SHA = 'e'.repeat(64);

const NGINX_CONF = `worker_processes auto;
http {
  include mime.types;
  include ${P}/conf/proxy.conf;
  include conf.d/*.conf;
}`;
const PROXY = 'proxy_read_timeout 60s;';

/** Sentetik sunucu: dosya haritasi (yol -> icerik); loaded verilmezse bilinmiyor. */
function dokum(dosyalar, o = {}) {
  const files = new Map();
  for (const [p, c] of Object.entries(dosyalar))
    files.set(
      p,
      c === null ? { sha256: '', size: 0, content: '' } : { sha256: SHA, size: 1, content: c },
    );
  return {
    host: o.host || 'ORNGXP40',
    prefix: P,
    nginxT: { status: 'ok' },
    loaded: o.loaded || null,
    tree: [...Object.keys(dosyalar), ...(o.agacEk || [])].map((path) => ({ path })),
    files,
  };
}

const vhost = (app, ns, o = {}) => `server {
  listen ${o.ip || '10.0.0.1'}:443 ssl;
  server_name ${o.sn || `${app}-${ns}.ornek.invalid`};
  ssl_certificate ${o.crt || '/usr/nginx/ssl/a.crt'};
  include application-confs/${app}-${ns}${o.ek || ''}.conf;
}`;
const appConf = (app, ns, o = {}) => `location / {
  alias ${P}/applications/${ns}/${app}/;
  add_header X-Ornek ${o.baslik || '1'};
}`;

function tekUygulama(o = {}) {
  return {
    [`${P}/conf/nginx.conf`]: NGINX_CONF,
    [`${P}/conf/proxy.conf`]: PROXY,
    [`${P}/conf.d/kart-ui-kart-prod.conf`]: vhost('kart-ui', 'kart-prod', o),
    [`${P}/conf/application-confs/kart-ui-kart-prod${o.ek || ''}.conf`]: appConf(
      'kart-ui',
      'kart-prod',
      o,
    ),
  };
}

const imzaOf = (d, key = 'kart-prod/kart-ui', host) => {
  const r = confImzalari(d, host ? { host } : {});
  return r.uygulamalar[key];
};

test('CI1 listen adresi farki imzayi degistirmez', () => {
  const a = imzaOf(dokum(tekUygulama({ ip: '10.0.0.1' })));
  const b = imzaOf(dokum(tekUygulama({ ip: '10.0.0.2' })));
  assert.equal(a.durum, 'olculdu');
  assert.match(a.imza, /^[0-9a-f]{64}$/);
  assert.equal(a.imza, b.imza);
  const port = imzaOf(dokum(tekUygulama({ ip: '10.0.0.1:8443 ssl;\n#' })));
  assert.notEqual(port.imza, a.imza, 'port farki yutuldu');
});

test('CI2 yorum / CRLF / girinti ayni; add_header degeri farkli', () => {
  const a = imzaOf(dokum(tekUygulama()));
  const d = tekUygulama();
  const k = `${P}/conf/application-confs/kart-ui-kart-prod.conf`;
  d[k] =
    `# yorum satiri\r\nlocation / {   alias ${P}/applications/kart-prod/kart-ui/;\r\n\r\n      add_header   X-Ornek 1; # sonda yorum\r\n}\r\n`;
  assert.equal(imzaOf(dokum(d)).imza, a.imza);
  const f = imzaOf(dokum(tekUygulama({ baslik: '2' })));
  assert.notEqual(f.imza, a.imza);
});

test('CI3 sertifika dizini sayilmaz, dosya adi sayilir', () => {
  const a = imzaOf(dokum(tekUygulama({ crt: '/usr/nginx/ssl/a.crt' })));
  assert.equal(imzaOf(dokum(tekUygulama({ crt: '"ssl/a.crt"' }))).imza, a.imza);
  assert.notEqual(imzaOf(dokum(tekUygulama({ crt: '/usr/nginx/ssl/b.crt' }))).imza, a.imza);
});

test('CI4 application-confs -N eki sayilmaz; icerik sayilir', () => {
  const a = imzaOf(dokum(tekUygulama({ ek: '-1' })));
  assert.equal(imzaOf(dokum(tekUygulama({ ek: '-2' }))).imza, a.imza);
  assert.notEqual(imzaOf(dokum(tekUygulama({ ek: '-2', baslik: '9' }))).imza, a.imza);
});

function paylasilan(o = {}) {
  return {
    [`${P}/conf/nginx.conf`]: NGINX_CONF,
    [`${P}/conf/proxy.conf`]: PROXY,
    [`${P}/conf.d/GLOMO-PROD.conf`]: `server {
  listen 443 ssl;
  ${o.sunucu || 'client_max_body_size 1m;'}
  location /kart/ { alias ${P}/applications/kart-prod/kart-ui/; ${o.kart || 'expires 1h;'} }
  location /odeme/ { alias ${P}/applications/odeme-prod/odeme-ui/; ${o.odeme || 'expires 1h;'} }
}`,
  };
}

test('CI5 paylasilan vhost: yalniz uygulamanin location agaci ve sunucu duzeyi', () => {
  const a = imzaOf(dokum(paylasilan()));
  assert.equal(a.durum, 'olculdu');
  assert.equal(imzaOf(dokum(paylasilan({ odeme: 'expires 2h;' }))).imza, a.imza);
  assert.notEqual(
    imzaOf(dokum(paylasilan({ odeme: 'expires 2h;' })), 'odeme-prod/odeme-ui').imza,
    imzaOf(dokum(paylasilan()), 'odeme-prod/odeme-ui').imza,
  );
  assert.notEqual(imzaOf(dokum(paylasilan({ kart: 'expires 2h;' }))).imza, a.imza);
  assert.notEqual(imzaOf(dokum(paylasilan({ sunucu: 'client_max_body_size 2m;' }))).imza, a.imza);
});

test('CI6 ust vhost farki imzaya girer; kokler uygulamaya giden dosyalar', () => {
  const d = dokum(tekUygulama());
  const a = imzaOf(d);
  const b = imzaOf(dokum(tekUygulama({ sn: 'baska.ornek.invalid' })));
  assert.notEqual(b.imza, a.imza);
  assert.deepEqual(
    a.kokler.map((k) => k.yol),
    [
      `${P}/conf.d/kart-ui-kart-prod.conf`,
      `${P}/conf/application-confs/kart-ui-kart-prod.conf`,
      `${P}/conf/nginx.conf`,
    ],
  );
  // Fark yalniz ust vhost ve onu include eden kokte; uygulama dosyasinin sha'si ayni (teshis).
  const k = (x, yol) => x.kokler.find((z) => z.yol === yol).imza;
  const app = `${P}/conf/application-confs/kart-ui-kart-prod.conf`;
  assert.equal(k(a, app), k(b, app));
  assert.notEqual(
    k(a, `${P}/conf.d/kart-ui-kart-prod.conf`),
    k(b, `${P}/conf.d/kart-ui-kart-prod.conf`),
  );
});

test('CI7 fail-loud: icerik yok / sha bos / kirik include / dongu olculemedi', () => {
  // Agacta var, @@FILE yok (512 KB ustu ya da *private*), yukleme listesi bilinmiyor: tum uygulamalar.
  const buyuk = `${P}/conf.d/buyuk.conf`;
  const r = confImzalari(dokum(paylasilan(), { agacEk: [buyuk] }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.eksik, [buyuk]);
  for (const k of ['kart-prod/kart-ui', 'odeme-prod/odeme-ui']) {
    assert.equal(r.uygulamalar[k].durum, 'olculemedi');
    assert.equal(r.uygulamalar[k].imza, null);
    assert.equal(r.uygulamalar[k].sebep, `icerik-eksik: ${buyuk}`);
  }
  // Ayni dosya yuklenmiyor (liste biliniyor): yok sayilir.
  const yuklu = Object.keys(paylasilan());
  const y = confImzalari(dokum(paylasilan(), { agacEk: [buyuk], loaded: yuklu }));
  assert.equal(y.ok, true);
  assert.equal(y.uygulamalar['kart-prod/kart-ui'].durum, 'olculdu');
  // Yuklenen dosya eksikse yine olculemedi.
  const yy = confImzalari(dokum(paylasilan(), { agacEk: [buyuk], loaded: [...yuklu, buyuk] }));
  assert.equal(yy.uygulamalar['kart-prod/kart-ui'].durum, 'olculemedi');
  // nginx -T dustu ve liste bos: yukleme bilinmiyor -> olculemedi.
  const dus = dokum(paylasilan(), { agacEk: [buyuk], loaded: [] });
  dus.nginxT = { status: 'fail' };
  assert.equal(confImzalari(dus).uygulamalar['kart-prod/kart-ui'].durum, 'olculemedi');
  // @@FILE var ama sha bos (okunamadi): '' icerik sayilmaz.
  const okunamaz = { ...paylasilan(), [`${P}/conf.d/okunamaz.conf`]: null };
  const o = confImzalari(dokum(okunamaz));
  assert.equal(o.uygulamalar['kart-prod/kart-ui'].sebep, `icerik-eksik: ${P}/conf.d/okunamaz.conf`);
  // Kokte kirik include.
  const kirik = tekUygulama();
  kirik[`${P}/conf.d/kart-ui-kart-prod.conf`] = vhost('kart-ui', 'kart-prod').replace(
    'server {',
    'server {\n  include snippets/yok.conf;',
  );
  const ki = imzaOf(dokum(kirik));
  assert.deepEqual([ki.durum, ki.imza, ki.sebep], ['olculemedi', null, 'kirik-include']);
  // conf disi cozulemeyen include (mime.types) kirik DEGIL (NGINX_CONF'ta zaten var).
  assert.equal(imzaOf(dokum(tekUygulama())).durum, 'olculdu');
  // Dongu: a -> b -> a sonlanir, olculemedi.
  const dongu = {
    [`${P}/conf.d/a.conf`]: `server { include ${P}/conf/b.conf; location / { alias ${P}/applications/d-prod/d/; } }`,
    [`${P}/conf/b.conf`]: `include ${P}/conf.d/a.conf;`,
  };
  const dg = confImzalari(dokum(dongu));
  assert.equal(dg.uygulamalar['d-prod/d'].durum, 'olculemedi');
  assert.equal(dg.uygulamalar['d-prod/d'].sebep, 'include-derinligi');
});

test('CI8 kendi host adi normalize; baska host adi degil', () => {
  const logla = (h) => {
    const d = tekUygulama();
    d[`${P}/conf.d/kart-ui-kart-prod.conf`] = vhost('kart-ui', 'kart-prod').replace(
      'server {',
      `server {\n  access_log /var/log/nginx/${h}_access.log;`,
    );
    return d;
  };
  const a = imzaOf(dokum(logla('orngxp40'), { host: 'ORNGXP40' }));
  const b = imzaOf(dokum(logla('ORNGXP41'), { host: 'ORNGXP41.ornek.invalid' }));
  assert.equal(a.imza, b.imza);
  const c = imzaOf(dokum(logla('ORNGXP99'), { host: 'ORNGXP41' }));
  assert.notEqual(c.imza, a.imza, 'baska sunucunun adi normalize edildi');
  // Ad parcasi (ORNGXP400) kendi ad sayilmaz.
  const e = imzaOf(dokum(logla('orngxp400'), { host: 'ORNGXP40' }));
  assert.notEqual(e.imza, a.imza);
  // '-' sinirdir: tireli log adi ve server_name icindeki kendi ad da normalize (drift.cjs expectedLocal).
  const tireli = (h) => {
    const d = tekUygulama({ sn: `kart-${h}.ornek.invalid` });
    d[`${P}/conf.d/kart-ui-kart-prod.conf`] = d[`${P}/conf.d/kart-ui-kart-prod.conf`].replace(
      'server {',
      `server {\n  access_log /var/log/nginx/${h}-access.log;`,
    );
    return d;
  };
  const t0 = imzaOf(dokum(tireli('orngxp40'), { host: 'ORNGXP40' }));
  const t1 = imzaOf(dokum(tireli('orngxp41'), { host: 'ORNGXP41' }));
  assert.equal(t0.imza, t1.imza, 'tireli kendi ad normalize edilmedi');
  // Yalniz server_name farkli (log ayni): server_name satiri da normalize edilir.
  const sn = (h) => tekUygulama({ sn: `kart-${h}.ornek.invalid` });
  assert.equal(
    imzaOf(dokum(sn('orngxp40'), { host: 'ORNGXP40' })).imza,
    imzaOf(dokum(sn('orngxp41'), { host: 'ORNGXP41' })).imza,
    'server_name icindeki kendi ad normalize edilmedi',
  );
  assert.notEqual(
    imzaOf(dokum(sn('orngxp99'), { host: 'ORNGXP40' })).imza,
    imzaOf(dokum(sn('orngxp40'), { host: 'ORNGXP40' })).imza,
    'server_name icindeki baska host adi normalize edildi',
  );
});

test('CI9 onek capali: baska dizindeki applications yolu referans degil', () => {
  const d = {
    [`${P}/conf.d/x.conf`]: `server { location / { alias /hysdeploy/applications/x-prod/y/; } }`,
    [`${P}/conf.d/z.conf`]: `server { location / { alias /usr/nginx2/applications/z-prod/z/; } }`,
    [`${P}/conf.d/q.conf`]: `server { location / { alias /opt${P}/applications/q-prod/q/; } }`,
  };
  assert.deepEqual(confImzalari(dokum(d)).uygulamalar, {});
});

test('CI10 sentetik dokum metni -> parseDump -> confImzalari', () => {
  const dosya = (p, c) => [`@@FILE ${p} ${SHA} ${c.length}`, c, '@@END'];
  const metin = [
    '@@HOST ORNGXP40',
    `@@PREFIX ${P}`,
    '@@NGINX_T ok',
    '@@END',
    '@@TREE',
    `10\t2026-12-01\t${SHA}\twww\t${P}/conf/nginx.conf`,
    `10\t2026-12-01\t${SHA}\twww\t${P}/conf/proxy.conf`,
    `10\t2026-12-01\t${SHA}\twww\t${P}/conf.d/kart-ui-kart-prod.conf`,
    `10\t2026-12-01\t${SHA}\twww\t${P}/conf/application-confs/kart-ui-kart-prod.conf`,
    '@@END',
    '@@LOADED',
    `${P}/conf/nginx.conf`,
    `${P}/conf/proxy.conf`,
    `${P}/conf.d/kart-ui-kart-prod.conf`,
    `${P}/conf/application-confs/kart-ui-kart-prod.conf`,
    '@@END',
    ...Object.entries(tekUygulama()).flatMap(([p, c]) => dosya(p, c)),
  ].join('\n');
  const r = confImzalari(parseDump(metin));
  assert.equal(r.ok, true);
  assert.equal(r.uygulamalar['kart-prod/kart-ui'].imza, imzaOf(dokum(tekUygulama())).imza);
  // Yanit duz JSON (Map / alt dizge tasimaz).
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
});

test('CI11 http glob kardes vhost imzaya girmez; acik include snippet girer', () => {
  const a = imzaOf(dokum(tekUygulama()));
  const kardes = { ...tekUygulama(), [`${P}/conf.d/status.conf`]: 'server { listen 8080; }' };
  assert.equal(imzaOf(dokum(kardes)).imza, a.imza, 'kardes vhost imzaya girdi');
  const snip = tekUygulama();
  snip[`${P}/conf/proxy.conf`] = 'proxy_read_timeout 90s;';
  assert.notEqual(imzaOf(dokum(snip)).imza, a.imza, 'acik include edilen snippet sayilmadi');
});

test('CI12 kapsamdaki bos glob kanitli bos; kapsam disi / acik eksik include kirik', () => {
  const a = imzaOf(dokum(tekUygulama()));
  const ileGlob = (arg) => {
    const d = tekUygulama();
    d[`${P}/conf/nginx.conf`] = NGINX_CONF.replace('http {', `http {\n  include ${arg};`);
    return d;
  };
  for (const arg of ['conf/extra/*.conf', `${P}/conf.d/ek/*.conf`, 'conf.d/ek-*.conf']) {
    const r = imzaOf(dokum(ileGlob(arg)));
    assert.deepEqual([r.durum, r.sebep], ['olculdu', null], arg);
    assert.equal(r.imza, a.imza, `${arg} imzayi degistirdi`);
  }
  // Server duzeyinde de kapsamdaki bos glob olculdu.
  const sv = tekUygulama();
  sv[`${P}/conf.d/kart-ui-kart-prod.conf`] = vhost('kart-ui', 'kart-prod').replace(
    'server {',
    'server {\n  include conf.d/snippets/*.conf;',
  );
  assert.equal(imzaOf(dokum(sv)).durum, 'olculdu');
  // Kapsam disi (prefix koku, mutlak baska dizin, '..'), '.conf' ile bitmeyen glob: kirik.
  for (const arg of ['extra/*.conf', '/etc/nginx/ek/*.conf', 'conf/../ek/*.conf', 'conf/extra/*']) {
    const r = imzaOf(dokum(ileGlob(arg)));
    assert.deepEqual([r.durum, r.sebep], ['olculemedi', 'kirik-include'], arg);
  }
  // Agacsiz dokum: bosluk kanitlanamaz, kirik.
  const agacsiz = dokum(ileGlob('conf/extra/*.conf'));
  agacsiz.tree = [];
  assert.equal(imzaOf(agacsiz).sebep, 'kirik-include');
  // Acik (glob olmayan) eksik *.conf kirik kalir (kapsamda olsa bile).
  assert.equal(imzaOf(dokum(ileGlob('conf/extra/yok.conf'))).sebep, 'kirik-include');
});

test('CI13 server duzeyindeki glob ile gelen R si bos snippet imzaya girer', () => {
  const ileSnip = (deger) => ({
    ...tekUygulama(),
    [`${P}/conf.d/kart-ui-kart-prod.conf`]: vhost('kart-ui', 'kart-prod').replace(
      'server {',
      'server {\n  include conf.d/snippets/*.conf;',
    ),
    [`${P}/conf.d/snippets/basliklar.conf`]: `add_header X-Snip ${deger};`,
  });
  const a = imzaOf(dokum(ileSnip('1')));
  assert.equal(a.durum, 'olculdu');
  assert.notEqual(imzaOf(dokum(ileSnip('2'))).imza, a.imza, 'server glob snippet i sayilmadi');
});
