// server/nginx-console/spa-np-dizin.cjs - non-PROD Nginx dizin taramasi, SALT OKUNUR (N4, 2026-12-02).
//
// SPA Ozeti non-PROD S4 / S5 (intranet uygulamasi internet Nginx'te / internet uygulamasi intranet Nginx'te)
// kaniti: dbo.Nginx_Intranet_Audit (adi tarihsel; nginx_config_audit isi her taranan SPA sunucusunda
// (host, namespace, uygulama) basina hys_deployed / app_deployed / conf_exists yazar, 3 gun saklama).
// Sunucu listesi kurum ayarindan (filolar.cjs npSunuculari); hukum spa-envanter-ozet.cjs'te (npKurulumu,
// npYerlesim). Burada yalniz sinirli okuma.
//
// OLCULEMEDI != YOK:
//   - Tablo olmayabilir: OBJECT_ID yoklamasi, sorgu atilmaz; 'tablo-yok' (bos liste DEGIL).
//   - Sorgu hatasi okunamadi + mesaj olur (bos liste DEGIL).
//   - SUNUCU BASINA son tarama gunu okunur (tablonun genel MAX'i DEGIL): ayni gun limitli "Taramayi tazele"
//     kosusu yalniz hedef sunuculari yazar; genel MAX digerlerini "taranmamis" gosterirdi.
//   - Satir tavani TOP N+1 + belirli ORDER BY: kesilme tespit edilir ve cagirana kesildi olarak gider
//     (hukum o zaman hicbir 'yok' demez).
//   - Satiri olmayan sunucu 'yok' DEGIL: taranmamis olabilir (hukum npHostTaramasi karar verir).
'use strict';

const TABLO = 'dbo.Nginx_Intranet_Audit';
const NP_DIZIN_TAVAN = 50000;
const HOST_TAVANI = 200;

const yoklamaSql = () => `SELECT OBJECT_ID('${TABLO}') AS oid`;

function satirSql(yer) {
  return `WITH s AS (SELECT host, MAX(scan_date) AS sd
                FROM dbo.Nginx_Intranet_Audit
               WHERE host IN (${yer})
               GROUP BY host)
SELECT TOP (${NP_DIZIN_TAVAN + 1}) d.host, d.namespace, d.application, d.hys_deployed,
       d.app_deployed, d.conf_exists, d.status, CONVERT(varchar(10), d.scan_date, 23) AS scan_date
  FROM dbo.Nginx_Intranet_Audit d
  JOIN s ON s.host = d.host AND s.sd = d.scan_date
 ORDER BY d.host, d.namespace, d.application`;
}

// Dizin yukleyicisinin en son yazdigi gun (tek satir, scan_date indeksi): "o gun dizin tablosu yazildi mi".
const maxSql = () =>
  `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM dbo.Nginx_Intranet_Audit`;

const bosSonuc = (o) => ({
  okunamadi: null,
  tabloYok: false,
  kesildi: false,
  maxTarih: null,
  satirlar: [],
  ...o
});

const bit = (v) => v === true || v === 1 || v === '1';

/**
 * Kurum ayarindaki non-PROD sunucularin son tarama satirlari.
 * @param {{hosts: string[], query: (sql: string, p?: object[]) => Promise<{recordset?: object[]}>,
 *          sql: {NVarChar: (n: number) => unknown}}} g
 * @returns {Promise<{okunamadi: string|null, tabloYok: boolean, kesildi: boolean, maxTarih: string|null,
 *            satirlar: {host: string, namespace: string, application: string, hys: boolean, app: boolean,
 *              conf: boolean, status: string, scanDate: string}[]}>}
 */
async function oku(g) {
  const hosts = [
    ...new Set(
      (g?.hosts || [])
        .map((h) =>
          String(h || '')
            .trim()
            .toUpperCase()
        )
        .filter(Boolean)
    )
  ];
  if (!hosts.length) {
    return bosSonuc({});
  }
  if (hosts.length > HOST_TAVANI) {
    return bosSonuc({ okunamadi: `non-PROD sunucu listesi ${HOST_TAVANI} sınırını aşıyor` });
  }
  const { query, sql } = g;
  try {
    const yok = (await query(yoklamaSql())).recordset?.[0] || {};
    if (yok.oid == null) {
      return bosSonuc({ tabloYok: true });
    }
    const yer = hosts.map((_, i) => `@h${i}`).join(', ');
    const hp = hosts.map((h, i) => ({ name: `h${i}`, type: sql.NVarChar(64), value: h }));
    const [satirR, maxR] = await Promise.all([query(satirSql(yer), hp), query(maxSql())]);
    const satirHam = satirR.recordset || [];
    const kesildi = satirHam.length > NP_DIZIN_TAVAN;
    const satirlar = satirHam.slice(0, NP_DIZIN_TAVAN).map((r) => ({
      host: String(r.host || '')
        .trim()
        .toUpperCase(),
      namespace: String(r.namespace || '').trim(),
      application: String(r.application || '').trim(),
      hys: bit(r.hys_deployed),
      app: bit(r.app_deployed),
      conf: bit(r.conf_exists),
      status: String(r.status || '').trim(),
      scanDate: r.scan_date || null
    }));
    return bosSonuc({ kesildi, maxTarih: maxR.recordset?.[0]?.d || null, satirlar });
  } catch (e) {
    return bosSonuc({ okunamadi: String(e?.message || e) });
  }
}

module.exports = {
  oku,
  NP_DIZIN_TAVAN,
  _ic: { yoklamaSql, satirSql, maxSql, HOST_TAVANI }
};
