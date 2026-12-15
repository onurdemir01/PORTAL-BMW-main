// src/components/oco/OcoHizliEtiket.tsx — satır açılınca / takvim panelinde OCO'nun etiketleri: ekle, kaldır (2026-12-15).
//
// Kullanıcı: "OCO'lara label ekleyebileyim". Ayrıntı sayfasına gitmeden: etiketler çip, × yalnız ekleyene ya da
// yöneticiye (sunucu zaten denetler), "etiket ekle" alanı bilinen etiketleri önerir. Değişince sayfanın özetleri
// yeniden okunur (rozetler, süzgeç, Tablo, Excel güncellenir). Kayıt Portal DB'de (server/oco/ek-bilgi.cjs).
import React, { useContext, useId, useState } from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { Chip, type OcoRow } from '@/components/oco/OcoOrtak';
import { ocoKopya } from '@/components/oco/ocoNumara';
import { EkBaglami, ekKaydet, ekListele, ekSil, type EkYaniti, type OcoEk } from './ocoEkBilgi';

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const GIRDI = `h-7 px-2 text-[11px] rounded-md border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-primary)] ${ODAK}`;
const DUGME = `h-7 px-2 text-[11px] rounded-md border border-[var(--accent)] text-[var(--accent)] disabled:opacity-40 ${ODAK}`;

function hataMetni(r: EkYaniti, varsayilan: string): string | null {
  if (r.ok) {
    return null;
  }
  return r.message || varsayilan;
}

type EkYazici = (ekler: OcoEk[] | null) => void;
const OKUNAMADI: EkYaniti = { ok: false };

async function etiketleriOku(no: string, alive: () => boolean, yaz: EkYazici) {
  const y = await ekListele(no).catch(() => OKUNAMADI);
  if (alive()) {
    yaz((y.ok && (y.ekler || []).filter((e) => e.tur === 'etiket')) || null);
  }
}

export default function OcoHizliEtiket({ r }: Readonly<{ r: OcoRow }>) {
  const no = ocoKopya(r) || '';
  const baglam = useContext(EkBaglami);
  const listeId = useId();
  const [etiketler, setEtiketler] = useState<OcoEk[] | null>([]);
  const [surum, setSurum] = useState(0);
  const [deger, setDeger] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  useAsyncEffect((alive) => etiketleriOku(no, alive, setEtiketler), [no, surum]);

  const bitti = (h: string | null) => {
    setHata(h);
    setMesgul(false);
    setSurum((n) => n + 1);
    baglam.yenile();
  };
  const ekle = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setMesgul(true);
    const y = await ekKaydet(no, { tur: 'etiket', deger });
    if (y.ok) {
      setDeger('');
    }
    bitti(hataMetni(y, 'Etiket eklenemedi.'));
  };
  const kaldir = async (ek: OcoEk) => {
    setMesgul(true);
    bitti(hataMetni(await ekSil(ek.id), 'Etiket kaldırılamadı.'));
  };
  if (!no) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="oco-hizli-etiket">
      <span className="text-[var(--text-muted)]">Etiketler:</span>
      {etiketler === null && <span className="text-[var(--status-warning-text)]">okunamadı</span>}
      {(etiketler || []).map((ek) => (
        <span key={ek.id} className="inline-flex items-center gap-0.5">
          <Chip tone="var(--accent)">#{ek.deger}</Chip>
          {ek.duzenleyebilir && (
            <button
              type="button"
              onClick={() => void kaldir(ek)}
              disabled={mesgul}
              aria-label={`${ek.deger} etiketini kaldır`}
              className={`inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--status-danger-text)] ${ODAK}`}
            >
              <XMarkIcon aria-hidden="true" className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      <form
        onSubmit={(e) => void ekle(e)}
        className="inline-flex items-center gap-1"
        aria-label="Etiket ekle"
      >
        <input
          value={deger}
          onChange={(e) => setDeger(e.target.value)}
          list={listeId}
          placeholder="etiket ekle"
          aria-label="Yeni etiket"
          className={GIRDI}
        />
        <datalist id={listeId}>
          {baglam.etiketler.map((e) => (
            <option key={e} value={e} />
          ))}
        </datalist>
        <button type="submit" disabled={mesgul || !deger.trim()} className={DUGME}>
          Ekle
        </button>
      </form>
      {hata && (
        <span role="alert" className="text-[var(--status-danger-text)]">
          {hata}
        </span>
      )}
    </div>
  );
}
