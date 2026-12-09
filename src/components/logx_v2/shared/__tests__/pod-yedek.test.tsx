// src/components/logx_v2/shared/__tests__/pod-yedek.test.tsx — OCP indirmesinde "seçilen pod artık yok" notu.
//   PY1 iş çıktısındaki pod_yedek'ler okunur; boş / eksik / biçimsiz çıktı boş liste
//   PY2 not istenen → kullanılan ve hedefle yazılır
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PodYedekNotu, podYedekleri } from '@/components/logx_v2/shared/podYedek';

const ART = {
  clusters: [
    {
      cluster_name: 'ocp-test-1',
      namespace: 'ns-test',
      pod_yedek: {
        istenen: 'fx-engine-middleware-6d8bcf9bd7-qgw9k',
        kullanilan: 'fx-engine-middleware'
      }
    },
    { cluster_name: 'ocp-test-1', namespace: 'ns-test', pod_yedek: {} },
    { cluster_name: 'ocp-test-2', namespace: 'ns-2' }
  ]
};

describe('pod yedeği', () => {
  it('PY1 iş çıktısından okunur; biçimsiz çıktı boş liste', () => {
    expect(podYedekleri(ART)).toEqual([
      {
        hedef: 'ocp-test-1/ns-test',
        istenen: 'fx-engine-middleware-6d8bcf9bd7-qgw9k',
        kullanilan: 'fx-engine-middleware'
      }
    ]);
    for (const a of [null, undefined, {}, { clusters: 'x' }, { clusters: [null] }]) {
      expect(podYedekleri(a)).toEqual([]);
    }
  });

  it('PY2 not istenen → kullanılan ve hedefle yazılır', () => {
    render(<PodYedekNotu yedekler={podYedekleri(ART)} />);
    const not = screen.getByTestId('logx-pod-yedek');
    expect(not).toHaveTextContent('Seçilen pod artık yok');
    expect(not).toHaveTextContent(
      'fx-engine-middleware-6d8bcf9bd7-qgw9k → fx-engine-middleware (ocp-test-1/ns-test)'
    );
  });
});
