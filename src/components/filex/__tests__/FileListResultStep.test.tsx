// src/components/filex/__tests__/FileListResultStep.test.tsx
//
// Kapalı uygulamanın dosyaları listede yoktur; sayısı söylenir, adı söylenmez (FR1). Gizlenen yoksa not
// çıkmaz (FR2).
import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/test-utils';
import type { FilexResult } from '@/api/filexApi';
import FileListResultStep from '@/components/filex/steps/FileListResultStep';

const sonuc = (ek: Partial<FilexResult> = {}): FilexResult => ({
  overall_status: 'success',
  hosts: [{ host: 'APP01', status: 'ok', ear_dirs: ['/vhosting/KART-T.ear'], files: [] }],
  ...ek
});

describe('FileX sonuç listesi', () => {
  it('FR1 gizlenen dosya sayısını söyler', () => {
    render(<FileListResultStep result={sonuc({ hiddenAppFiles: 3 })} onRestart={() => {}} />);
    expect(screen.getByTestId('filex-hidden-app-files').textContent).toMatch(
      /3 dosya size kapalı bir uygulamaya ait/
    );
    expect(screen.getByText('/vhosting/KART-T.ear')).toBeTruthy();
  });

  it('FR2 gizlenen yoksa not çıkmaz', () => {
    render(<FileListResultStep result={sonuc()} onRestart={() => {}} />);
    expect(screen.queryByTestId('filex-hidden-app-files')).toBeNull();
  });
});
