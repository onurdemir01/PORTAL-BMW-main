// src/components/common/BildirimKarti.tsx — tek bildirim (PatternFly Alert görünümü)
import React, { useState } from 'react';
import { toast as sonner } from 'sonner';
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  InformationCircleIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/solid';
import { XMarkIcon } from '@heroicons/react/24/outline';
import type { ToastType } from '@/hooks/useToast';

const TUR = {
  success: [CheckCircleIcon, 'pf-alert--success', 'var(--status-success)'],
  error: [ExclamationCircleIcon, 'pf-alert--danger', 'var(--status-danger)'],
  info: [InformationCircleIcon, 'pf-alert--info', 'var(--accent)'],
  warning: [ExclamationTriangleIcon, 'pf-alert--warning', 'var(--status-warning)']
} as const;

function Kopyala({ metin }: Readonly<{ metin: string }>) {
  const [sonuc, setSonuc] = useState('Kopyala');
  return (
    <button
      type="button"
      className="mt-1.5 text-[0.75rem] font-medium underline"
      style={{ color: 'var(--accent)' }}
      onClick={() => {
        // Pano yalnız güvenli bağlamda (https / localhost) vardır.
        Promise.resolve(navigator.clipboard?.writeText(metin))
          .then(() => setSonuc(navigator.clipboard ? 'Kopyalandı' : 'Kopyalanamadı, metni seçin'))
          .catch(() => setSonuc('Kopyalanamadı, metni seçin'));
      }}
    >
      {sonuc}
    </button>
  );
}

export function BildirimKarti({
  id,
  type,
  message
}: Readonly<{ id: string | number; type: ToastType; message: string }>) {
  const [Icon, sinif, renk] = TUR[type];
  return (
    <div
      className={`pf-alert ${sinif} w-80 max-w-full`}
      /* Hata KESER (assertive), diğerleri sırasını bekler: "kaydedildi" okunan cümleyi yarıda kesmesin. */
      role={type === 'error' ? 'alert' : 'status'}
    >
      <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: renk }} />
      <div className="min-w-0 flex-1 leading-snug select-text">
        <p className="break-words max-h-60 overflow-y-auto">{message}</p>
        {type === 'error' && <Kopyala metin={message} />}
      </div>
      <button
        type="button"
        onClick={() => sonner.dismiss(id)}
        aria-label="Bildirimi kapat"
        className="flex-shrink-0 self-start -mt-1 -mr-1 p-1"
        style={{ color: 'var(--text-muted)' }}
      >
        <XMarkIcon className="w-4 h-4" />
      </button>
    </div>
  );
}
