// server/audit/route-stats.cjs - route adresinden uygulama adi (appFromAddress).
//
// Adi tarihsel: bu dosya OpenShift route istatistiklerini de hesapliyordu (buildRouteStats,
// routesOfIp, routesOfCluster, canli SPA sinyali; GET /api/denetim/route-stats*). O hesabin tek
// okuyani Nginx Hub > SPA > "Ortamlar" ekraniydi; ekran 2026-12-01'de kalkinca hesap da silindi
// (canli SPA sinyali artik SPA Uygulamalari > Ozet'te: nginx-console/spa-envanter-ozet.cjs).
//
// KALAN TEK KURAL appFromAddress: "<app>-<ns>.apps..." -> app. Ters cozucu
// (nginx-app-routes.cjs: (namespace, uygulama) -> route adresi) ayni kurali buradan alir; ayri bir
// kural yazilsa ileri ve ters yon zamanla kayar (bekci: nginx-app-routes.test.js NR8).
'use strict';

const L = (s) =>
  String(s || '')
    .trim()
    .toLowerCase();

/** Route adresinden uygulama adi: "<app>-<ns>.apps..." -> app (ns biliniyor). */
function appFromAddress(addr, nsLower) {
  const label = L(addr).split('.')[0];
  if (!label || !nsLower) {
    return null;
  }
  const suf = '-' + nsLower;
  return label.endsWith(suf) && label.length > suf.length ? label.slice(0, -suf.length) : null;
}

module.exports = { appFromAddress };
