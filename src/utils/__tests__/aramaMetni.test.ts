// src/utils/__tests__/aramaMetni.test.ts — arama Türkçe harf farkı gözetmez
import { describe, expect, it } from 'vitest';
import { aramaMetni, aramaUyar } from '../aramaMetni';

describe('aramaMetni', () => {
  it('i / ı / İ / I tek harf; ş ğ ü ö ç aksansız', () => {
    expect(aramaMetni('IŞIK İşler Çağrı ÖĞÜN')).toBe('isik isler cagri ogun');
  });
  it('sözcükler sırasız aranır, hepsi geçmeli; boş arama hepsini tutar', () => {
    expect(aramaUyar('acik', 'Açık İşler')).toBe(true);
    expect(aramaUyar('isler ACIK', 'Açık', undefined, 'İşler')).toBe(true);
    expect(aramaUyar('acik kapali', 'Açık İşler')).toBe(false);
    expect(aramaUyar('', 'x')).toBe(true);
  });
});
