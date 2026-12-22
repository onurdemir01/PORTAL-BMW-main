// server/ansible/is-sahipligi.cjs - "bu AWX isi istekte bulunanin mi" kapisi (genel is durumu / sonuc uclari).
//
// Kanit ansible_job_history satiridir. Admin olmayan icin sahiplik DOGRULANAMAZSA is VERILMEZ: baskasinin isi ya da
// Portal'da kaydi olmayan is 403, kayit okunamazsa 503. Kayit yazilamadigi ya da DB'nin tokezledigi anda isi baslatan
// kendi isini kaybetmesin diye baslatan AYRICA bellekte tutulur (Telnet'teki yontem): yalniz yedek, surec yeniden
// baslayinca bosalir.
'use strict';

const BELLEK_TAVANI = 5000;
// "serverId:jobId" -> kullanici adi (kucuk harf); Map ekleme sirasini korur, tavan asilinca en eskisi atilir.
const bellek = new Map();

const ad = (v) =>
  String(v || '')
    .trim()
    .toLowerCase();

function baslataniHatirla(serverId, jobId, kullaniciAdi) {
  const kim = ad(kullaniciAdi);
  if (!jobId || !kim) {
    return;
  }
  if (bellek.size >= BELLEK_TAVANI) {
    bellek.delete(bellek.keys().next().value);
  }
  bellek.set(`${Number(serverId)}:${Number(jobId)}`, kim);
}

/**
 * @returns {Promise<{ok: true, kayit: object|null, okunamadi: boolean} | {ok: false, status: number, message: string, kayit?: object|null}>}
 *   kayit: gecmis satiri (username, template_id, params); okunamadi: satir okunamadi (Admin ya da bellekten dogrulanan).
 */
async function isErisimi(db, { serverId, jobId, user }) {
  let kayit = null;
  let okunamadi = false;
  try {
    const { rows } = await db.query(
      `SELECT TOP 1 username, template_id, params FROM ansible_job_history WHERE job_id = $1 AND awx_server_id = $2`,
      [Number(jobId), Number(serverId)]
    );
    kayit = rows[0] || null;
  } catch (e) {
    okunamadi = true;
    console.warn(`[IsSahipligi] is kaydi okunamadi (AWX #${Number(serverId)}):`, e.message);
  }
  if (user?.role === 'Admin') {
    return { ok: true, kayit, okunamadi };
  }
  const isteyen = ad(user?.username);
  const sahip = ad(kayit?.username) || bellek.get(`${Number(serverId)}:${Number(jobId)}`);
  if (isteyen && sahip === isteyen) {
    return { ok: true, kayit, okunamadi };
  }
  if (sahip) {
    return { ok: false, status: 403, message: 'Bu iş size ait değil.', kayit };
  }
  return okunamadi
    ? { ok: false, status: 503, message: 'İş sahipliği doğrulanamadı, lütfen tekrar deneyin.' }
    : { ok: false, status: 403, message: "Bu işin Portal'da size ait bir kaydı yok." };
}

module.exports = { baslataniHatirla, isErisimi };
