// src/components/admin/tabs/logxv2/__tests__/PlaybookReadinessPanel.test.tsx — Admin › LogX playbook hazırlığı.
//
// Playbook Kayıtları satırı veritabanından okunamazsa sunucu satırı kayitOkunamadi: true ile gönderir
// (server/logx/v2/playbook-readiness.cjs, 2026-12-05). Ekran bunu "devre dışı" ya da "template ID tanımlı değil"
// diye göstermemeli: yönetici kesinti sırasında doğru ayarı değiştirmeye yönelirdi.
//   PR1 kayıt okunamadı satırı "okunamadı" der; "devre dışı" / "tanımlı değil" DEMEZ
//   PR2 gerçekten tanımsız satır eskisi gibi "tanımlı değil" der
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { PlaybookReadinessPanel } from '@/components/admin/tabs/logxv2/LogXBolumleri';

const mockOku = vi.hoisted(() => vi.fn());

vi.mock('@/api/logxV2Api', () => ({
  logxV2Api: { admin: { getPlaybookReadiness: mockOku } }
}));

const satir = (ek: Record<string, unknown>) => ({
  keyName: 'logx_ocp_discover',
  displayName: 'LogX keşif',
  enabled: false,
  templateId: null,
  awxServerId: 1,
  foundOnAwx: null,
  templateName: null,
  promptOnLaunch: null,
  ...ek
});

describe('PlaybookReadinessPanel', () => {
  beforeEach(() => mockOku.mockReset());

  it('PR1 kayıt okunamadı satırı okunamadı der, devre dışı / tanımlı değil demez', async () => {
    mockOku.mockResolvedValue({ ok: true, rows: [satir({ kayitOkunamadi: true })] });
    render(<PlaybookReadinessPanel />);
    const li = (await screen.findByText(/veritabanından okunamadı/)).closest('li');
    expect(li?.textContent).toMatch(/logx_ocp_discover/);
    expect(li?.textContent).not.toMatch(/devre dışı\. /);
    expect(li?.textContent).not.toMatch(/AWX template ID tanımlı değil/);
  });

  it('PR2 gerçekten tanımsız satır tanımlı değil der', async () => {
    mockOku.mockResolvedValue({
      ok: true,
      rows: [satir({ enabled: true, kayitOkunamadi: false })]
    });
    render(<PlaybookReadinessPanel />);
    expect(await screen.findByText(/AWX template ID tanımlı değil/)).toBeInTheDocument();
    expect(screen.queryByText(/veritabanından okunamadı/)).toBeNull();
  });
});
