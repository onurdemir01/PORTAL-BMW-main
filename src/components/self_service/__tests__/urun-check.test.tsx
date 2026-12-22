// src/components/self_service/__tests__/urun-check.test.tsx — BMW Hub > Ürün Sorgu ekranı (2026-12-07).
//   UC1 girdi ayıklama: bölme, harf duyarsız tekilleme, IP / sunucu / geçersiz sayacı (sunucuyla aynı sınıf)
//   UC2 TSV: başlık sunucunun bildirdiği ürünlerle, bulunamayan girdi satırı nedeniyle, sekme / satır sonu temizlenir
//   UC3 ekran: tek istek, ürün özeti, ürün rozetleri, bulunamayan + geçersiz listesi, kopyalama
//   UC4 uyarılar: eksik ürün sütunu "bilinmiyor", boş IP envanteri, kesme görünür; hata mesajı gösterilir
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import UrunCheckSection from '@/components/self_service/UrunCheckSection';
import {
  girdiAyikla,
  siniflandir,
  tsvUret,
  urunListesi
} from '@/components/self_service/urunSorgu';
import type { UrunCheckResult } from '@/api/selfServiceApi';

const { mockUrun } = vi.hoisted(() => ({ mockUrun: vi.fn() }));
vi.mock('@/api/selfServiceApi', () => ({ selfServiceApi: { urunCheck: mockUrun } }));

const SONUC: UrunCheckResult = {
  ok: true,
  sonuclar: [
    {
      girdi: 'gxxxxt01',
      tip: 'sunucu',
      bulundu: true,
      eslesmeler: [
        {
          host: 'GXXXXT01',
          ortam: 'TEST',
          os: 'RHEL',
          osSurum: '8.10',
          ip: '10.0.0.1',
          urunler: [
            { urun: 'NGINX', surum: '1.24.0' },
            { urun: 'JBOSS', surum: 'EAP 7.4' }
          ]
        }
      ]
    },
    {
      girdi: '10.0.0.2',
      tip: 'ip',
      bulundu: true,
      eslesmeler: [
        {
          host: 'GYYYYT02',
          ortam: 'PROD',
          os: null,
          osSurum: null,
          ip: '10.0.0.2',
          urunler: []
        }
      ]
    },
    {
      girdi: 'GQQQQT09',
      tip: 'sunucu',
      bulundu: false,
      eslesmeler: [],
      neden: 'Sunucu ürün envanterinde yok.'
    }
  ],
  toplamGirdi: 3,
  bulunan: 2,
  sunucuSayisi: 2,
  urunSayilari: { NGINX: 1, IHS: 0, JBOSS: 1, WAS: 0 },
  eksikUrunSutunlari: [],
  gecersiz: ['a/b'],
  truncated: 0,
  maxItems: 1000
};

function sorgula(metin: string) {
  fireEvent.change(screen.getByLabelText(/Sunucu veya IP Listesi/), { target: { value: metin } });
  fireEvent.click(screen.getByRole('button', { name: /Sorgula/ }));
}

describe('urunSorgu yardımcıları', () => {
  it('UC1 girdi ayıklama', () => {
    expect(girdiAyikla(' GXXXXT01, gxxxxt01;10.0.0.1\n"GYYYYT02"\t10.0.0.1 ')).toEqual({
      girdiler: ['GXXXXT01', '10.0.0.1', 'GYYYYT02'],
      ip: 1,
      sunucu: 2,
      gecersiz: 0
    });
    expect(girdiAyikla('  ').girdiler).toEqual([]);
    // Sunucunun geçersiz saydıkları (IP biçimli ama geçersiz, yasak karakter, sonda nokta) sunucu sayılmaz.
    expect(girdiAyikla('300.1.1.1 a/b host. GXXXXT01.ornek.local 10.0.0.1')).toMatchObject({
      ip: 1,
      sunucu: 1,
      gecersiz: 3
    });
    expect(siniflandir('10.0.0.256')).toBe('gecersiz');
  });

  it('UC2 TSV', () => {
    expect(urunListesi(SONUC)).toEqual(['NGINX', 'IHS', 'JBOSS', 'WAS']);
    const tsv = tsvUret({
      ...SONUC,
      sonuclar: [
        ...SONUC.sonuclar,
        { girdi: 'x\ty', tip: 'sunucu', bulundu: false, eslesmeler: [] },
        { girdi: '=1+1', tip: 'sunucu', bulundu: false, eslesmeler: [] }
      ]
    }).split('\n');
    expect(tsv).toEqual([
      'Girdi\tSunucu\tOrtam\tOS\tNGINX\tIHS\tJBOSS\tWAS\tNot',
      'gxxxxt01\tGXXXXT01\tTEST\tRHEL 8.10\t1.24.0\t\tEAP 7.4\t\t',
      '10.0.0.2\tGYYYYT02\tPROD\t\t\t\t\t\t',
      'GQQQQT09\t\t\t\t\t\t\t\tSunucu ürün envanterinde yok.',
      'x y\t\t\t\t\t\t\t\tBulunamadı',
      // Tabloya yapıştırılınca formül çalışmasın.
      "'=1+1\t\t\t\t\t\t\t\tBulunamadı"
    ]);
  });
});

describe('UrunCheckSection', () => {
  beforeEach(() => {
    mockUrun.mockReset().mockResolvedValue(SONUC);
  });

  it('UC3 sonuç tablosu, özet, bulunamayan ve kopyalama', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<UrunCheckSection />);
    expect(screen.getByRole('button', { name: /Sorgula/ })).toBeDisabled();
    const alan = screen.getByLabelText(/Sunucu veya IP Listesi/);
    expect(alan.tagName).toBe('TEXTAREA');
    expect(screen.queryByText('opsiyonel')).toBeNull();
    fireEvent.change(alan, {
      target: { value: 'gxxxxt01 10.0.0.2 GQQQQT09 a/b' }
    });
    expect(screen.getByText('1 IP, 2 sunucu, 1 geçersiz tespit edildi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sorgula/ }));
    expect(await screen.findByText('Sonuçlar')).toBeInTheDocument();
    expect(mockUrun).toHaveBeenCalledTimes(1);
    expect(mockUrun).toHaveBeenCalledWith(['gxxxxt01', '10.0.0.2', 'GQQQQT09', 'a/b']);
    expect(screen.getByText(/3 girdi, 2 tanesi bulundu/)).toBeInTheDocument();

    const ozet = screen.getByRole('group', { name: 'Ürün özeti' });
    expect(within(ozet).getAllByText(/sunucu$/)).toHaveLength(4);
    expect(within(ozet).getByText('NGINX')).toBeInTheDocument();

    const satirlar = screen.getAllByRole('row');
    expect(satirlar).toHaveLength(3); // baslik + iki eslesme
    expect(within(satirlar[1]).getByText('GXXXXT01')).toBeInTheDocument();
    expect(within(satirlar[1]).getByText('RHEL 8.10')).toBeInTheDocument();
    expect(within(satirlar[1]).getByText('EAP 7.4')).toBeInTheDocument();
    expect(within(satirlar[2]).getByText('Ürün kaydı yok')).toBeInTheDocument();

    expect(screen.getByText('Bulunamadı (1):')).toBeInTheDocument();
    expect(screen.getByText(/Sunucu ürün envanterinde yok/)).toBeInTheDocument();
    expect(screen.getByText('a/b')).toBeInTheDocument();
    expect(screen.queryByText(/DEĞERLENDİRİLMEDİ/)).toBeNull();
    expect(screen.queryByText(/bilinmiyor/)).toBeNull();
    expect(screen.queryByText(/IP envanteri \(dbo.IPInventory\) şu an boş/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Sonuçları Kopyala/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(tsvUret(SONUC)));
    expect(await screen.findByRole('button', { name: /Kopyalandı/ })).toBeInTheDocument();
  });

  it('UC4 eksik ürün sütunu, kesme ve hata', async () => {
    mockUrun.mockResolvedValueOnce({
      ...SONUC,
      eksikUrunSutunlari: ['RHA', 'CTG'],
      ipEnvanteriBos: true,
      truncated: 5,
      maxItems: 1000
    });
    render(<UrunCheckSection />);
    sorgula('GXXXXT01');
    expect(await screen.findByText(/RHA, CTG sütunu yok/)).toBeInTheDocument();
    expect(screen.getByText(/son 5 girdi DEĞERLENDİRİLMEDİ/)).toBeInTheDocument();
    expect(screen.getByText(/IP envanteri \(dbo.IPInventory\) şu an boş/)).toBeInTheDocument();

    mockUrun.mockRejectedValueOnce(new Error('Sunucu envanteri (dbo.Inventory) boş'));
    fireEvent.click(screen.getByRole('button', { name: /Sorgula/ }));
    expect(await screen.findByText(/dbo.Inventory\) boş/)).toBeInTheDocument();
    expect(screen.queryByText('Sonuçlar')).toBeNull();
  });
});
