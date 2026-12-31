// src/components/logx_v2/__tests__/ocp-eksik.test.tsx — OCP indirmesinde logu alınamayan hedefler.
//   OE1 durumu "ok" olmayan hedefler sebebiyle listelenir; biçimsiz çıktı boş liste
//   OE2 çok arşivli indirme ekranı eksikse başlıkta söyler
//   OE3 kaydı olmayan cluster namespace adımında yazılır
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { sahteSir } from '@/test/sahteSir';
import DownloadStep from '@/components/logx_v2/shared/DownloadStep';
import { OcpEksikNotu, ocpEksikleri } from '@/components/logx_v2/shared/ocpEksik';
import NamespacePickerStep from '@/components/logx_v2/steps/ocp/NamespacePickerStep';

const hedef = (app_name: string, status: string, ek = {}) => ({
  cluster_name: 'c1',
  namespace: 'n1',
  app_name,
  status,
  ...ek
});

const indirme = (n: number) => ({
  token: sahteSir(),
  filename: `${n}.zip`,
  sizeBytes: 10,
  expiresAt: '2026-12-31T12:00:00Z',
  isFallback: false
});

describe('OCP eksik hedefler', () => {
  it('OE1 sebebiyle listelenir', () => {
    const sonuc = ocpEksikleri({
      overall_status: 'success',
      clusters: [
        hedef('iyi', 'ok'),
        hedef('yok', 'no_match'),
        hedef('hatali', 'error', { error: 'ozel sebep' }),
        hedef('yarim', 'partial', { pods_failed: ['p1', 'p2'] }),
        hedef('belirsiz', 'error')
      ]
    });
    expect(sonuc).toEqual([
      { hedef: 'c1/n1/yok', sebep: 'eşleşen pod bulunamadı' },
      { hedef: 'c1/n1/hatali', sebep: 'ozel sebep' },
      { hedef: 'c1/n1/yarim', sebep: "2 pod'un logu alınamadı" },
      { hedef: 'c1/n1/belirsiz', sebep: 'log alınamadı' }
    ]);
    for (const a of [null, undefined, {}, { clusters: 'x' }, { clusters: [null, {}] }]) {
      expect(ocpEksikleri(a)).toEqual([]);
    }
  });

  it('OE2 çok arşivli ekranda başlık ve liste', () => {
    const eksikler = ocpEksikleri({ clusters: [hedef('yok', 'no_match')] });
    const ekran = (eksik?: React.ReactNode) => (
      <DownloadStep
        download={indirme(1)}
        downloads={[indirme(1), indirme(2)]}
        onRestart={() => {}}
        eksik={eksik}
      />
    );
    const { rerender } = render(ekran(<OcpEksikNotu eksikler={eksikler} />));
    expect(screen.getByText('Log arşivleriniz hazır — ama EKSİK (2 adet)')).toBeInTheDocument();
    expect(screen.getByTestId('logx-ocp-eksik')).toHaveTextContent(
      'c1/n1/yok: eşleşen pod bulunamadı'
    );
    rerender(ekran());
    expect(screen.getByText('Log arşivleriniz hazır (2 adet)')).toBeInTheDocument();
  });

  it('OE3 kaydı olmayan cluster yazılır', () => {
    const ekran = (eksik: string[]) => (
      <NamespacePickerStep namespaces={['n1']} eksikClusters={eksik} onSelect={() => {}} />
    );
    const { rerender } = render(ekran(['c2']));
    expect(screen.getByTestId('logx-eksik-cluster')).toHaveTextContent('c2');
    rerender(ekran([]));
    expect(screen.queryByTestId('logx-eksik-cluster')).toBeNull();
  });
});
