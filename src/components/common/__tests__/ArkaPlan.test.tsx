// src/components/common/__tests__/ArkaPlan.test.tsx — pencere arka plani (src/components/common/ArkaPlan.tsx).
//   AP1 arka plana basip birakma kapatir; paneldeki tiklama kapatmaz
//   AP2 surukleme: panelde basilip arka planda birakilan tiklama KAPATMAZ (eski desen kapatiyordu)
//   AP3 panelden kabaran tiklama arka planin otesine (ust bilesen) yayilmaz
//   AP4 kapatabilir=false: arka plan tiklamasi hic kapatmaz
//   AP5 onKeyDown panelden kabarcikla gelir; erisilebilir rol presentation, panel dinleyicisiz
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ArkaPlan } from '../ArkaPlan';

function Kur({
  onKapat,
  ust = vi.fn(),
  tus = vi.fn(),
  kapatabilir,
}: {
  onKapat: () => void;
  ust?: () => void;
  tus?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  kapatabilir?: boolean;
}) {
  return (
    // Ust bilesen: paneldeki tiklama buraya ULASMAMALI (AP3).
    <div role="presentation" onClick={ust}>
      <ArkaPlan data-testid="arka" onKapat={onKapat} onKeyDown={tus} kapatabilir={kapatabilir}>
        <div role="dialog" aria-label="Pencere">
          <button type="button">İçeride</button>
        </div>
      </ArkaPlan>
    </div>
  );
}

const tikla = (bas: Element, birak: Element) => {
  fireEvent.mouseDown(bas);
  fireEvent.click(birak);
};

describe('ArkaPlan', () => {
  it('AP1 arka plana basip birakma kapatir; paneldeki tiklama kapatmaz', () => {
    const onKapat = vi.fn();
    render(<Kur onKapat={onKapat} />);
    const ic = screen.getByRole('button', { name: 'İçeride' });
    tikla(ic, ic);
    tikla(screen.getByRole('dialog'), screen.getByRole('dialog'));
    expect(onKapat).not.toHaveBeenCalled();
    const arka = screen.getByTestId('arka');
    tikla(arka, arka);
    expect(onKapat).toHaveBeenCalledTimes(1);
  });

  it('AP2 panelde baslayip arka planda biten surukleme kapatmaz', () => {
    const onKapat = vi.fn();
    render(<Kur onKapat={onKapat} />);
    tikla(screen.getByRole('button', { name: 'İçeride' }), screen.getByTestId('arka'));
    expect(onKapat).not.toHaveBeenCalled();
  });

  it('AP3 tiklama arka planin otesine yayilmaz', () => {
    const ust = vi.fn();
    render(<Kur onKapat={vi.fn()} ust={ust} />);
    fireEvent.click(screen.getByRole('button', { name: 'İçeride' }));
    fireEvent.click(screen.getByTestId('arka'));
    expect(ust).not.toHaveBeenCalled();
  });

  it('AP4 kapatabilir=false: arka plan tiklamasi kapatmaz', () => {
    const onKapat = vi.fn();
    render(<Kur onKapat={onKapat} kapatabilir={false} />);
    const arka = screen.getByTestId('arka');
    tikla(arka, arka);
    expect(onKapat).not.toHaveBeenCalled();
  });

  it('AP5 tuslar panelden kabarcikla gelir; arka plan presentation, panel dinleyicisiz', () => {
    const tus = vi.fn();
    render(<Kur onKapat={vi.fn()} tus={tus} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'İçeride' }), { key: 'Escape' });
    expect(tus).toHaveBeenCalledTimes(1);
    expect(tus.mock.calls[0][0].key).toBe('Escape');
    expect(screen.getByTestId('arka').getAttribute('role')).toBe('presentation');
  });
});
