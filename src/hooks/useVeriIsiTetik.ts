// src/hooks/useVeriIsiTetik.ts — bir veri işini "Şimdi çalıştır" (Admin): onay → başlatma → AWX işini izleme.
//
// Sunucu son TAM koşuyu aynı parametrelerle yeniden başlatır (AWX relaunch); onay penceresi hangi koşunun
// yeniden başlatılacağını söyler. İş bitince paylaşılan liste düşürülür, şeritler yeni durumu okur.
import { useEffect, useState } from 'react';
import type { OnaySecenekleri } from '@/components/common/OnayPenceresi';
import { fmtDateTime } from '@/utils/datetime';
import {
  BITMIS_DURUMLAR,
  veriIsiCalistir,
  veriIsiDurumu,
  veriIsleriTazele,
  type VeriIsi,
  type ViKosu
} from '@/api/veriIsleriApi';

const IZLEME_MS = 5000;

export type TetikDurumu =
  | { tur: 'bos' }
  | { tur: 'basliyor' }
  | { tur: 'izleniyor'; jobId: number; awxDurum: string }
  | { tur: 'bitti'; jobId: number; awxDurum: string }
  | { tur: 'hata'; mesaj: string };

const KOSU_TURU: Readonly<Record<string, string>> = {
  scheduled: 'zamanlanmış',
  manual: 'elle',
  relaunch: 'yeniden başlatma'
};

export function kosuTanimi(k: ViKosu): string {
  const tur = KOSU_TURU[k.tur] || k.tur || 'tür bilinmiyor';
  return `AWX #${k.id} (${tur}, ${k.bitis ? fmtDateTime(k.bitis) : 'bitiş yok'})`;
}

/** Tetik neden kapalı? null = açık. Saf işlev. */
export function tetikEngeli(is: VeriIsi): string | null {
  if (is.tetik.tur !== 'awx') {
    return is.tetik.tur === 'modul'
      ? 'Bu iş kendi ekranından tetiklenir.'
      : 'Bu iş bir tarama değil.';
  }
  if (is.sablon?.durum !== 'hazir') {
    return 'AWX şablonu çözülemedi (Admin › Veri İşleri).';
  }
  if (is.kosu?.calisan) {
    return `Zaten çalışıyor: AWX #${is.kosu.calisan.id}.`;
  }
  if (!is.kosu?.yenidenCalistirilacak) {
    return 'Yeniden başlatılabilecek tam koşu yok: son koşuların hepsi seçili sunucularla (Şimdi tara / toplu işler), zamanlanmış koşu da bulunamadı. Tüm filo için bir koşuyu AWX’ten başlatın.';
  }
  return null;
}

/** `onayla`: cagiran bilesenin `useOnay()`i; onay penceresini o bilesen cizer (ON2). */
export function useVeriIsiTetik(is: VeriIsi, onayla: (s: OnaySecenekleri) => Promise<boolean>) {
  const [durum, setDurum] = useState<TetikDurumu>({ tur: 'bos' });
  const izlenen = durum.tur === 'izleniyor' ? durum.jobId : null;

  useEffect(() => {
    if (izlenen == null) {
      return undefined;
    }
    let canli = true;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    const bak = async () => {
      try {
        const st = await veriIsiDurumu(is.id, izlenen);
        if (!canli) {
          return;
        }
        if (BITMIS_DURUMLAR.has(st.durum)) {
          setDurum({ tur: 'bitti', jobId: izlenen, awxDurum: st.durum });
          veriIsleriTazele();
          return;
        }
        setDurum({ tur: 'izleniyor', jobId: izlenen, awxDurum: st.durum });
      } catch (e) {
        if (!canli) {
          return;
        }
        setDurum({
          tur: 'hata',
          mesaj: `AWX #${izlenen} izlenemedi: ${e instanceof Error ? e.message : String(e)}`
        });
        return;
      }
      zamanlayici = setTimeout(bak, IZLEME_MS);
    };
    zamanlayici = setTimeout(bak, IZLEME_MS);
    return () => {
      canli = false;
      clearTimeout(zamanlayici);
    };
  }, [izlenen, is.id]);

  const calistir = async () => {
    const aday = is.kosu?.yenidenCalistirilacak;
    const metin = [is.onay, aday ? `Yeniden başlatılacak koşu: ${kosuTanimi(aday)}.` : '']
      .filter(Boolean)
      .join('\n\n');
    if (!(await onayla({ baslik: `${is.ad}: şimdi çalıştır`, metin, onayMetni: 'Çalıştır' }))) {
      return;
    }
    setDurum({ tur: 'basliyor' });
    try {
      const r = await veriIsiCalistir(is.id);
      setDurum({ tur: 'izleniyor', jobId: r.jobId, awxDurum: r.durum });
    } catch (e) {
      setDurum({ tur: 'hata', mesaj: e instanceof Error ? e.message : String(e) });
    }
  };

  return { durum, calistir };
}
