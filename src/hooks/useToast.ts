// src/hooks/useToast.ts — bildirimler (çizim: components/common/Toast.tsx, kuyruk: sonner)
import { createElement } from 'react';
import { toast as sonner } from 'sonner';
import { BildirimKarti } from '@/components/common/BildirimKarti';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

const SURE_MS = 3500;

/** Hata, kapatılana dek durur. Aynı tür + aynı metin yeni kart açmaz, var olan tazelenir. */
function goster(type: ToastType, message: string, duration = SURE_MS): void {
  sonner.custom((id) => createElement(BildirimKarti, { id, type, message }), {
    id: `${type}:${message}`,
    duration: type === 'error' ? Number.POSITIVE_INFINITY : duration
  });
}

export const toast = {
  success: (msg: string, dur?: number) => goster('success', msg, dur),
  error: (msg: string, dur?: number) => goster('error', msg, dur),
  info: (msg: string, dur?: number) => goster('info', msg, dur),
  warning: (msg: string, dur?: number) => goster('warning', msg, dur)
};

const SABIT = { toast };

export function useToast() {
  return SABIT;
}
