// @vitest-environment jsdom
// Nginx Hub › Konfigurasyon: acilan dosyada uygulamanin yeri (2026-12-25).
//   EK1 ilk gecen yer; yorum satiri ve daha uzun bir adin parcasi sayilmaz; iz yoksa null
//   EK2 satir ekranin ust ucte birine gelir ve renkli gosterilir; odak tasinmaz, olcum kopyasi sayfada kalmaz
import { afterEach, describe, expect, it, vi } from 'vitest';
import { editordeGoster, hedefIzleri, izBul } from '@/components/nginx_console/editorKonumu';

const METIN = [
  'server {',
  '\t# proxy_pass https://kart-ns/;',
  '  proxy_pass https://kart-ns-yeni/;',
  '  proxy_pass "https://kart-ns:443/";',
  '}',
  'upstream deniz { server kart-ns.c1.invalid; }'
].join('\n');

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('editorKonumu', () => {
  it('EK1 ilk geçen yer; yorum satırı ve daha uzun ad sayılmaz', () => {
    const satir = (izler: string[]) => {
      const yer = izBul(METIN, izler);
      return yer && [METIN.slice(yer.bas, yer.son), METIN.slice(0, yer.bas).split('\n').length];
    };
    expect(satir(hedefIzleri('kart-ns'))).toEqual(['//kart-ns', 4]);
    expect(satir(hedefIzleri('deniz'))).toEqual(['upstream deniz', 6]);
    expect(satir(['server kart-ns.c1.invalid', '//kart-ns-yeni'])).toEqual(['//kart-ns-yeni', 3]);
    expect(satir(hedefIzleri('kart'))).toBeNull();
    expect(satir([])).toBeNull();
  });

  it('EK2 satır ekrana gelir ve renkli gösterilir; odak taşınmaz', () => {
    // Yerleşim: satır 20 px, iç boşluk 8 px; 30 harften uzun satır sarılır.
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLTextAreaElement
    ) {
      const satirlar = this.value.split('\n');
      return 16 + 20 * satirlar.reduce((n, s) => n + Math.max(1, Math.ceil(s.length / 30)), 0);
    });
    vi.spyOn(HTMLTextAreaElement.prototype, 'clientHeight', 'get').mockReturnValue(90);
    const alan = document.createElement('textarea');
    alan.style.cssText = 'line-height: 20px; padding-bottom: 8px';
    const canlandir = vi.fn();
    alan.animate = canlandir;
    document.body.append(alan);
    alan.value = METIN;
    alan.scrollTop = 7;
    editordeGoster(alan, ['yok-boyle']);
    expect(alan.scrollTop).toBe(7);
    expect(canlandir).not.toHaveBeenCalled();
    const serit = () => {
      const { backgroundPosition, backgroundSize } = canlandir.mock.lastCall![0][0];
      return [backgroundPosition, backgroundSize];
    };
    // Son satır (45 harf, iki sıra): üstündeki beş satırın üçü de sarılıyor → 8 sıra.
    editordeGoster(alan, hedefIzleri('deniz'));
    const bas = METIN.indexOf('upstream deniz');
    expect([alan.selectionStart, alan.selectionEnd]).toEqual([bas, bas + 'upstream deniz'.length]);
    expect(serit()).toEqual(['0 168px', '100% 40px']);
    expect(alan.scrollTop).toBe(168 - 30);
    // İz sarılan satırın ikinci sırasında da olsa bütün satır gösterilir; ilk satır iç boşluğun altından başlar.
    editordeGoster(alan, ['c1.invalid']);
    expect(serit()).toEqual(['0 168px', '100% 40px']);
    editordeGoster(alan, hedefIzleri('kart-ns'));
    expect(serit()).toEqual(['0 108px', '100% 40px']);
    editordeGoster(alan, ['server']);
    expect(serit()).toEqual(['0 8px', '100% 20px']);
    expect(document.activeElement).toBe(document.body);
    expect(document.querySelectorAll('textarea')).toHaveLength(1);
  });
});
