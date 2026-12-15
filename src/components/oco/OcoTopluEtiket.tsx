// src/components/oco/OcoTopluEtiket.tsx — Tablo'da seçili OCO'lara toplu etiket ekle / kaldır (2026-12-15).
//
// Kullanıcı: "OCO'lara label ekleyebileyim" (toplu etiketleme). Ekle o etiketi zaten taşıyanı atlar; Kaldır yalnız
// kullanıcının silebildiği etiketleri siler, kalanını "yetkisiz" diye söyler (sunucu: server/oco/ek-bilgi.cjs).
import React, { useContext, useId, useState } from 'react';
import { EkBaglami, topluEtiket, type TopluIslem, type TopluSonuc } from './ocoEkBilgi';

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const GIRDI = `h-8 px-2.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-primary)] ${ODAK}`;
const DUGME = `h-8 px-2.5 text-xs rounded-lg border border-[var(--accent)] text-[var(--accent)] disabled:opacity-40 ${ODAK}`;

const hataSonucu = (e: Error): TopluSonuc => ({ ok: false, message: e.message });

/** Sunucu sonucunu tek cümleye çevirir (hangi sayı 0 değilse o yazılır). */
export function sonucMetni(s: TopluSonuc): string {
  if (!s.ok) {
    return s.message || 'Toplu etiket uygulanamadı.';
  }
  const parcalar: string[] = [];
  const ekle = (n: number | undefined, metin: string) => {
    if (n) {
      parcalar.push(`${n} ${metin}`);
    }
  };
  ekle(s.eklenen, "OCO'ya eklendi");
  ekle(s.zatenVar, 'zaten vardı');
  ekle(s.sinirda, 'ek bilgi sınırında');
  ekle(s.kaldirilan, 'kaldırıldı');
  ekle(s.yetkisiz, 'başkasının etiketi (yetki yok)');
  ekle(s.yok, 'bu etiketi taşımıyordu');
  return parcalar.join(' · ') || 'Değişiklik yok.';
}

interface Props {
  nolar: readonly number[];
  /** Sonuç metni Tablo'da kalır (çubuk seçim temizlenince kaybolur). */
  sonucYaz: (metin: string | null) => void;
  /** Başarıda seçim temizlenir. */
  secimYaz: (secim: Set<number>) => void;
}

export default function OcoTopluEtiket({ nolar, sonucYaz, secimYaz }: Readonly<Props>) {
  const baglam = useContext(EkBaglami);
  const listeId = useId();
  const [deger, setDeger] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const uygula = async (islem: TopluIslem) => {
    setMesgul(true);
    const s = await topluEtiket(nolar, deger, islem).catch(hataSonucu);
    setMesgul(false);
    sonucYaz(sonucMetni(s));
    if (s.ok) {
      secimYaz(new Set());
      baglam.yenile();
    }
  };
  const kapali = mesgul || !deger.trim();
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--accent)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
      data-testid="oco-toplu-etiket"
    >
      <span className="font-medium text-[var(--text-primary)]">{nolar.length} OCO seçili</span>
      <input
        value={deger}
        onChange={(e) => setDeger(e.target.value)}
        list={listeId}
        placeholder="etiket"
        aria-label="Toplu etiket"
        className={GIRDI}
      />
      <datalist id={listeId}>
        {baglam.etiketler.map((e) => (
          <option key={e} value={e} />
        ))}
      </datalist>
      <button type="button" disabled={kapali} onClick={() => void uygula('ekle')} className={DUGME}>
        Seçilenlere ekle
      </button>
      <button
        type="button"
        disabled={kapali}
        onClick={() => void uygula('kaldir')}
        className={DUGME}
      >
        Seçilenlerden kaldır
      </button>
    </div>
  );
}
