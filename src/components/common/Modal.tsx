// src/components/common/Modal.tsx — ortak pencere
import React, { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { useBackdropDismiss } from './backdropDismiss';
import { hareketAz } from '@/utils/hareket';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'wide';
  /** Arka plana tiklayinca kapansin mi. Kullanici girdisi tasiyan pencerelerde
   *  false verin: tek yanlis tiklama formu silmesin. Varsayilan true. */
  dismissOnBackdrop?: boolean;
  children: React.ReactNode;
}

const SIZE_MAP = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
  // Liste/tablo pencereleri (kullanici, 2026-09-17: "cok kucuk aciliyor, iyice buyuk acilsin"):
  // ekranin ~%95'i, ust siniri 90rem.
  wide: 'max-w-[min(90rem,95vw)]'
};

// UST USTE PENCERE YIGINI (2026-11-08). Her acik Modal `window`a kendi keydown dinleyicisini
// ekler. Bir pencerenin ICINDEN ikincisi acildiginda (or. FieldOverridesModal icinde surum geri
// yukleme onayi) ESC IKISINI BIRDEN kapatiyordu ve alttaki pencerenin Tab tuzagi odagi ustteki
// pencereden "disari kacti" sanip geri cekiyordu. Tuslara yalniz EN USTTEKI pencere yanit verir.
// Sayfa kaydirma kilidi de sayacla: ustteki kapaninca alttaki acikken sayfa kaymaya baslamasin.
const acikPencereler: object[] = [];
let kaydirmaKilidi = 0;

/** Bu kadar ogeden buyuk pencerenin goruntusu kopyalanmaz (liste pencereleri): aninda kapanir. */
const HAYALET_EN_COK = 1500;

/**
 * KAPANIS HAREKETI: pencere React icin ANINDA kapanir (odak, ESC yigini, testler beklemez); yerine etkilesimsiz bir
 * goruntusu 140 ms solar. Boylece kapanis hicbir tiklamayi bekletmez.
 */
function hayaletCiz(kap: HTMLElement): void {
  if (
    typeof kap.animate !== 'function' ||
    hareketAz() ||
    kap.getElementsByTagName('*').length > HAYALET_EN_COK
  ) {
    return;
  }
  const h = kap.cloneNode(true) as HTMLElement;
  for (const ad of ['role', 'aria-modal', 'aria-labelledby']) {
    h.removeAttribute(ad);
  }
  for (const el of h.querySelectorAll('[id]')) {
    el.removeAttribute('id');
  }
  h.setAttribute('aria-hidden', 'true');
  h.inert = true;
  h.classList.remove('animate-fade-in');
  h.style.pointerEvents = 'none';
  const panel = h.querySelector<HTMLElement>('.animate-scale-in');
  panel?.classList.remove('animate-scale-in');
  document.body.append(h);
  const secenek = { duration: 140, easing: 'ease-out', fill: 'forwards' as const };
  panel?.animate([{ transform: 'none' }, { transform: 'scale(0.98)' }], secenek);
  h.animate([{ opacity: 1 }, { opacity: 0 }], secenek).finished.finally(() => h.remove());
}

// PatternFly Modal: duz beyaz kutu (3px kose), 20px Red Hat Display baslik,
// sag ustte kapat butonu, altta SOLA hizali aksiyon barı (PF konvansiyonu).
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  footer,
  size = 'md',
  dismissOnBackdrop = true,
  children
}: Props) {
  const kapRef = useRef<HTMLDivElement>(null);
  const backdrop = useBackdropDismiss(onClose, dismissOnBackdrop);
  const panelRef = useRef<HTMLDivElement>(null);
  // Pencerenin erisilebilir adi basliktir (2026-11-26): role="dialog" adsizdi; ekran okuyucu her pencereyi
  // adsiz "iletisim kutusu" diye duyuruyordu.
  const baslikId = useId();
  // Modal acilmadan ONCE odakta olan oge — kapaninca odak buraya GERI verilir.
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // ── ODAK TUZAGI (2026-08-28) ─────────────────────────────────────────────────
  // ESC zaten vardi ama odak yonetimi HIC yoktu. Iki somut sonuc:
  //   * Modal acilinca odak SAYFADA kaliyordu; klavye kullanicisi Tab'a basinca
  //     modalin ARKASINDAKI ogelerde geziniyor, gorunmeyen bir dugmeye basabiliyordu.
  //   * Modal kapaninca odak <body>'ye dusuyor ve bir sonraki Tab sayfanin EN
  //     BASINDAN basliyordu — kullanici kaldigi yeri kaybediyordu.
  // `aria-modal="true"` bunu KENDILIGINDEN yapmaz; yalnizca yardimci teknolojiye
  // "arkasi gizli" der, Tab sirasini degistirmez.
  // onClose REF'te tutulur (2026-09-15 kullanici bildirimi): asagidaki efekt `onClose`a
  // bagliydi ve `onClose={() => setX(null)}` gibi satir-ici bir fonksiyon her render'da
  // YENIDEN olusur -> her tus vurusu (state degisimi) efekti yeniden calistirip odagi
  // ILK odaklanabilir ogeye (kapatma X'i) tasiyordu; textarea'ya yazilamiyordu
  // (Nginx Audit > istisna notu). Efekt artik yalniz `open` degisince kosar.
  const onCloseRef = useRef(onClose);
  // Ref LAYOUT efektinde, klavye kaydindan ONCE tazelenir: ilk karedeki ESC guncel onClose'u
  // cagirir (pasif efektte uzun omurlu ustte bir onceki cizimin onClose'u cagriliyordu).
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // ILK KAREDEN itibaren (2026-11-27): pencere yigina ve klavyeye LAYOUT efektinde, tarayici onu
  // cizmeden once girer. Pasif efektte (useEffect) bir pencerenin icinden acilan ikincisi ilk
  // karelerde yiginda yoktu; arada basilan ESC alttaki pencereyi kapatiyordu.
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    returnFocusRef.current = document.activeElement as HTMLElement | null;

    // Acilista odagi panele tasi. Odaklanabilir bir oge varsa ONA, yoksa panelin
    // kendisine (panel `tabIndex={-1}` tasir).
    const focusables = () =>
      Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);

    const first = focusables()[0];
    (first ?? panelRef.current)?.focus();

    const kimlik = {};
    acikPencereler.push(kimlik);
    const kap = kapRef.current;

    function onKey(e: KeyboardEvent) {
      if (acikPencereler[acikPencereler.length - 1] !== kimlik) {
        return;
      }
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') {
        return;
      }
      const list = focusables();
      if (list.length === 0) {
        e.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const firstEl = list[0];
      const lastEl = list[list.length - 1];
      const active = document.activeElement;
      // Uc noktalarda dongu: son ogeden Tab basa, ilk ogeden Shift+Tab sona.
      if (!e.shiftKey && active === lastEl) {
        e.preventDefault();
        firstEl.focus();
      } else if (e.shiftKey && active === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (panelRef.current && active && !panelRef.current.contains(active)) {
        // Odak bir sekilde disari kactiysa (or. tarayici adres cubugundan donus) geri al.
        e.preventDefault();
        (e.shiftKey ? lastEl : firstEl).focus();
      }
    }

    globalThis.addEventListener('keydown', onKey);
    return () => {
      globalThis.removeEventListener('keydown', onKey);
      const i = acikPencereler.indexOf(kimlik);
      if (i >= 0) {
        acikPencereler.splice(i, 1);
      }
      if (kap) {
        hayaletCiz(kap);
      }
      // Odagi TETIKLEYEN ogeye geri ver. Oge bu arada DOM'dan kalktiysa (or. silme
      // onayindan sonra satir gitti) sessizce gec — hataya donusturme.
      const target = returnFocusRef.current;
      if (target && document.contains(target)) {
        target.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    kaydirmaKilidi += 1;
    document.body.style.overflow = 'hidden';
    return () => {
      kaydirmaKilidi -= 1;
      if (kaydirmaKilidi === 0) {
        document.body.style.overflow = '';
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div
      ref={kapRef}
      /* ACILIS HAREKETI (2026-11-08): ortu solarak, panel hafif buyuyerek gelir (animations.css,
         0.18 / 0.22 sn). Pencere eskiden aniden beliriyordu. Hareket azaltma tercihinde index.css'teki
         genel kural sureyi sifirlar. Kapanis: hayaletCiz. */
      className="fixed inset-0 z-[1000] overflow-y-auto p-4 animate-fade-in"
      style={{ background: 'rgba(3,3,3,0.62)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? baslikId : undefined}
    >
      <div className="min-h-full flex items-center justify-center" {...backdrop}>
        <div
          ref={panelRef}
          tabIndex={-1}
          className={`relative w-full ${SIZE_MAP[size]} flex flex-col max-h-[calc(100dvh-2rem)] my-4 outline-none animate-scale-in`}
          style={{
            background: 'var(--bg-surface)',
            boxShadow: 'var(--shadow-lg)',
            borderRadius: 'var(--radius-md)'
          }}
        >
          <div className="flex items-start gap-3 px-6 pt-6 pb-4 flex-shrink-0">
            {Icon && (
              <span className="flex-shrink-0 mt-0.5" style={{ color: 'var(--accent)' }}>
                <Icon className="w-5 h-5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              {title && (
                <h2
                  id={baslikId}
                  className="truncate"
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '1.25rem',
                    fontWeight: 500,
                    color: 'var(--text-primary)'
                  }}
                >
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-[0.875rem] mt-1" style={{ color: 'var(--text-muted)' }}>
                  {subtitle}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              aria-label="Kapat"
              /* Hover CSS'te (G21): satir-ici `style.color` JS ile degistiriliyordu; klavye odagi
                 hover rengini hic almiyordu. */
              className="ml-auto -mt-1 -mr-2 p-2 flex-shrink-0 transition-colors rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] focus-visible:text-[var(--text-primary)]"
            >
              <XMarkIcon className="w-5 h-5" />
            </button>
          </div>
          <div
            className="px-6 pb-2 overflow-y-auto flex-1 text-[0.875rem]"
            style={{ color: 'var(--text-primary)' }}
          >
            {children}
          </div>
          {footer && (
            <div className="flex items-center gap-2 px-6 py-5 flex-shrink-0">{footer}</div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
