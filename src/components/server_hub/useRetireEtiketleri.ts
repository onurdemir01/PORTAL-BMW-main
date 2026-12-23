// src/components/server_hub/useRetireEtiketleri.ts — Retirement etiketi verisinin ortak okuması.
//
// Veri yalnız `gerek` olunca iner. `host` verilirse yalnız o sunucunun etiketleri iner (tüm filo 2000
// sunucuda ~1,4 MB) ve modül düzeyinde tutulur: panel yeniden açılınca hemen görünür, TAZE_MS'den
// eskiyse arkada tazelenir. Okunamazsa sebep `retireHata`'da kalır: ekran sonsuza kadar "yükleniyor"
// ya da "etiket yok" demez.
import { useCallback, useState } from 'react';
import { serverHubApi, type ShRetireSonuc } from '@/api/serverHubApi';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import * as shOnbellek from './shOnbellek';

export function useRetireEtiketleri(gerek: boolean, host?: string) {
  const anahtar = host ? `retire:${host}` : null;
  const [retire, setRetire] = useState<ShRetireSonuc | null>(() =>
    anahtar ? shOnbellek.oku<ShRetireSonuc>(anahtar) : null
  );
  const [retireHata, setRetireHata] = useState('');
  const [retireYuk, setRetireYuk] = useState(false);
  const retireYukle = useCallback(
    async (fresh = false) => {
      setRetireYuk(true);
      try {
        const r = await serverHubApi.retireEtiketleri(fresh, host);
        if (r.ok) {
          setRetire(r);
          if (anahtar) {
            shOnbellek.yaz(anahtar, r);
          }
        }
        setRetireHata(r.ok ? '' : r.message || 'Sunucu hatası.');
      } catch (e: unknown) {
        setRetireHata(e instanceof Error ? e.message : String(e));
      } finally {
        setRetireYuk(false);
      }
    },
    [host, anahtar]
  );
  useAsyncEffect(async () => {
    const eski = !!anahtar && shOnbellek.yas(anahtar) > shOnbellek.TAZE_MS;
    if (gerek && (!retire || eski)) {
      await retireYukle();
    }
  }, [gerek, retire, retireYukle, anahtar]);
  return { retire, retireHata, retireYuk, retireYukle };
}
