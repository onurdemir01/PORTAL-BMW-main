// src/hooks/useVeriIsleri.ts — Veri İşleri listesinin paylaşılan okuması (veriIsleriApi; sayfa başına tek istek).
//
// "okunamadı" ile "yok" ayrıdır: istek düşerse `hata` dolar, liste boş sayılmaz.
import { useCallback, useEffect, useState } from 'react';
import { useAsyncEffect } from './useAsyncEffect';
import { veriIsleriDinle, veriIsleriListesi, type ViListe } from '@/api/veriIsleriApi';

export type VeriIsleriDurumu =
  { durum: 'yukleniyor' } | { durum: 'hata'; hata: string } | { durum: 'hazir'; liste: ViListe };

export function useVeriIsleri(): { s: VeriIsleriDurumu; yenile: (taze?: boolean) => void } {
  const [s, setS] = useState<VeriIsleriDurumu>({ durum: 'yukleniyor' });
  const [surum, setSurum] = useState({ n: 0, taze: false });
  useEffect(() => veriIsleriDinle(() => setSurum((x) => ({ n: x.n + 1, taze: false }))), []);
  useAsyncEffect(
    async (alive) => {
      try {
        const liste = await veriIsleriListesi({ taze: surum.taze });
        if (alive()) {
          setS({ durum: 'hazir', liste });
        }
      } catch (e) {
        if (alive()) {
          setS({ durum: 'hata', hata: e instanceof Error ? e.message : String(e) });
        }
      }
    },
    [surum]
  );
  const yenile = useCallback((taze = false) => setSurum((x) => ({ n: x.n + 1, taze })), []);
  return { s, yenile };
}
