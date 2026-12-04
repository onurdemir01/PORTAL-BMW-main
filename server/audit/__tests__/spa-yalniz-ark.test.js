// server/audit/__tests__/spa-yalniz-ark.test.js - YA1, YA3 (2026-11-11; YA3 2026-12-01).
//
// Kullanici: "SPA'ler sadece ve sadece ARK OpenShift cluster'larinda bulunuyor; diger cluster'larla bir
// iliskisi, gosterimi vb. hicbir seyin olmasina gerek yok."
//   YA1 denetim.cjs'te /ocp-coverage oncesindeki route / OpenShift envanteri sorgulari ve nginx-migration.cjs
//       ARK'a suzulu: cluster suzgeci olmayan sorgu yok (OpenShift Kapsami /ocp-coverage BILEREK haric -
//       o sayfa tum tenant'lar icin); ?platform= okunmaz. Gercek SPA Kesfi suzgeci davranissal:
//       spa-rp.test.js SR26a.
//   (YA2 - Kapsam & Tasima uclarinin sabit 'ark' platformu ve Kapsam ekranindaki not - 2026-12-01'de
//    SPA > Ortamlar ekrani ve uclariyla birlikte kalkti.)
//   YA3 SPA Kesfi route envanteri sorgusu DB'de ARK cluster listesiyle suzulur; JS bekci de durur
//       (eski denetim-nginx-spa-paralel NP4, dosya 2026-12-01'de kalkti).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const oku = (p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8');
const TABLO_RE = /FROM dbo\.(BMW_Openshift_Route_Inventory|Openshift_Inventory)\b/g;

function suzgecsizler(metin, bitis = metin.length) {
  const out = [];
  for (const m of metin.matchAll(TABLO_RE)) {
    if (m.index >= bitis) {
      continue;
    }
    const devam = metin.slice(m.index, m.index + 260);
    const ifade = devam.split('`')[0];
    // IN (ARK listesi) ya da = @parametre (ucta ARK listesine karsi dogrulanmis tek cluster).
    if (!/\bcluster(_name)?\s+(IN\s*\(|=\s*@)/i.test(ifade)) {
      out.push(`${m[1]} @${metin.slice(0, m.index).split('\n').length}`);
    }
  }
  return out;
}

test('YA1 SPA sorgulari ARK cluster suzgecli', () => {
  const den = oku('server/audit/denetim.cjs');
  const ocpKapsam = den.indexOf("router.get('/ocp-coverage'");
  assert.ok(ocpKapsam > 0, '/ocp-coverage ucu bulunamadi (bekci sinirini guncelleyin)');
  assert.deepEqual(
    suzgecsizler(den, ocpKapsam),
    [],
    'denetim.cjs SPA uclarinda cluster suzgeci olmayan sorgu'
  );
  assert.deepEqual(
    suzgecsizler(oku('server/audit/nginx-migration.cjs')),
    [],
    'nginx-migration.cjs suzgecsiz sorgu'
  );
  assert.ok(
    !/platformKumeleri\(\)\[String\(req\.query\.platform/.test(den),
    '?platform= hala okunuyor'
  );
});

test('YA3 SPA Kesfi route envanteri ARK cluster IN suzgecli, JS bekci duruyor', () => {
  const src = oku('server/nginx-console/index.cjs');
  assert.match(
    src,
    /FROM dbo\.BMW_Openshift_Route_Inventory` \+ ` WHERE cluster_name IN \(\$\{arkInv\.sqlText\}\)`,\s*arkInv\.params/
  );
  assert.match(src, /platformKumeleri\(\)\.ark/);
  assert.match(src, /const inv = arkSuz\(invHam, 'cluster_name'\);/, 'JS bekci kaldirilmis');
});
