// server/__tests__/fixtures/uc-listesi-on.cjs — uc-yetki-matrisi.test.js'in alt surecine `node -r` ile yuklenir
// (acilis-on.cjs'ten SONRA).
//
// Sunucu dinlemeye basladiginda Express uygulamasindaki TUM uclari (yontem + yol) cikarir ve
// UC_LISTESI_DOSYA'ya JSON yazar. Bagli alt yonlendiricilerin (router.use / app.use) on ekleri
// yigindan geri okunamaz (router v2 yolu duzenli ifadeye derler), bu yuzden `use` cagrilari
// yuklenirken kaydedilir. Butun moduller `listen`den once kurulur (server/index.cjs), uc listesi
// o anda tamdir.
'use strict';

const fs = require('node:fs');
const { createRequire } = require('node:module');

const express = require('express');
// router v2: her yonlendirici ornegi ayri; ortak prototip Router.prototype (express'in kullandigi kopya).
const RouterProto = createRequire(require.resolve('express'))('router').prototype;

const asilUse = RouterProto.use;
RouterProto.use = function use(...argumanlar) {
  const yol = typeof argumanlar[0] === 'string' ? argumanlar[0] : '/';
  this.__baglar ??= [];
  for (const f of argumanlar.filter((a) => typeof a === 'function')) {
    this.__baglar.push({ yol, f });
  }
  return asilUse.apply(this, argumanlar);
};

function birlestir(a, b) {
  const yol = a.replace(/\/$/, '') + '/' + String(b).replace(/^\//, '');
  return yol.replace(/(?<!\/)\/+$/, '') || '/';
}

function gez(r, onek, out, ziyaret) {
  if (!r || ziyaret.has(r)) {
    return;
  }
  ziyaret.add(r);
  for (const katman of r.stack || []) {
    if (!katman.route) {
      continue;
    }
    const yollar = Array.isArray(katman.route.path) ? katman.route.path : [katman.route.path];
    for (const y of yollar) {
      for (const m of Object.keys(katman.route.methods || {})) {
        out.push({ yontem: m.toUpperCase(), yol: birlestir(onek, String(y)) });
      }
    }
  }
  for (const { yol, f } of r.__baglar || []) {
    // Alt uygulama (express()) yiginini .router'da, yonlendirici .stack'te tutar.
    const alt = f.stack ? f : f.router;
    if (alt && (alt.stack || alt.__baglar)) {
      gez(alt, birlestir(onek, yol), out, ziyaret);
    }
  }
}

const asilListen = express.application.listen;
express.application.listen = function listen(...argumanlar) {
  const uygulama = this;
  const sunucu = asilListen.apply(uygulama, argumanlar);
  sunucu.once('listening', () => {
    const uclar = [];
    gez(uygulama.router, '', uclar, new Set());
    const tekil = [...new Map(uclar.map((u) => [`${u.yontem} ${u.yol}`, u])).values()];
    fs.writeFileSync(process.env.UC_LISTESI_DOSYA, JSON.stringify(tekil));
    console.log(`[uc-listesi] ${tekil.length}`);
  });
  return sunucu;
};
