// server/audit/nginx-audit-token.cjs - nginx_audit degisim belirteci (2026-11-13, SlowQuery).
//
// Denetim > Nginx Audit sicak onbellegi her 10 dakikada Nginx_Audit_Settings'in 1,56M satirini
// yeniden cekiyordu; kaynak (nginx_audit_analyze.py) gunde bir yazar, ayni gun tekrar kosuda o
// gunun satirlarini silip yeniden yazar. Tum Nginx_Audit_* tablolarinda id BIGINT IDENTITY
// PRIMARY KEY var: MAX(id) kumelenmis indeksin sonundan tek seek (ucuz) ve yeniden yazimda artar.
// MAX(scan_date) gun degisimini, MAX(id) ayni gun yeniden yazimi yakalar.
//
// Belirtec ANA havuzdan okunur (uzun havuzun 4 baglantisini isgal etmez). Nginx_Audit_Files
// sonradan eklendi: yoksa o parca 'yok'. Cekirdek sorgu duserse hata firlatilir (warm-cache
// bunu yas < maxAgeMs iken "atla + uyari" sayar; azami yas asildiysa yine hesaplar).
'use strict';

const CEKIRDEK_SQL = `SELECT CONVERT(varchar(10), (SELECT MAX(scan_date) FROM dbo.Nginx_Audit_Hosts), 23) AS d,
       (SELECT MAX(id) FROM dbo.Nginx_Audit_Hosts) AS h_id,
       (SELECT MAX(id) FROM dbo.Nginx_Audit_Servers) AS sv_id,
       (SELECT MAX(id) FROM dbo.Nginx_Audit_Locations) AS l_id,
       (SELECT MAX(id) FROM dbo.Nginx_Audit_Upstreams) AS u_id,
       (SELECT MAX(id) FROM dbo.Nginx_Audit_Settings) AS st_id`;
const FILES_SQL = `SELECT MAX(id) AS f_id FROM dbo.Nginx_Audit_Files`;

const parca = (v) => (v == null ? '-' : String(v));

/** @param query mssql query(text) - ana havuz */
async function nginxAuditToken(query) {
  const [c, f] = await Promise.all([
    query(CEKIRDEK_SQL),
    query(FILES_SQL).then(
      (r) => parca(r?.recordset?.[0]?.f_id),
      () => 'yok',
    ),
  ]);
  const r = c?.recordset?.[0] || {};
  return [r.d, r.h_id, r.sv_id, r.l_id, r.u_id, r.st_id].map(parca).join(',') + ',' + f;
}

// migrationToken (Prod Tasima belirteci) 2026-12-01'de tek tuketicisi GET /nginx-migration ile kalkti.

module.exports = {
  nginxAuditToken,
  CEKIRDEK_SQL,
  FILES_SQL,
};
