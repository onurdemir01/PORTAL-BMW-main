// src/utils/__tests__/gorunurkenYokla.test.ts — gizli sekme istek atmaz, görünür olunca hemen tazelenir.
import { afterEach, expect, it, vi } from 'vitest';
import { gorunurkenYokla } from '@/utils/gorunurkenYokla';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('GY1 görünürken aralıkla, gizliyken hiç, dönüşte hemen; durdurulunca biter', () => {
  vi.useFakeTimers();
  let gizli = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => gizli);
  const gorunurluk = (yeni: boolean) => {
    gizli = yeni;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const yukle = vi.fn();
  const dur = gorunurkenYokla(yukle, 1000);
  expect(yukle).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2000);
  expect(yukle).toHaveBeenCalledTimes(2);

  gorunurluk(true);
  vi.advanceTimersByTime(5000);
  expect(yukle).toHaveBeenCalledTimes(2);
  gorunurluk(false);
  expect(yukle).toHaveBeenCalledTimes(3);

  dur();
  vi.advanceTimersByTime(5000);
  gorunurluk(false);
  expect(yukle).toHaveBeenCalledTimes(3);
});
