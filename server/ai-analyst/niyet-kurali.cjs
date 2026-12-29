// server/ai-analyst/niyet-kurali.cjs — is baslatan arac yalniz kullanicinin KENDI yazdigini calistirir (2026-12-29).
//
// Model, okudugu gunluk ya da envanter metninden etkilenebilir; kullanicinin son mesajindan etkilenemez. Sablon
// numarasi, limit ve degisken degerleri o mesajda gecmiyorsa is baslamaz.
'use strict';

const AYRAC = /[\s,;"'`’“”(){}[\]=<>|]+/u;
const kelimeler = (metin) =>
  String(metin ?? '')
    .toLowerCase()
    .split(AYRAC)
    .map((k) => k.replace(/^#/, '').replace(/[.:!?]{1,3}$/, ''))
    .filter(Boolean);

function* degerler(v) {
  if (v && typeof v === 'object') {
    for (const alt of Object.values(v)) {
      yield* degerler(alt);
    }
  } else if (v !== undefined && v !== null) {
    yield v;
  }
}

/** Kullanicinin mesajinda GECMEYEN ilk deger; hepsi geciyorsa null. */
function yazilmayanDeger(mesaj, { templateId, extraVars, limit }) {
  const yazilan = new Set(kelimeler(mesaj));
  // Bos limit "limit yok" demektir; bos ya da yalniz ayractan olusan DEGISKEN degeri ise yazilmamis sayilir.
  for (const v of degerler([templateId, limit || null, extraVars])) {
    const parcalar = kelimeler(v);
    if (!parcalar.length || !parcalar.every((k) => yazilan.has(k))) {
      return String(v) || '(boş değer)';
    }
  }
  return null;
}

module.exports = { yazilmayanDeger };
