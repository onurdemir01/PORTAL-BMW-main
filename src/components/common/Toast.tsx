// src/components/common/Toast.tsx — bildirimlerin yeri: sağ üstte üst üste toplanır, üzerine gelince açılır.
//
// Canlı bölge her zaman DOM'da (sonner'ın `section aria-live="polite"`i): ekran okuyucu bir bölgeyi izlemek için onun
// mesajdan ÖNCE var olmasını bekler.
import React from 'react';
import { Toaster } from 'sonner';

export function ToastContainer() {
  return (
    <Toaster
      position="top-right"
      offset={{ top: 'calc(var(--masthead-h) + 1rem)', right: '1rem' }}
      mobileOffset={{ top: 'calc(var(--masthead-h) + 0.5rem)' }}
      gap={8}
      containerAriaLabel="Bildirimler"
      toastOptions={{ unstyled: true }}
      style={{ zIndex: 9999 }}
    />
  );
}
