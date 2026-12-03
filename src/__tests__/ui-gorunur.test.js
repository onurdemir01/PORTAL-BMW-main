// src/__tests__/ui-gorunur.test.js — gorunur kucuk modernlesme (2026-11-08): PF6 menu ogesi ve
// masthead arama kutusu. Kullanici: "buyuk degisiklik olmasin, insanlar alisti" -> yerlesim ve
// metin konumu DEGISMEZ; yalniz zeminin bicimi.
//   GD1 menu ogesi / bolum basligi / tek ogeli grup metni eski x konumunda (36 / 20 / 20 px)
//   GD2 etkin oge aksan cizgisi ogenin icinde; Hub ogesine binmez
//   GD3 masthead arama: genis ekranda kutu + kisayol, dar ekranda ikon; gizleme sarmalayicida
//   GD4 menu ogelerine dikey bosluk eklenmedi
//   GD5 cok sayfali Hub grubunun basligi (BMW Hub) diger Hub cerceveleriyle ayni hizada
'use strict';

const { esnek } = require('../../server/__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const oku = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const CSS = oku('index.css').replace(/\/\*[\s\S]*?\*\//g, '');
const kural = (secici) => {
  const i = CSS.indexOf(`${secici} {`);
  assert.ok(i >= 0, `${secici} kurali yok`);
  return CSS.slice(i, CSS.indexOf('}', i));
};
const rem = (v) => {
  if (v.endsWith('rem')) {
    return parseFloat(v) * 16;
  }
  if (v.endsWith('px')) {
    return parseFloat(v);
  }
  return NaN;
};
/** `margin: 0 0.5rem` / `padding: a b c d` -> sol deger (px). */
function sol(blok, ozellik) {
  const m = new RegExp(`\\n\\s*${ozellik}:\\s*([^;]+);`).exec(blok);
  if (!m) {
    return 0;
  }
  const p = m[1].trim().split(/\s+/);
  return rem(
    (() => {
      if (p.length === 1) {
        return p[0];
      }
      if (p.length <= 3) {
        return p[1];
      }
      return p[3];
    })()
  );
}

test('GD1 menu metni eski x konumunda', () => {
  const link = kural('.pf-nav-link');
  assert.equal(
    sol(link, 'margin') + sol(link, 'padding'),
    36,
    'alt oge metni 36 px (4 + 32) degil'
  );
  assert.doesNotMatch(link, /border-left/, 'kenar seridi geri gelmis');
  assert.match(link, /border-radius: var\(--radius-md\)/);
  const bas = kural('.pf-nav-toggle');
  assert.equal(
    sol(bas, 'margin') + sol(bas, 'padding'),
    20,
    'bolum basligi metni 20 px (4 + 16) degil'
  );
  assert.match(bas, /width: calc\(100% - 1rem\)/, 'baslik kenar bosluguyla tasar');
  // Tek ogeli grup (Genel, Performance...) satir ici dolguyla: 8 + 12 = 20 px.
  assert.match(
    oku('components/layout/PageNav.tsx'),
    esnek(/style=\{\{ paddingLeft: "0\.75rem" \}\}/)
  );
});

test('GD2 etkin oge aksan cizgisi icerde; Hub ogesine binmez', () => {
  assert.match(kural('.pf-nav-link.is-current'), /box-shadow: inset 3px 0 0 var\(--accent\)/);
  assert.match(
    CSS,
    /\.nginx-hub-link\.is-current \{[^}]*box-shadow: none/,
    'Hub ogesinde aksan cizgisi'
  );
});

test('GD3 masthead arama kutusu: kisayol etiketi, dar ekranda ikon, gizleme sarmalayicida', () => {
  const M = oku('components/layout/Masthead.tsx');
  assert.match(
    M,
    esnek(
      /<span className="hidden md:inline-flex">\s*<button type="button" className="pf-masthead-ara"/
    )
  );
  assert.match(
    M,
    esnek(/<span className="inline-flex md:hidden">\s*<button className="pf-masthead-btn"/)
  );
  assert.match(M, /<kbd>\{kisayol\}<\/kbd>/);
  assert.equal(
    (M.match(/onClick=\{openSearch\}/g) || []).length,
    2,
    'iki dugme de ayni paleti acmali'
  );
  // Katmansiz sinif + duyarli gizleme utility'si ayni ogede: utility kaybeder, dugme hep gorunur.
  for (const m of M.matchAll(/className="([^"]*)"/g)) {
    if (/\bpf-masthead-(btn|ara)\b/.test(m[1])) {
      assert.doesNotMatch(m[1], /\b(hidden|(sm|md|lg):)/, m[1]);
    }
  }
  const ara = kural('.pf-masthead-ara');
  assert.doesNotMatch(ara, esnek(/#[0-9a-f]{3,6}\b/i), 'sabit renk');
});

// Ogeler arasina dikey bosluk eklenirse menu asagi kayar (20 oge x 2 px); alisilmis satirlar bozulur.
test('GD4 menu ogelerine dikey bosluk eklenmedi (satirlar eski yerinde)', () => {
  for (const s of ['.pf-nav-link', '.pf-nav-toggle']) {
    assert.match(kural(s), /\n\s*margin: 0 0\.5rem;/, `${s} dikey bosluk tasiyor`);
  }
});

// Cok sayfali Hub grubunun basligi (BMW Hub, main 2026-11-08) hem .pf-nav-toggle hem .nginx-hub-link
// tasir. .pf-nav-toggle sonra geldigi icin Hub cercevesinin kenar boslugunu ve kosesini eziyordu:
// cerceve diger Hub'lardan 4 px sola kaymisti (gercek tarayicida olculdu, 2026-11-12).
test('GD5 Hub basligi diger Hub cerceveleriyle ayni hizada', () => {
  const deger = (blok, oz) => (new RegExp(`(?:^|[\\s{;])${oz}:\\s*([^;]+);`).exec(blok) || [])[1];
  const hub = kural('.nginx-hub-link');
  const bas = kural('.pf-nav-toggle.nginx-hub-link');
  for (const oz of ['margin', 'border-radius']) {
    assert.ok(deger(hub, oz), `.nginx-hub-link ${oz} yok`);
    assert.equal(deger(bas, oz), deger(hub, oz), `Hub basligi ${oz} farkli`);
  }
});
