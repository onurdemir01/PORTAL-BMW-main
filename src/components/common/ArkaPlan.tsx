// src/components/common/ArkaPlan.tsx — pencere arka plani: yalniz arka planin KENDISINE basilip birakilinca kapatir.
//
// ESKI DESEN: arka plan `onClick={kapat}`, pencere paneli `onClick={(e) => e.stopPropagation()}`. Iki sorunu vardi:
//   * Panel `role="dialog"` etkilesimsiz bir oge; ustundeki tiklama dinleyicisi erisilebilirlik kurali
//     (Sonar S6847 / S1082) ihlaliydi, yardimci teknolojiye "tiklanir" diye yanlis bir ipucu veriyordu.
//   * Surukleme tuzagi (bkz. backdropDismiss.ts): panelde baslayip arka planda biten metin secimi, tiklamayi
//     arka plana dusurup pencereyi kapatiyordu.
// Bu bilesen useBackdropDismiss'i sarar: panelin dinleyiciye ihtiyaci kalmaz. Panelden kabaran tiklama
// arka planin OTESINE yayilmaz (eski stopPropagation'in korudugu sinir aynen durur).
// Klavye kisayollari (Esc, odak tuzagi) `onKeyDown` ile buraya verilir; panelden kabarcikla gelir.
import type React from 'react';
import { useBackdropDismiss } from './backdropDismiss';

type Props = Omit<React.HTMLAttributes<HTMLDivElement>, 'onClick' | 'onMouseDown' | 'role'> & {
  onKapat: () => unknown;
  /** false: arka plan tiklamasi kapatmaz (kullanici girdisi tasiyan pencereler). */
  kapatabilir?: boolean;
};

export function ArkaPlan({ onKapat, kapatabilir = true, children, ...rest }: Props) {
  const bd = useBackdropDismiss(() => {
    onKapat();
  }, kapatabilir);
  return (
    <div
      {...rest}
      role="presentation"
      onMouseDown={bd.onMouseDown}
      onClick={(e) => {
        e.stopPropagation();
        bd.onClick(e);
      }}
    >
      {children}
    </div>
  );
}
