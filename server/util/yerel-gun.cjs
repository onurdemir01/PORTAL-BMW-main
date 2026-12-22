// server/util/yerel-gun.cjs — sunucu saatine gore gun ('YYYY-MM-DD').
//
// Gece isleri "ayarli SAATTE, gunde bir kez" calisir. Saat `getHours()` ile yereldir; gun UTC'den alinirsa
// (`toISOString()`) Turkiye saatiyle 00:00-02:59 arasi bir ONCEKI gune sayilir: gunduz elle alinan yedek o gecenin
// yedegini atlatiyordu. Kayitli zaman (ISO metni) da gune bununla cevrilir.
'use strict';

function yerelGun(zaman = new Date()) {
  const d = new Date(zaman);
  const iki = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
}

module.exports = { yerelGun };
