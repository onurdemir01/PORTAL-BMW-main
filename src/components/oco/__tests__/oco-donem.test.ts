// src/components/oco/__tests__/oco-donem.test.ts — ekrandaki dönemin saf hesapları (2026-12-15, oco/ocoDonem.ts).
// Kullanıcı: "ekrandaki haftanın verisi çıkartılsın".
//   DN1 hafta Pazartesi–Pazar, ay ilk–son gün; başlık üç biçim (aynı ay / ay aşan / yıl aşan)
//   DN2 kaydırma (hafta 7 gün, ay 1 ay; ay sonu taşmaz), Ay → Hafta geçişi bugünü içeriyorsa bugünün haftası
//   DN3 kesişim: önceki haftadan taşan dahil, gece yarısı biten pencere ertesi güne taşmaz, tarihsiz her dönemde
//   DN4 URL: ?ay= / ?hafta= okunur, bozuk değer bu haftaya düşer; yazarken öteki kip silinir
import { describe, it, expect } from 'vitest';
import {
  donemBasligi,
  donemKaydir,
  donemSatirlari,
  donemSiniri,
  donemdeMi,
  donemiUrlyeYaz,
  kipDegistir,
  urldenDonem
} from '@/components/oco/ocoDonem';
import { anahtardanTarih } from '@/components/oco/takvimIzgara';

const t = (gun: string) => anahtardanTarih(gun);
const yerel = (gun: string, saat: number) => {
  const d = anahtardanTarih(gun);
  d.setHours(saat, 0, 0, 0);
  return d.toISOString();
};

describe('ocoDonem', () => {
  it('DN1 sınırlar ve başlık', () => {
    // 2026-12-17 Perşembe -> 14-20 Aralık
    expect(donemSiniri({ kip: 'hafta', odak: t('2026-12-17') })).toEqual({
      bas: '2026-12-14',
      son: '2026-12-20'
    });
    expect(donemSiniri({ kip: 'hafta', odak: t('2026-12-20') }).bas).toBe('2026-12-14');
    expect(donemSiniri({ kip: 'ay', odak: t('2028-02-10') })).toEqual({
      bas: '2028-02-01',
      son: '2028-02-29'
    });
    expect(donemBasligi({ kip: 'hafta', odak: t('2026-12-17') })).toBe('14 – 20 Aralık 2026');
    expect(donemBasligi({ kip: 'hafta', odak: t('2026-11-30') })).toBe('30 Kasım – 6 Aralık 2026');
    expect(donemBasligi({ kip: 'hafta', odak: t('2026-12-30') })).toBe(
      '28 Aralık 2026 – 3 Ocak 2027'
    );
    expect(donemBasligi({ kip: 'ay', odak: t('2026-12-30') })).toBe('Aralık 2026');
  });

  it('DN2 kaydırma ve kip geçişi', () => {
    expect(donemSiniri(donemKaydir({ kip: 'hafta', odak: t('2026-12-17') }, -1)).bas).toBe(
      '2026-12-07'
    );
    expect(donemSiniri(donemKaydir({ kip: 'ay', odak: t('2026-01-31') }, 1))).toEqual({
      bas: '2026-02-01',
      son: '2026-02-28'
    });
    const ay = { kip: 'ay' as const, odak: t('2026-12-01') };
    expect(donemSiniri(kipDegistir(ay, 'hafta', '2026-12-17')).bas).toBe('2026-12-14');
    expect(donemSiniri(kipDegistir(ay, 'hafta', '2027-03-01')).bas).toBe('2026-11-30');
  });

  it('DN3 kesişim, gece yarısı, tarihsiz', () => {
    const hafta = donemSiniri({ kip: 'hafta', odak: t('2026-12-17') });
    const tasan = { plannedStart: yerel('2026-12-13', 22), plannedEnd: yerel('2026-12-14', 2) };
    expect(donemdeMi(tasan, hafta)).toBe(true);
    const geceYarisi = {
      plannedStart: yerel('2026-12-13', 22),
      plannedEnd: yerel('2026-12-14', 0)
    };
    expect(donemdeMi(geceYarisi, hafta)).toBe(false);
    const sonraki = { plannedStart: yerel('2026-12-21', 9), plannedEnd: null };
    expect(donemdeMi(sonraki, hafta)).toBe(false);
    const tarihsiz = { plannedStart: null, plannedEnd: null };
    const rows = [tasan, geceYarisi, sonraki, tarihsiz];
    expect(donemSatirlari(rows, { kip: 'hafta', odak: t('2026-12-17') })).toEqual([
      tasan,
      tarihsiz
    ]);
  });

  it('DN4 URL okuma / yazma', () => {
    const bugun = '2026-12-17';
    expect(donemSiniri(urldenDonem(new URLSearchParams('ay=2099-01'), bugun)).bas).toBe(
      '2099-01-01'
    );
    expect(urldenDonem(new URLSearchParams('hafta=2099-01-07'), bugun).kip).toBe('hafta');
    for (const kotu of [
      'hafta=2099-13-45',
      'hafta=2099-02-30',
      'hafta=dun',
      'ay=2099-13',
      'ay=2099',
      ''
    ]) {
      expect(donemSiniri(urldenDonem(new URLSearchParams(kotu), bugun)).bas).toBe('2026-12-14');
    }
    const yaz = donemiUrlyeYaz(new URLSearchParams('gorunum=tablo&ay=2099-01'), {
      kip: 'hafta',
      odak: t(bugun)
    });
    expect(yaz.toString()).toBe('gorunum=tablo&hafta=2026-12-14');
  });
});
