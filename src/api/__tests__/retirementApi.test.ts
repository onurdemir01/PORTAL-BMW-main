// src/api/__tests__/retirementApi.test.ts — "beklemeyi atla" isteğinin gövdesi (ekran testleri API'yi taklit eder).
import { afterEach, expect, it, vi } from 'vitest';
import { retirementApi } from '@/api/retirementApi';

afterEach(() => vi.unstubAllGlobals());

it('beklemeyi atla, onay penceresinde görünen hedefleri gönderir', async () => {
  const f = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true }));
  vi.stubGlobal('fetch', f);
  await retirementApi.deleteNow(37, 'ORNEKAPP', [1, 2]);
  const [url, init] = f.mock.calls[0];
  expect(url).toBe('/api/retirement/37/delete-now');
  expect(JSON.parse(String(init?.body))).toEqual({ confirmApp: 'ORNEKAPP', hedefler: [1, 2] });
});
