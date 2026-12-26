// @vitest-environment jsdom
// src/utils/__tests__/dugmeTepkisi.test.ts — basılan düğme anında tepki verir
//   DT1 yazma isteği başlar başlamaz düğme kapanır; 5 basış = 1 istek; istek bitince yeniden basılır
//   DT2 okuma düğmeyi kilitlemez, işaret 150 ms'den uzun sürerse çıkar
//   DT3 sekme, gezinti ve arka plan istekleri düğmeyi etkilemez; tercih kaydı da
//   DT4 onay penceresinden başlayan yazmada pencereyi AÇAN düğme meşgul kalır
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dugmeTepkisiKur, istekIzle, sonTiklananKonum } from '../dugmeTepkisi';

dugmeTepkisiKur();

function dugme(html = '<button>Tara</button>', yontem = 'POST', yol = '/api/x/tara') {
  const kap = document.createElement('div');
  kap.innerHTML = html;
  document.body.append(kap);
  const el = kap.querySelector('button') as HTMLButtonElement;
  const bitir: (() => void)[] = [];
  el.addEventListener('click', () => bitir.push(istekIzle(yol, yontem)));
  return { el, bitir };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('düğme tepkisi', () => {
  it('DT1 yazmada ilk basışta kapanır; 5 basış tek istek; bitince açılır', () => {
    const { el, bitir } = dugme();
    for (let i = 0; i < 5; i += 1) {
      el.click();
    }
    expect(bitir).toHaveLength(1);
    expect(el.dataset.mesgul).toBe('yazma');
    vi.advanceTimersByTime(1000);
    bitir[0]();
    vi.runAllTimers();
    expect(el.dataset.mesgul).toBeUndefined();
    el.click();
    expect(bitir).toHaveLength(2);
    expect(sonTiklananKonum()).not.toBeNull();
  });

  it('DT1b çok kısa yazmada işaret en az 300 ms kalır', () => {
    const { el, bitir } = dugme();
    el.click();
    bitir[0]();
    vi.advanceTimersByTime(299);
    expect(el.dataset.mesgul).toBe('yazma');
    vi.advanceTimersByTime(1);
    expect(el.dataset.mesgul).toBeUndefined();
  });

  it('DT2 okuma kilitlemez; işaret yalnız 150 ms geçerse', () => {
    const { el, bitir } = dugme(undefined, 'GET');
    el.click();
    expect(el.dataset.mesgul).toBeUndefined();
    vi.advanceTimersByTime(150);
    expect(el.dataset.mesgul).toBe('okuma');
    el.click();
    expect(bitir).toHaveLength(2);
    bitir.forEach((b) => b());
    vi.runAllTimers();
    expect(el.dataset.mesgul).toBeUndefined();
  });

  it('DT3 sekme, gezinti, arka plan isteği ve tercih kaydı düğmeyi etkilemez', () => {
    for (const [html, yol] of [
      ['<button role="tab">Sekme</button>', '/api/x'],
      ['<nav><button>Menü</button></nav>', '/api/x'],
      ['<button>Yıldız</button>', '/api/auth/prefs']
    ]) {
      const { el } = dugme(html, 'PUT', yol);
      el.click();
      expect(el.dataset.mesgul, html).toBeUndefined();
    }
    const { el } = dugme('<button>Tara</button>', 'GET');
    el.click();
    vi.advanceTimersByTime(1);
    // Tıklama bitti: şimdi başlayan yoklama kimsenin düğmesine yazılmaz.
    const baska = dugme('<button>Diğer</button>').el;
    istekIzle('/api/yokla', 'POST');
    expect(baska.dataset.mesgul).toBeUndefined();
  });

  it('DT4 onay penceresinden başlayan yazmada pencereyi açan düğme meşgul kalır', () => {
    const acan = document.createElement('button');
    document.body.append(acan);
    acan.click();
    vi.advanceTimersByTime(1);
    const { el, bitir } = dugme('<div role="dialog"><button>Onayla</button></div>');
    el.click();
    expect(el.dataset.mesgul).toBe('yazma');
    expect(acan.dataset.mesgul).toBe('yazma');
    el.remove();
    bitir[0]();
    vi.runAllTimers();
    expect(acan.dataset.mesgul).toBeUndefined();
  });
});
