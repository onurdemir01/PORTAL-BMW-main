// src/components/oco/OcoEkBilgiler.tsx — OCO ayrıntı sayfasının "Ek bilgiler" sekmesi (2026-12-14).
//
// Kullanıcı: "içeriklere kişi bilgisi vs de eklenebilmeli … ekstra label o şekilde eklenebilmeli". Kişiler (rolüyle),
// etiketler ve notlar Portal DB'de (server/oco/ek-bilgi.cjs). Ekleme herkes; düzenleme / silme yalnız ekleyen ya da
// yönetici (sunucu denetler; düğmeler yalnız kolaylık). OCO servisine yazma ayrı adım: her kayıt bunu söyler.
import React, { useState } from 'react';
import { PencilSquareIcon, TrashIcon } from '@heroicons/react/24/outline';
import { fmtDateTime } from '@/utils/datetime';
import { Chip } from '@/components/oco/OcoOrtak';
import { ekGuncelle, ekKaydet, ekSil } from '@/components/oco/ocoEkBilgi';
import type { EkTur, EkYaniti, OcoEk } from '@/components/oco/ocoEkBilgi';

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const SOLUK = 'text-[var(--text-muted)]';
const GIRDI = `h-8 px-2.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-primary)] ${ODAK}`;
const DUGME = `inline-flex items-center gap-1 h-8 px-2.5 text-xs rounded-lg border border-[var(--accent)] text-[var(--accent)] disabled:opacity-40 ${ODAK}`;
const BOLUM_ADI: Record<EkTur, string> = { kisi: 'Kişiler', etiket: 'Etiketler', not: 'Notlar' };
const YER_TUTUCU: Record<EkTur, string> = { kisi: 'ad soyad', etiket: 'gece-bakimi', not: 'not' };

/** İşlem sonucu: başarıda null, değilse sunucunun mesajı. */
function sonucHatasi(r: EkYaniti, varsayilan: string): string | null {
  if (r.ok) {
    return null;
  }
  return r.message || varsayilan;
}

interface Props {
  no: string;
  ekler: readonly OcoEk[];
  roller: readonly string[];
  /** Değişiklikten sonra listeyi yeniden okur. */
  yenile: () => void;
}

interface SatirProps {
  ek: OcoEk;
  hataYaz: (h: string | null) => void;
  yenile: () => void;
}

interface DuzenlenebilirSatirProps extends SatirProps {
  no: string;
  roller: readonly string[];
}

const IKON_DUGME = `inline-flex h-6 w-6 items-center justify-center rounded ${SOLUK} ${ODAK}`;

function Kimlik({ ek }: Readonly<{ ek: OcoEk }>) {
  const yazildi = ek.serviseYazildiAt;
  return (
    <span className={`text-[11px] ${SOLUK}`}>
      {ek.ekleyen || 'bilinmiyor'} · {fmtDateTime(ek.guncellemeAt || ek.eklemeAt || '')}
      {yazildi && ` · OCO servisine yazıldı (${fmtDateTime(yazildi)})`}
      {!yazildi && " · yalnız Portal'da"}
    </span>
  );
}

function SilDugmesi({ ek, hataYaz, yenile }: Readonly<SatirProps>) {
  if (!ek.duzenleyebilir) {
    return null;
  }
  const sil = async () => {
    hataYaz(sonucHatasi(await ekSil(ek.id), 'Silinemedi.'));
    yenile();
  };
  return (
    <button
      type="button"
      onClick={() => void sil()}
      aria-label={`${ek.deger} kaydını sil`}
      title="Sil"
      className={`${IKON_DUGME} hover:text-[var(--status-danger-text)]`}
    >
      <TrashIcon aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  );
}

function DuzenleDugmesi({ ek, ac }: Readonly<{ ek: OcoEk; ac: (acik: boolean) => void }>) {
  if (!ek.duzenleyebilir) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={() => ac(true)}
      aria-label={`${ek.deger} kaydını düzenle`}
      title="Düzenle"
      className={`${IKON_DUGME} hover:text-[var(--accent)]`}
    >
      <PencilSquareIcon aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  );
}

function Satir({ ek, no, roller, hataYaz, yenile }: Readonly<DuzenlenebilirSatirProps>) {
  const [duzenle, setDuzenle] = useState(false);
  if (duzenle) {
    return (
      <li>
        <EkFormu
          no={no}
          tur={ek.tur}
          roller={roller}
          ilk={ek}
          hataYaz={hataYaz}
          yenile={yenile}
          kapat={setDuzenle}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-2 text-xs">
      {ek.tur === 'kisi' && <Chip tone="var(--accent)">{ek.rol}</Chip>}
      {ek.tur === 'etiket' && <Chip tone="var(--accent)">#{ek.deger}</Chip>}
      {ek.tur !== 'etiket' && (
        <span className="min-w-0 whitespace-pre-wrap break-words text-[var(--text-primary)]">
          {ek.deger}
        </span>
      )}
      <Kimlik ek={ek} />
      <DuzenleDugmesi ek={ek} ac={setDuzenle} />
      <SilDugmesi ek={ek} hataYaz={hataYaz} yenile={yenile} />
    </li>
  );
}

/** Varsa günceller (tür değişmez), yoksa ekler. */
type Kayit = OcoEk | undefined;

async function kaydet(no: string, ilk: Kayit, govde: Partial<OcoEk>): Promise<EkYaniti> {
  if (ilk) {
    return ekGuncelle(ilk.id, govde);
  }
  return ekKaydet(no, govde);
}

/** Formun kipi: düzenleme ya da yeni kayıt (etiket ve düğme adı buna göre). */
function kip(ilk: OcoEk | undefined): { ad: string; dugme: string } {
  if (ilk) {
    return { ad: 'düzenle', dugme: 'Kaydet' };
  }
  return { ad: 'yeni', dugme: 'Ekle' };
}

interface FormProps {
  no: string;
  tur: EkTur;
  roller: readonly string[];
  hataYaz: (h: string | null) => void;
  yenile: () => void;
  /** Düzenlenen kayıt; yoksa yeni kayıt formu. */
  ilk?: OcoEk;
  /** Düzenleme formunu kapatır (İptal ya da başarılı kayıt). */
  kapat?: (acik: boolean) => void;
}

function EkFormu({ no, tur, roller, hataYaz, yenile, ilk, kapat }: Readonly<FormProps>) {
  const [deger, setDeger] = useState(ilk?.deger ?? '');
  const [rol, setRol] = useState(ilk?.rol || roller[0] || '');
  const [mesgul, setMesgul] = useState(false);
  const gonder = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setMesgul(true);
    const r = await kaydet(no, ilk, { tur, rol, deger });
    setMesgul(false);
    if (r.ok && !ilk) {
      setDeger('');
    }
    if (r.ok) {
      kapat?.(false);
    }
    hataYaz(sonucHatasi(r, 'Kaydedilemedi.'));
    yenile();
  };
  const k = kip(ilk);
  const etiket = `${BOLUM_ADI[tur]}: ${k.ad}`;
  return (
    <form
      onSubmit={(e) => void gonder(e)}
      className="flex flex-wrap items-center gap-1.5"
      aria-label={etiket}
    >
      {tur === 'kisi' && (
        <select
          value={rol}
          onChange={(e) => setRol(e.target.value)}
          aria-label="Rol"
          className={GIRDI}
        >
          {roller.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      )}
      {tur === 'not' && (
        <textarea
          value={deger}
          onChange={(e) => setDeger(e.target.value)}
          placeholder={YER_TUTUCU[tur]}
          aria-label="Not metni"
          rows={2}
          className={`${GIRDI} h-auto min-w-[18rem] py-1.5`}
        />
      )}
      {tur !== 'not' && (
        <input
          value={deger}
          onChange={(e) => setDeger(e.target.value)}
          placeholder={YER_TUTUCU[tur]}
          aria-label={`${BOLUM_ADI[tur]} değeri`}
          className={GIRDI}
        />
      )}
      <button type="submit" disabled={mesgul || !deger.trim()} className={DUGME}>
        {k.dugme}
      </button>
      {kapat && (
        <button
          type="button"
          onClick={() => kapat(false)}
          className={`${GIRDI} inline-flex items-center`}
        >
          İptal
        </button>
      )}
    </form>
  );
}

export default function OcoEkBilgiler({ no, ekler, roller, yenile }: Readonly<Props>) {
  const [hata, setHata] = useState<string | null>(null);
  const turler: EkTur[] = ['kisi', 'etiket', 'not'];
  return (
    <div className="space-y-4" data-testid="oco-ek-bilgiler">
      <p className={`text-[11px] ${SOLUK}`}>
        Bu bilgiler Portal'da tutulur. OCO servisine yazma ayrı bir adım; yazılmayan kayıtlar
        "yalnız Portal'da" yazar. Düzenleme ve silme yalnız ekleyen ya da yönetici.
      </p>
      {hata && (
        <p role="alert" className="text-[12px] text-[var(--status-danger-text)]">
          {hata}
        </p>
      )}
      {turler.map((tur) => {
        const bolum = ekler.filter((e) => e.tur === tur);
        return (
          <section key={tur} className="space-y-1.5" aria-label={BOLUM_ADI[tur]}>
            <h2 className="text-xs font-semibold text-[var(--text-secondary)]">
              {BOLUM_ADI[tur]} ({bolum.length})
            </h2>
            <ul className="space-y-1">
              {bolum.map((e) => (
                <Satir
                  key={e.id}
                  ek={e}
                  no={no}
                  roller={roller}
                  hataYaz={setHata}
                  yenile={yenile}
                />
              ))}
            </ul>
            <EkFormu no={no} tur={tur} roller={roller} hataYaz={setHata} yenile={yenile} />
          </section>
        );
      })}
    </div>
  );
}
