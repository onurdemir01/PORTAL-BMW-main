// src/components/admin/tabs/veriIsleriSaf.ts — Admin › Veri İşleri süzgeçleri (saf; bileşensiz test edilir).
import type { VeriIsi } from '@/api/veriIsleriApi';

export type Suzgec = 'tum' | 'bayat' | 'yapilandirilmamis' | 'calisiyor';

export const SUZGECLER: readonly { id: Suzgec; etiket: string }[] = [
  { id: 'tum', etiket: 'Tümü' },
  { id: 'bayat', etiket: 'Bayat' },
  { id: 'yapilandirilmamis', etiket: 'Şablonu çözülemeyen' },
  { id: 'calisiyor', etiket: 'Çalışıyor' }
];

/** İş bu süzgeçte görünür mü? "Şablonu çözülemeyen" yalnız AWX'ten tetiklenen işlerde anlamlıdır. */
export function suzgecteMi(is: VeriIsi, s: Suzgec): boolean {
  switch (s) {
    case 'bayat':
      return is.tazelik === 'bayat';
    case 'yapilandirilmamis':
      return is.tetik.tur === 'awx' && is.sablon?.durum !== 'hazir';
    case 'calisiyor':
      return Boolean(is.kosu?.calisan);
    default:
      return true;
  }
}
