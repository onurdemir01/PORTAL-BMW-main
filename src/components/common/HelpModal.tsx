// src/components/common/HelpModal.tsx — yardim penceresi
import React from 'react';
import { ShieldCheckIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/contexts/AuthContext';
import { Modal } from '@/components/common/Modal';
import Button from '@/components/common/Button';

export interface HelpSection {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: React.ReactNode;
  /** true ise yalnızca Admin rolündeki kullanıcılara gösterilir. */
  adminOnly?: boolean;
}

export interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  sections: HelpSection[];
  /** Tüm rollere gösterilen adım listesi. */
  steps?: string[];
  /** Yalnızca Admin'e gösterilen ek adımlar — User oturumunda bu prop'un
   *  içeriği component gövdesinde filtrelenip hiç render edilmez. */
  adminSteps?: string[];
}

// Genel amaçlı, rol-farkında Yardım modalı. `adminOnly` işaretli section'lar ve
// `adminSteps`, User rolünde JSX'e hiç girmez (CSS display:none DEĞİL) — bu yüzden
// devtools'tan da görünmezler. bkz. docs/ — admin yönergelerinin user'a asla
// sızmaması gerektiği kuralını burada uyguluyoruz.
export default function HelpModal({
  open,
  onClose,
  title,
  sections,
  steps,
  adminSteps
}: Readonly<HelpModalProps>) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const visibleSections = sections.filter((s) => !s.adminOnly || isAdmin);
  const visibleAdminSteps = isAdmin ? (adminSteps ?? []) : [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <Button size="sm" onClick={onClose}>
          Anladım
        </Button>
      }
    >
      <div className="space-y-5 py-1">
        {visibleSections.map((s, i) => {
          const Icon = s.icon;
          return (
            <div className="flex gap-3" key={i}>
              <span className="flex-shrink-0 mt-0.5" style={{ color: 'var(--accent)' }}>
                <Icon className="w-6 h-6" />
              </span>
              <div>
                <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                  {s.title}
                </p>
                <div className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {s.body}
                </div>
              </div>
            </div>
          );
        })}

        {steps && steps.length > 0 && (
          <div
            className="rounded-xl p-4 text-sm space-y-1"
            style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
          >
            <p className="font-medium mb-2" style={{ color: 'var(--text-primary)' }}>
              Adımlar:
            </p>
            {steps.map((step, i) => (
              <p key={i}>
                {i + 1}. {step}
              </p>
            ))}
          </div>
        )}

        {visibleAdminSteps.length > 0 && (
          <div
            className="rounded-xl p-4 text-sm space-y-1"
            style={{
              background: 'rgb(var(--accent-rgb) / 0.08)',
              color: 'var(--text-secondary)'
            }}
          >
            <p
              className="font-medium mb-2 flex items-center gap-1.5"
              style={{ color: 'var(--accent)' }}
            >
              <ShieldCheckIcon className="w-4 h-4" /> Yalnızca Admin:
            </p>
            {visibleAdminSteps.map((step, i) => (
              <p key={i}>
                {i + 1}. {step}
              </p>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
