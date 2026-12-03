// server/auth/gorunurluk-yok.cjs — gorunurluk motoru yuklenemezse sayfanin uclari KAPALI (O1, 2026-12-04).
//
// ESKI DESEN (22 modulde): `try { router.use(requireVisible('X')) } catch { /* motor yoksa yoksay */ }`.
// Motor (server/auth/visibility.cjs) yuklenemezse sayfa gorunurluk denetimi SESSIZCE kalkiyor, uclar
// oturum acmis herkese aciliyordu (fail-open). Kullanici karari (2026-12-04): kapali. Bu ara katman o
// catch'lerde kurulur: her istege 503 + acik ileti, kurulumda gunluge modul adi ve hata.
// Bekci: server/__tests__/gorunurluk-yok.test.js (GY4).
'use strict';

/**
 * @param {string} ad   ekranda gorunen sayfa / modul adi
 * @param {unknown} hata yukleme hatasi
 * @returns {import('express').RequestHandler}
 */
function gorunurlukYok(ad, hata) {
  const ileti = String(
    (hata && typeof hata === 'object' && 'message' in hata ? hata.message : hata) ||
      'bilinmeyen hata',
  ).slice(0, 300);
  console.error(
    `[gorunurluk] ${ad}: sayfa gorunurluk denetimi kurulamadi, uclar KAPALI (503): ${ileti}`,
  );
  return (_req, res) =>
    res.status(503).json({
      ok: false,
      message: `${ad} geçici olarak kapalı: sayfa görünürlük denetimi kurulamadı (yöneticiye bildirin).`,
    });
}

module.exports = { gorunurlukYok };
