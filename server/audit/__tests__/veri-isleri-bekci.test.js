// server/audit/__tests__/veri-isleri-bekci.test.js - Veri Isleri katalogu BEKCILERI (2026-12-09).
//
// NEDEN: server/katalog/veri-isleri.json elle tutulur. Bir playbook yeni bir tabloya yazmaya baslayip burada bir ise
// baglanmazsa ekranlar o verinin kaynagini ve tetigini sessizce gostermez; bu bekciler o anda KIRMIZI olur.
//   VI1 tablolar.json'da playbook'un yazdigi (kullanilan) her tablo bir iste gecer
//   VI2 her isin her tablosu tablolar.json'da var (uydurma tablo yok)
//   VI3 tetik bicimi gecerli; kayitAnahtari Playbook Kayitlari kullanim listesinde var
//   VI4 ekran yollari uygulamanin rotalari (src/App.tsx)
//   VI5 alan Veri Katalogu'nun sabit alan kumesinde; id tekil; bayatSaat null ya da pozitif
// Mutasyonla dogrulandi: isten tablo silme -> VI1, uydurma tablo -> VI2, gecersiz tetik / anahtar -> VI3,
// olmayan yol -> VI4, gecersiz alan / tekrarlanan id -> VI5 kirmizi.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { katalogOku: tabloKatalogu, ALANLAR } = require('../veri-katalogu.cjs');
const { katalogOku, TETIK_TURLERI } = require('../veri-isleri.cjs');
const { KULLANIM } = require('../../ansible/playbook-kullanim.cjs');

const KOK = path.join(__dirname, '..', '..', '..');
const ISLER = katalogOku();
const TABLOLAR = tabloKatalogu();
const tabloAdi = (g) => `${g.db}.${g.tablo}`;

test('VI1 playbook un yazdigi her tablo bir veri isine bagli', () => {
  const yazilan = TABLOLAR.filter(
    (g) => !g.kullanilmiyor && (g.yazanlar || []).some((y) => y.tur === 'playbook')
  ).map(tabloAdi);
  assert.ok(yazilan.length >= 50, `playbook yazarli tablo sayisi ${yazilan.length}: toplayici kor`);
  const bagli = new Set(ISLER.flatMap((i) => i.tablolar || []));
  const eksik = yazilan.filter((t) => !bagli.has(t));
  assert.deepEqual(eksik, [], 'veri-isleri.json da bir ise baglanmamis tablo');
});

test('VI2 her isin tablosu tablolar.json da var', () => {
  const var_ = new Set(TABLOLAR.map(tabloAdi));
  const uydurma = ISLER.flatMap((i) =>
    (i.tablolar || []).filter((t) => !var_.has(t)).map((t) => `${i.id}: ${t}`)
  );
  assert.deepEqual(uydurma, []);
  for (const i of ISLER) {
    assert.ok((i.tablolar || []).length > 0, `${i.id}: tablo yok`);
  }
});

test('VI3 tetik bicimi gecerli; kayit anahtari kullanim listesinde', () => {
  for (const i of ISLER) {
    const t = i.tetik || {};
    assert.ok(TETIK_TURLERI.includes(t.tur), `${i.id}: gecersiz tetik turu ${t.tur}`);
    if (t.tur === 'awx') {
      assert.ok((i.playbooklar || []).length > 0, `${i.id}: awx tetigi playbook yolu ister`);
      assert.ok(String(i.onay || '').trim(), `${i.id}: awx tetigi Admin onay metni ister`);
    }
    if (t.tur === 'modul') {
      assert.ok(String(t.ekran || '').startsWith('/'), `${i.id}: modul tetigi ekran yolu ister`);
      assert.ok(String(t.not || '').trim(), `${i.id}: modul tetigi aciklama ister`);
    }
    if (t.tur === 'yok') {
      assert.ok(String(t.sebep || '').trim(), `${i.id}: tetiksiz is sebep ister`);
    }
    if (i.kayitAnahtari) {
      assert.ok(
        Object.hasOwn(KULLANIM, i.kayitAnahtari),
        `${i.id}: bilinmeyen anahtar ${i.kayitAnahtari}`
      );
    }
  }
});

test('VI4 ekran yollari uygulamanin rotalari', () => {
  const app = fs.readFileSync(path.join(KOK, 'src', 'App.tsx'), 'utf8');
  const rotalar = new Set([...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]));
  assert.ok(rotalar.size >= 20, `rota sayisi ${rotalar.size}: toplayici kor`);
  for (const i of ISLER) {
    const yollar = [
      ...(i.ekranlar || []).map((e) => e.yol),
      ...(i.tetik?.ekran ? [i.tetik.ekran] : [])
    ];
    for (const y of yollar) {
      assert.ok(rotalar.has(y), `${i.id}: ${y} uygulamada bir rota degil`);
    }
  }
});

test('VI5 alan sabit kumede, id tekil, bayatSaat null ya da pozitif', () => {
  const idler = ISLER.map((i) => i.id);
  assert.equal(new Set(idler).size, idler.length, 'tekrarlanan is id');
  for (const i of ISLER) {
    assert.match(i.id, /^[a-z0-9_]+$/, `${i.id}: id bicimi`);
    assert.ok(ALANLAR.includes(i.alan), `${i.id}: gecersiz alan ${i.alan}`);
    assert.ok(String(i.ad || '').trim(), `${i.id}: ad bos`);
    assert.ok(
      i.bayatSaat === null || (Number.isFinite(i.bayatSaat) && i.bayatSaat > 0),
      `${i.id}: bayatSaat ${i.bayatSaat}`
    );
  }
});

test('VI6 ekran eslemesindeki her is kimligi katalogda var (src/config/veriIsiEslemesi.ts)', () => {
  const src = fs.readFileSync(path.join(KOK, 'src', 'config', 'veriIsiEslemesi.ts'), 'utf8');
  const kimlikler = [...src.matchAll(/\[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1])
  );
  assert.ok(kimlikler.length >= 10, `eslemede ${kimlikler.length} kimlik: toplayici kor`);
  const katalog = new Set(ISLER.map((i) => i.id));
  const yok = [...new Set(kimlikler)].filter((k) => !katalog.has(k));
  assert.deepEqual(yok, [], 'eslemede katalogda olmayan is kimligi (ekran bos serit cizer)');
});
