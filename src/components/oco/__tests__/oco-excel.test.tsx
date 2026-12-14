// src/components/oco/__tests__/oco-excel.test.tsx — "Excel indir" (2026-12-14).
// Kullanıcı: "excel olsun, toplu indirebilelim, statüler sütunlar ayrıca olsun, günlere göre sheet'ler olsun".
//   OX1 ekranda ne varsa o gider: süzülmüş satırlar, Tablo'da gizlenen sütun YOK, takvimle aynı gün anahtarı,
//       tarih ham ISO, onay adımı sırası, kapsam metni; dosya sunucunun verdiği adla kaydedilir
//   OX2 hata görünür: sunucu mesajı; 413 "çok büyük"; boş listede düğme kapalı
//   OX3 ayrıntı sayfası: tek OCO + tüm alanlar
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/test-utils';
import OcoTakvimiPage from '@/components/OcoTakvimiPage';
import OcoAyrintiSayfasi from '@/components/oco/OcoAyrintiSayfasi';
import { GIZLI_SUTUN_ANAHTARI } from '@/components/oco/OcoTablo';
import { gunAnahtari } from '@/components/oco/takvimIzgara';
import { OCO_ADIMLARI } from '@/components/oco/OcoOrtak';

const satir = (oco: number, ek: Record<string, unknown> = {}) => ({
  oco,
  subject: `konu ${oco}`,
  explanation: `açıklama ${oco}`,
  statusText: 'Yönetici Onayı',
  statusCode: 2,
  impactText: 'Minör',
  processText: 'Normal',
  pcabRequired: false,
  plannedStart: `2099-01-0${oco}T10:00:00.000Z`,
  plannedEnd: null,
  actualStart: null,
  actualEnd: null,
  openedAt: null,
  iliski: ['sorumlu'],
  ...ek
});

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BASLIK = {
  'content-type': XLSX,
  'content-disposition': 'attachment; filename="oco-takvimi_209901011000.xlsx"'
};

interface Yanit {
  status: number;
  basliklar: Record<string, string>;
  govde: unknown;
}

let excelYaniti: Yanit;
let kayit: unknown = null;

function sahteFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/api/oco/disa-aktar.xlsx')) {
        const y = excelYaniti;
        const headers = new Headers(y.basliklar);
        return {
          ok: y.status === 200,
          status: y.status,
          headers,
          blob: async () => new Blob(['PK']),
          json: async () => y.govde
        };
      }
      let body: unknown = {
        ok: true,
        rows: [satir(1), satir(2), satir(3)],
        total: 3,
        fetched: 3,
        eksik: []
      };
      if (u.includes('/api/oco/kayit/')) {
        body = kayit;
      }
      return { ok: true, status: 200, headers: new Headers(), json: async () => body };
    })
  );
}

function excelIstegi() {
  const cagri = vi.mocked(fetch).mock.calls.find(([u]) => String(u).includes('disa-aktar'));
  expect(cagri?.[1]?.method).toBe('POST');
  return JSON.parse(String(cagri?.[1]?.body));
}

const kaydedilen: string[] = [];
beforeEach(() => {
  globalThis.localStorage.clear();
  kaydedilen.length = 0;
  excelYaniti = { status: 200, basliklar: BASLIK, govde: null };
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    kaydedilen.push(this.download);
  });
  sahteFetch();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function uygulama(giris: string) {
  return render(
    <Routes>
      <Route path="/oco-takvimi" element={<OcoTakvimiPage />} />
      <Route path="/oco-takvimi/:no" element={<OcoAyrintiSayfasi />} />
    </Routes>,
    { initialEntries: [giris] }
  );
}

describe('OCO Excel', () => {
  it('OX1 ekrandaki liste ve Tablo sütunları gider; dosya sunucunun adıyla', async () => {
    globalThis.localStorage.setItem(GIZLI_SUTUN_ANAHTARI, JSON.stringify(['impactText']));
    uygulama('/oco-takvimi?gorunum=tablo&ay=2099-01');
    await screen.findByTestId('oco-tablo');
    fireEvent.change(screen.getByPlaceholderText(/ara/), { target: { value: 'konu 2' } });
    fireEvent.click(screen.getByTestId('oco-excel'));
    await waitFor(() => expect(kaydedilen).toEqual(['oco-takvimi_209901011000.xlsx']));
    const g = excelIstegi();
    expect(g.sutunlar.map((s: { id: string }) => s.id)).not.toContain('impactText');
    expect(g.sutunlar[0]).toEqual({ id: 'oco', baslik: 'OCO no' });
    expect(g.satirlar).toHaveLength(1);
    const s = g.satirlar[0];
    expect(s.hucreler.oco).toBe('2');
    expect(s.hucreler.plannedStart).toBe('2099-01-02T10:00:00.000Z');
    expect(s.gun).toBe(gunAnahtari('2099-01-02T10:00:00.000Z'));
    expect(s.durum).toBe('Yönetici Onayı');
    expect(s.aciklama).toBe('açıklama 2');
    expect(s.baslik).toBe('konu 2');
    expect(s.ek).toEqual({ kisiler: [], etiketler: [], notlar: [] });
    expect(g.durumSirasi).toEqual(OCO_ADIMLARI);
    expect(g.kapsam).toBe('Dönem: Ocak 2099 · İlişki: Tümü · Arama: "konu 2"');
    expect(g.donem).toEqual({ bas: '2099-01-01', son: '2099-01-31' });
    expect(Number.isInteger(g.tzDakika)).toBe(true);
  });

  it('OX2 hata görünür; 413 çok büyük; boş listede kapalı', async () => {
    excelYaniti = {
      status: 400,
      basliklar: {},
      govde: { ok: false, message: 'Sütun listesi geçersiz.' }
    };
    const { unmount } = uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    const dugme = await screen.findByTestId('oco-excel');
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    expect((await screen.findByRole('alert')).textContent).toBe('Sütun listesi geçersiz.');
    excelYaniti = { status: 413, basliklar: { 'content-type': 'text/html' }, govde: null };
    fireEvent.click(dugme);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/çok büyük/));
    expect(kaydedilen).toHaveLength(0);
    unmount();
    uygulama('/oco-takvimi?gorunum=liste&ay=2099-01');
    await screen.findByTestId('oco-excel');
    fireEvent.change(screen.getByPlaceholderText(/ara/), { target: { value: 'eşleşmeyen' } });
    expect((screen.getByTestId('oco-excel') as HTMLButtonElement).disabled).toBe(true);
  });

  it('OX3 ayrıntı sayfası tek OCO ve tüm alanları yollar', async () => {
    const alanlar = [{ path: 'Talep.Eden', type: 'string', value: 'ornek-kisi' }];
    kayit = {
      ok: true,
      kayit: satir(2, { subject: 'Gece bakımı' }),
      alanlar,
      alanlarKirpildi: false,
      webUrl: null
    };
    uygulama('/oco-takvimi/2');
    await screen.findByRole('heading', { name: 'Gece bakımı' });
    fireEvent.click(screen.getByTestId('oco-ayrinti-excel'));
    await waitFor(() => expect(kaydedilen).toHaveLength(1));
    const g = excelIstegi();
    expect(g.satirlar).toHaveLength(1);
    expect(g.kapsam).toBe('OCO 2');
    expect(g.alanlar).toEqual([{ path: 'Talep.Eden', value: 'ornek-kisi' }]);
  });
});
