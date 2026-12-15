// src/components/oco/__tests__/oco-smart.test.tsx — OCO numarası Smart'ta açılır (2026-12-15).
// Kullanıcı: "OCO numarasına tıklayınca Smart adresi external link olarak açılsın, portaldan Smart'a doğru".
//   OS1 şablon (OCO_WEB_URL_SABLONU) takvim yanıtında: numara Smart'ı yeni sekmede açar (noopener noreferrer);
//       portal ayrıntısı yanındaki ikonla; şablon yoksa numara portal ayrıntısına gider
//   OS2 bağlantı kuralı sunucuyla aynı: yalnız http(s), `:no` yer tutucusu, numara kodlanır
//   OS3 ayrıntı sayfasında numara sunucunun verdiği Smart adresini kullanır
//   OS4 Smart adım kimliği (2026-12-15): şablon `:durum` isterse numara portalın yönlendirmesine gider (yeni sekme);
//       Smart açılamadıysa ayrıntı sayfası sebebi ve Smart'ın döndürdüğü alan adlarını gösterir; bilinmeyen sebep yok
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/test-utils';
import OcoTakvimiPage from '@/components/OcoTakvimiPage';
import OcoAyrintiSayfasi from '@/components/oco/OcoAyrintiSayfasi';
import { smartBaglantisi } from '@/components/oco/ocoNumara';

const satir = (oco: number) => ({
  oco,
  subject: `konu ${oco}`,
  explanation: '',
  statusText: 'Yönetici Onayı',
  statusCode: 2,
  impactText: '',
  processText: '',
  pcabRequired: false,
  plannedStart: '2099-01-05T10:00:00.000Z',
  plannedEnd: null,
  actualStart: null,
  actualEnd: null,
  openedAt: null,
  iliski: ['sorumlu']
});

function sahte(takvim: Record<string, unknown>, kayit: unknown = null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      let body: unknown = {
        ok: true,
        rows: [satir(23190001)],
        total: 1,
        fetched: 1,
        eksik: [],
        ...takvim
      };
      if (u.includes('/api/oco/ek')) {
        body = { ok: true, ozet: {}, ekler: [], roller: [] };
      } else if (u.includes('/api/oco/kayit/')) {
        body = kayit;
      }
      return { ok: true, json: async () => body };
    })
  );
}

function uygulama(giris: string) {
  return render(
    <Routes>
      <Route path="/oco-takvimi" element={<OcoTakvimiPage />} />
      <Route path="/oco-takvimi/:no" element={<OcoAyrintiSayfasi />} />
    </Routes>,
    { initialEntries: [giris] }
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('OCO numarası → Smart', () => {
  it('OS1 şablonla Smart yeni sekmede; ayrıntı ikonla; şablonsuz portal', async () => {
    sahte({ webUrlSablonu: 'https://smart.ornek/oco?id=:no' });
    const { unmount } = uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    const smart = await screen.findByTestId('oco-no-smart');
    expect(smart.getAttribute('href')).toBe('https://smart.ornek/oco?id=23190001');
    expect(smart.getAttribute('target')).toBe('_blank');
    expect(smart.getAttribute('rel')).toBe('noopener noreferrer');
    const ayrinti = screen.getByRole('link', { name: 'OCO 23190001 portal ayrıntısı' });
    expect(ayrinti.getAttribute('href')).toBe('/oco-takvimi/23190001');
    expect(screen.queryByTestId('oco-no-baglanti')).toBeNull();
    unmount();
    sahte({ webUrlSablonu: '' });
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    const portal = await screen.findByTestId('oco-no-baglanti');
    expect(portal.getAttribute('href')).toBe('/oco-takvimi/23190001');
    expect(screen.queryByTestId('oco-no-smart')).toBeNull();
  });

  it('OS4 :durum şablonu portal yönlendirmesi; açılamadıysa sebep', async () => {
    const sablon = 'https://smart.ornek/R?FlowId=:no&StateInstanceId=:durum';
    expect(smartBaglantisi('12', sablon)).toBe('/api/oco/smart/12');
    sahte({ webUrlSablonu: sablon });
    const { unmount } = uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    const smart = await screen.findByTestId('oco-no-smart');
    expect(smart.getAttribute('href')).toBe('/api/oco/smart/23190001');
    expect(smart.getAttribute('target')).toBe('_blank');
    unmount();
    const kayit = {
      ok: true,
      kayit: satir(23190001),
      alanlar: [],
      webUrl: '/api/oco/smart/23190001'
    };
    sahte({}, kayit);
    const ikinci = uygulama(
      '/oco-takvimi/23190001?smart=yok&alanlar=result.resultCode,result.statusName'
    );
    const uyari = await screen.findByTestId('oco-smart-uyari');
    expect(uyari.textContent).toContain('adım kimliğini (StateInstanceId) döndürmedi');
    expect(uyari.textContent).toContain('result.resultCode, result.statusName');
    ikinci.unmount();
    const ucuncu = uygulama('/oco-takvimi/23190001?smart=hata');
    expect((await screen.findByTestId('oco-smart-uyari')).textContent).toContain(
      "Smart'a sorulamadı"
    );
    ucuncu.unmount();
    uygulama('/oco-takvimi/23190001?smart=constructor');
    await screen.findByRole('heading', { name: 'konu 23190001' });
    expect(screen.queryByTestId('oco-smart-uyari')).toBeNull();
  });

  it('OS2 bağlantı kuralı', () => {
    expect(smartBaglantisi('12 3', 'https://smart.ornek/x/:no')).toBe(
      'https://smart.ornek/x/12%203'
    );
    for (const kotu of [
      '',
      'https://smart.ornek/x',
      'javascript:alert(1)//:no',
      'ftp://x/:no',
      'https://x/:node'
    ]) {
      expect(smartBaglantisi('1', kotu)).toBeNull();
    }
  });

  it('OS3 ayrıntı sayfası sunucunun Smart adresini kullanır', async () => {
    const kayit = {
      ok: true,
      kayit: satir(23190001),
      alanlar: [],
      webUrl: 'https://smart.ornek/oco?id=23190001'
    };
    sahte({}, kayit);
    uygulama('/oco-takvimi/23190001');
    await screen.findByRole('heading', { name: 'konu 23190001' });
    const numara = screen.getByTestId('oco-no-smart');
    expect(numara.getAttribute('href')).toBe('https://smart.ornek/oco?id=23190001');
    expect(within(screen.getByTestId('oco-dis-baglanti')).getByText(/Smart'ta aç/)).toBeTruthy();
  });
});
