// src/hooks/useTercihListesi.ts — kullanıcıya kayıtlı kısa metin listesi (sık kullanılanlar, son bakılan uygulamalar)
import { useCallback, useEffect, useState } from 'react';
import { prefsApi } from '@/api/prefsApi';
import { toast } from '@/hooks/useToast';

export const SIK_KULLANILAN = 'nav_sik_kullanilan';
export const SON_UYGULAMALAR = 'son_uygulamalar';

function coz(ham: string | undefined): string[] {
  try {
    const v: unknown = JSON.parse(ham || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const dinleyenler = new Set<(anahtar: string, liste: string[]) => void>();

function yaz(anahtar: string, liste: string[]): void {
  for (const d of dinleyenler) {
    d(anahtar, liste);
  }
  prefsApi.set({ [anahtar]: liste.length ? JSON.stringify(liste) : null }).catch(() => {
    /* tercih yazılamadı: liste yalnız bu açılışta geçerli */
  });
}

/** Değeri listenin başına alır; en fazla `enCok` kayıt kalır. */
export async function tercihListesineEkle(
  anahtar: string,
  deger: string,
  enCok: number
): Promise<void> {
  await prefsApi.getAll();
  const eski = coz(prefsApi.get(anahtar));
  if (prefsApi.okundu() && eski[0] !== deger) {
    yaz(anahtar, [deger, ...eski.filter((x) => x !== deger)].slice(0, enCok));
  }
}

export function useTercihListesi(anahtar: string): [string[], (liste: string[]) => void] {
  const [liste, setListe] = useState<string[]>([]);
  useEffect(() => {
    let canli = true;
    const dinle = (a: string, l: string[]) => {
      if (a === anahtar) {
        setListe(l);
      }
    };
    dinleyenler.add(dinle);
    void prefsApi.getAll().then(() => {
      if (canli) {
        setListe(coz(prefsApi.get(anahtar)));
      }
    });
    return () => {
      canli = false;
      dinleyenler.delete(dinle);
    };
  }, [anahtar]);
  const degistir = useCallback(
    (l: string[]) => {
      if (prefsApi.okundu()) {
        yaz(anahtar, l);
      } else {
        toast.error(
          'Tercihler okunamadı; değişiklik kaydedilmedi. Sayfayı yenileyip yeniden deneyin.'
        );
      }
    },
    [anahtar]
  );
  return [liste, degistir];
}
