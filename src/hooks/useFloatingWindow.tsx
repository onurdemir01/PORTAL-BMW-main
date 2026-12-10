// src/hooks/useFloatingWindow.tsx — Gercek bir kayan pencere gibi davranan herhangi bir
// panel/modal icin ortak surukle-tasi + koseden-boyutlandir mantigi (JobTrackerBar ve
// Self Service SurveyModal tarafindan paylasilir).
//
// PERFORMANS: surukleme/boyutlandirma sirasinda React state'i GUNCELLENMEZ (buyuk bir
// log ciktisi icin her piksel hareketinde tum agaci yeniden render etmek gozle gorulur
// takilmaya yol acar) — DOM stilini `ref` uzerinden dogrudan mutasyonla guncelleriz,
// state'e yalnizca birakildiginda (pointerup) yaziriz.
//
// autoHeight SECENEGI: form gibi degisken/kisa icerikli pencereler (Self Service
// SurveyModal) icin yukseklik BASTAN sabit bir piksel degeri DEGIL, icerige gore
// kendiliginden buyur ("auto") — aksi halde kisa bir formda pencerenin altinda
// gereksiz bosluk kalirdi. Kullanici koseden SURUKLEYEREK boyutlandirinca (yalnizca
// resize, sadece tasima degil) o andan itibaren sabit bir piksel degerine gecer;
// cagiran taraf bunu (size.h === "auto" mi degil mi) kullanarak icerideki terminali
// "compact" (sabit) ya da "fill" (kalan alani doldur) modunda gosterebilir.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface FloatingSize {
  w: number;
  h: number | 'auto';
}
export interface FloatingPos {
  x: number;
  y: number;
}

const MARGIN = 16;

export function centeredPos(w: number, h: number): FloatingPos {
  if (typeof window === 'undefined') {
    return { x: 0, y: 0 };
  }
  return {
    x: Math.max(MARGIN, Math.round((window.innerWidth - w) / 2)),
    y: Math.max(MARGIN, Math.round((window.innerHeight - h) / 2))
  };
}

// Modul sabiti: varsayilan parametre her cagrida yeni nesne uretmesin (kimlik sabit).
const VARSAYILAN_MIN_BOYUT = { w: 380, h: 240 };

export function useFloatingWindow(
  defaultSize: { w: number; h: number },
  minSize: { w: number; h: number } = VARSAYILAN_MIN_BOYUT,
  opts: { autoHeight?: boolean } = {}
) {
  const autoHeight = !!opts.autoHeight;
  const initialH: number | 'auto' = autoHeight ? 'auto' : defaultSize.h;
  const [pos, setPos] = useState<FloatingPos>(() => centeredPos(defaultSize.w, defaultSize.h));
  const [size, setSize] = useState<FloatingSize>({ w: defaultSize.w, h: initialH });
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    effMinW: number;
    effMinH: number;
  } | null>(null);

  const liveDragRef = useRef<{
    left?: string;
    top?: string;
    width?: string;
    height?: string;
  } | null>(null);
  const onPointerUpRef = useRef<() => void>(() => {});

  const onPointerMove = useCallback((e: PointerEvent) => {
    const d = dragRef.current;
    const el = ref.current;
    if (!d || !el) {
      return;
    }
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.mode === 'move') {
      const maxX = window.innerWidth - 120;
      const maxY = window.innerHeight - 40;
      const nx = Math.min(maxX, Math.max(-d.origW + 120, d.origX + dx));
      const ny = Math.min(maxY, Math.max(0, d.origY + dy));
      const left = `${nx}px`;
      const top = `${ny}px`;
      el.style.left = left;
      el.style.top = top;
      liveDragRef.current = { ...liveDragRef.current, left, top };
    } else {
      const maxW = window.innerWidth - d.origX - MARGIN;
      const maxH = window.innerHeight - d.origY - MARGIN;
      // effMinW/effMinH (baslangic gercek boyutuyla minSize'in kucugu) kullanilir — aksi
      // halde autoHeight'ta icerige-gore-kisa bir kutu (ör. 200px) minSize'e (ör. 380px)
      // ANINDA ziplar (ilk piksel hareketinde) ve kullanicidan geri KUCULTULEMEZ hale gelir.
      const nw = Math.min(maxW, Math.max(d.effMinW, d.origW + dx));
      const nh = Math.min(maxH, Math.max(d.effMinH, d.origH + dy));
      const width = `${nw}px`;
      const height = `${nh}px`;
      el.style.width = width;
      el.style.height = height;
      liveDragRef.current = { ...liveDragRef.current, width, height };
    }
  }, []);

  const onPointerUp = useCallback(() => {
    const d = dragRef.current;
    const el = ref.current;
    if (d && el) {
      const rect = el.getBoundingClientRect();
      if (d.mode === 'move') {
        // Sadece tasima — boyut NE ISE (auto ya da sabit) OYLE kalir.
        setPos({ x: rect.left, y: rect.top });
      } else {
        // Gercek bir boyutlandirma oldu — bundan sonra sabit piksel degerine gecer.
        setPos({ x: rect.left, y: rect.top });
        setSize({ w: rect.width, h: rect.height });
      }
    }
    dragRef.current = null;
    liveDragRef.current = null;
    document.body.style.userSelect = '';
    globalThis.removeEventListener('pointermove', onPointerMove);
    globalThis.removeEventListener('pointerup', onPointerUpRef.current);
  }, [onPointerMove]);

  useEffect(() => {
    onPointerUpRef.current = onPointerUp;
  }, [onPointerUp]);

  const startMove = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const el = ref.current;
      if (!el) {
        return;
      }
      const rect = el.getBoundingClientRect();
      dragRef.current = {
        mode: 'move',
        startX: e.clientX,
        startY: e.clientY,
        origX: rect.left,
        origY: rect.top,
        origW: rect.width,
        origH: rect.height,
        effMinW: minSize.w,
        effMinH: minSize.h
      };
      document.body.style.userSelect = 'none';
      globalThis.addEventListener('pointermove', onPointerMove);
      globalThis.addEventListener('pointerup', onPointerUp);
    },
    [onPointerMove, onPointerUp, minSize.w, minSize.h]
  );

  const startResize = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = ref.current;
      if (!el) {
        return;
      }
      const rect = el.getBoundingClientRect();
      const effMinW = Math.min(minSize.w, rect.width);
      const effMinH = Math.min(minSize.h, rect.height);
      dragRef.current = {
        mode: 'resize',
        startX: e.clientX,
        startY: e.clientY,
        origX: rect.left,
        origY: rect.top,
        origW: rect.width,
        origH: rect.height,
        effMinW,
        effMinH
      };
      document.body.style.userSelect = 'none';
      globalThis.addEventListener('pointermove', onPointerMove);
      globalThis.addEventListener('pointerup', onPointerUp);
    },
    [onPointerMove, onPointerUp, minSize.w, minSize.h]
  );

  const recenter = useCallback(() => {
    setSize({ w: defaultSize.w, h: initialH });
    setPos(centeredPos(defaultSize.w, autoHeight ? minSize.h : defaultSize.h));
  }, [defaultSize.w, defaultSize.h, initialH, autoHeight, minSize.h]);

  useEffect(
    () => () => {
      globalThis.removeEventListener('pointermove', onPointerMove);
      globalThis.removeEventListener('pointerup', onPointerUp);
      document.body.style.userSelect = '';
    },
    [onPointerMove, onPointerUp]
  );

  // autoHeight'ta icerik degistikce (ör. form alanlari yuklenince cok satirli hale
  // gelmesi) kutunun GERCEK yuksekligi degisir; pos.y ise BASLANGICTA sabit bir
  // varsayima gore hesaplanmisti. Kullanici henuz ELLE boyutlandirmadiysa (size.h
  // hala "auto"), her boyut degisiminde kutuyu viewport icinde kalacak sekilde DIKEY
  // olarak yeniden ortala/kelepcele — aksi halde tasan alt kisim (ör. "Baslat" butonu)
  // position:fixed oldugu icin sayfa kaydirilarak da erisilemez hale gelir.
  const sizeRef = useRef(size);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);

  useEffect(() => {
    if (!autoHeight) {
      return;
    }
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const ro = new ResizeObserver(() => {
      if (dragRef.current) {
        return;
        // aktif surukleme/boyutlandirma sirasinda mudahale etme
      }
      if (sizeRef.current.h !== 'auto') {
        return;
        // kullanici zaten elle boyutlandirdi
      }
      const rect = el.getBoundingClientRect();
      const maxTop = window.innerHeight - MARGIN - rect.height;
      const idealTop = Math.round((window.innerHeight - rect.height) / 2);
      const newTop = Math.max(MARGIN, Math.min(maxTop, idealTop));
      if (Math.abs(newTop - rect.top) > 1) {
        setPos((p) => ({ ...p, y: newTop }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [autoHeight]);

  // NOT (stabilite duzeltmesi): boyutlandirma sirasinda `output` her poll tick'inde
  // (~1.5-3sn) degisip JobTrackerBar/SurveyModal'i yeniden render ederse React
  // `pos`/`size` state degerlerini yazabilir. useLayoutEffect boyama oncesinde aktif
  // DOM mutasyonunu geri yukler — hem render icinde ref okunmaz hem de ziplanmaz.
  useLayoutEffect(() => {
    const el = ref.current;
    const live = liveDragRef.current;
    if (!dragRef.current || !el || !live) {
      return;
    }
    if (live.left !== undefined) {
      el.style.left = live.left;
    }
    if (live.top !== undefined) {
      el.style.top = live.top;
    }
    if (live.width !== undefined) {
      el.style.width = live.width;
    }
    if (live.height !== undefined) {
      el.style.height = live.height;
    }
  });

  const style: React.CSSProperties = {
    position: 'fixed',
    left: pos.x,
    top: pos.y,
    width: size.w,
    height: size.h,
    maxWidth: 'calc(100vw - 2rem)',
    maxHeight: 'calc(100vh - 2rem)'
  };

  return { ref, pos, size, style, startMove, startResize, recenter };
}

// Sağ-alt köşe için görünür, ortak boyutlandırma tutamacı JSX'i — hem JobTrackerBar
// hem SurveyModal aynı görseli kullanır.
export function ResizeHandle({
  onPointerDown
}: Readonly<{
  onPointerDown: (e: React.PointerEvent) => void;
}>) {
  return (
    <div
      onPointerDown={onPointerDown}
      title="Boyutlandırmak için sürükleyin"
      className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize flex items-end justify-end p-1 z-10"
    >
      <svg
        viewBox="0 0 10 10"
        className="w-3 h-3 text-current opacity-40"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    </div>
  );
}
