// src/components/common/OnaySonrasiDurum.tsx — onay geldi, iş başlatılıyor (bkz. utils/onaySonrasi.ts).
import { ONAY_SONRASI } from '@/utils/onaySonrasi';

export default function OnaySonrasiDurum({ mesaj }: Readonly<{ mesaj?: string | null }>) {
  return (
    <div>
      <p className="text-sm font-medium text-[var(--text-primary)]">{ONAY_SONRASI.baslatiliyor}…</p>
      {mesaj && (
        <p className="mt-1 text-xs text-[var(--text-secondary)] break-words" aria-live="polite">
          {mesaj}
        </p>
      )}
    </div>
  );
}
