// server/util/csv-hucre.cjs - sunucuda uretilen CSV'lerin (';' ayracli, Turkce Excel) hucre kurali.
//
// FORMUL KORUMASI: Excel ve LibreOffice = + - @ ile baslayan hucreyi formul sayar; tirnaklamak bunu engellemez.
// Degerler sunuculardan okunur, bu yuzden boyle METIN (sekme ya da CR ile baslayan da) "'" onekiyle yazilir.
// Sayi ve bos deger aynen yazilir. Arayuzdeki esi: src/utils/csv.ts.
'use strict';

function csvHucre(v) {
  if (v == null) {
    return '';
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? String(v) : '';
  }
  if (typeof v === 'boolean') {
    return v ? '1' : '0';
  }
  if (v instanceof Date) {
    return Number.isFinite(v.getTime()) ? v.toISOString() : '';
  }
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return /[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

module.exports = { csvHucre };
