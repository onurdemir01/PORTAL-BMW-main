// src/components/admin/__tests__/SelfServisTasima.test.tsx — Admin > Self Servis Taşıma (2026-11-10).
//   UI1a varsayılan sunucu çifti adlardan (awx2 → awx3); rapor bu çiftle istenir
//   UI1b çipler sunucunun öncelik sırasıyla; HAZIR değilken "Taşı" pasif
//   UI1c toplu işlem: bir servisin hatası diğerini durdurmaz, sonuç her servis için ayrı
//   UI1d Taşı penceresi: deneme yoksa gerekçe kutusu (≥10 karakter) olmadan düğme pasif
//   UI1e düğmeler "İptal" der, "Vazgeç" hiç geçmez
//   UI2  servis Geçmiş süzgeci önceki bağları da kapsar
//   UI3  sekme Admin > Otomasyon'da, `{ id, label }` biçiminde
//   UI4  hedef başka yere bağlıysa survey düğmesi yok, toplu survey atlar; toplu yol plan hash'ini gönderir
//   UI5  toplu survey penceresi onay kutusu olmadan başlamaz
//   UI6  geri al: kart başka bağa dönmüşse 'Kaydı kapat' (onaylı), geriAl(kaydiKapat=true)
//   UI7  deneme: 'Koştur' doğrulama + gerçek iş onayı olmadan pasif
//   UI8  hazırlık iptali portal içi onay penceresiyle sorulur; 'Hazırlığı koru' isteği göndermez
//   UI9  okunamayan sunucu listesi / rapor sebebini yazar; satırlar yalnız kendi sunucu çiftinin altında durur
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const api = vi.hoisted(() => ({
  servers: vi.fn(),
  surveySpecAdmin: vi.fn(),
  ssJobStatus: vi.fn()
}));
vi.mock('@/api/ansibleApi', () => ({ ansibleApi: api }));
const tasima = vi.hoisted(() => ({
  plan: vi.fn(),
  detay: vi.fn(),
  hedefSec: vi.fn(),
  surveyYaz: vi.fn(),
  deneme: vi.fn(),
  tasi: vi.fn(),
  geriAlOnizleme: vi.fn(),
  geriAl: vi.fn(),
  hazirlikIptal: vi.fn()
}));
vi.mock('@/api/ssTasimaApi', () => ({ ssTasimaApi: tasima }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/hooks/useToast', () => ({ toast }));

import SelfServisTasima, {
  topluCalistir,
  topluUygunluk,
  varsayilanCift
} from '../tabs/SelfServisTasima';
import {
  DenemePenceresi,
  GeriAlPenceresi,
  TasiPenceresi
} from '../tabs/SelfServisTasimaPencereleri';
import { servisinIsiMi } from '@/utils/ssBaglar';
import type { SsTasimaSatiri } from '@/api/ssTasimaApi';
import { ertelenen } from '@/test/ertelenen';
import { esnek } from '../../../../server/__tests__/fixtures/kod-deseni.cjs';

function satir(ek: Partial<SsTasimaSatiri>): SsTasimaSatiri {
  return {
    itemId: 'a',
    title: 'Servis A',
    enabled: true,
    accessMode: 'herkes',
    kaynakTemplate: { id: 20, name: 'Sablon A' },
    hedefTemplate: { id: 30, name: 'Sablon A' },
    eslesme: 'ad',
    eslesmeNedeni: null,
    adaylar: [],
    durum: 'HAZIR',
    cipler: ['HAZIR'],
    nedenler: [],
    uyarilar: [],
    engeller: [],
    okunamayan: [],
    surveyEylemi: null,
    kaynakSurveyModu: 'AWX',
    hedefSurveyModu: 'AWX',
    tahminSurveyYazilirsa: null,
    hedefSurveyHash: 'hs1',
    planHash: 'h1',
    deneme: null,
    kayit: null,
    sonKayitDurumu: null,
    ...ek
  };
}

const SUNUCULAR = [
  { id: 1, name: 'awx1', configured: true },
  { id: 2, name: 'awx2', configured: true },
  { id: 3, name: 'AWX3 yeni', configured: true }
];

describe('Self Servis Taşıma', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    Object.values(tasima).forEach((f) => f.mockReset());
    api.servers.mockResolvedValue({
      ok: true,
      servers: SUNUCULAR,
      tasimaVarsayilan: { kaynak: 'awx2', hedef: 'awx3' }
    });
  });

  it('UI1a varsayılan çift awx2 → awx3; rapor bu çiftle istenir', async () => {
    tasima.plan.mockResolvedValue({
      ok: true,
      kaynak: { id: 2, name: 'awx2' },
      hedef: { id: 3, name: 'AWX3 yeni' },
      izinListesiDolu: false,
      sunucuHatalari: [],
      kayitHatasi: null,
      hedefTemplateleri: [],
      satirlar: []
    });
    render(<SelfServisTasima />);
    await waitFor(() => expect(tasima.plan).toHaveBeenCalled());
    expect(tasima.plan.mock.calls[0].slice(0, 2)).toEqual([2, 3]);
    expect(screen.getByText('Self Servis Taşıma (awx2 → AWX3 yeni)')).toBeTruthy();
    expect(varsayilanCift([{ id: 5, name: 'x', configured: true }])).toEqual({
      from: null,
      to: null
    });
  });

  const rapor = (ek: Record<string, unknown> = {}) => ({
    ok: true,
    kaynak: { id: 2, name: 'awx2' },
    hedef: { id: 3, name: 'AWX3 yeni' },
    izinListesiDolu: false,
    sunucuHatalari: [],
    kayitHatasi: null,
    hedefTemplateleri: [],
    satirlar: [satir({ itemId: 'a', title: 'Hazir servis' })],
    ...ek
  });
  const sec = (kutu: string, no: string) =>
    fireEvent.change(screen.getByLabelText(kutu), { target: { value: no } });
  const hedefSec = (no: string) => sec('Hedef sunucu', no);

  it('UI9a sunucu listesi okunmadan hiçbir numara "devre dışı" sayılmaz; sebep yazılır, tekrar denenir', async () => {
    api.servers.mockRejectedValueOnce(new Error('ag koptu'));
    tasima.plan.mockResolvedValue(rapor());
    render(<SelfServisTasima />);
    const kutu = await screen.findByTestId('ss-tasima-sunucu-hatasi');
    expect(kutu.textContent).toContain('AWX sunucuları okunamadı');
    expect(kutu.textContent).toContain('ag koptu');
    expect(screen.queryByText(/devre dışı/)).toBeNull();
    for (const ad of ['Kaynak sunucu', 'Hedef sunucu']) {
      expect((screen.getByLabelText(ad) as HTMLSelectElement).disabled).toBe(true);
    }
    expect(tasima.plan).not.toHaveBeenCalled();
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Hazir servis')).toBeTruthy();
    expect(screen.queryByTestId('ss-tasima-sunucu-hatasi')).toBeNull();
    expect(screen.getByText('#4 (devre dışı / kayıtlı değil)')).toBeTruthy();
    expect(screen.queryByText('#2 (devre dışı / kayıtlı değil)')).toBeNull();
    expect((screen.getByLabelText('Hedef sunucu') as HTMLSelectElement).disabled).toBe(false);
  });

  it('UI9b sunucu çifti değişince önceki çiftin satırları ve seçimi yenisinin altında kalmaz', async () => {
    tasima.plan.mockResolvedValueOnce(rapor());
    render(<SelfServisTasima />);
    fireEvent.click(await screen.findByLabelText('Hazir servis seç'));
    expect(screen.getByTestId('toplu-cubuk').textContent).toContain('1 servis seçili');
    const yolda = ertelenen<unknown>();
    tasima.plan.mockReturnValueOnce(yolda.soz);
    hedefSec('1');
    // Rapor yoldayken eski cift gorunmez: "Tasi" yeni hedefe yazardi.
    expect(screen.queryByText('Hazir servis')).toBeNull();
    expect(screen.queryByTestId('tasi-a')).toBeNull();
    expect(screen.queryByTestId('toplu-cubuk')).toBeNull();
    await waitFor(() => expect(tasima.plan).toHaveBeenCalledTimes(2));
    expect(tasima.plan.mock.calls[1].slice(0, 2)).toEqual([2, 1]);
    await act(async () =>
      yolda.coz(rapor({ satirlar: [satir({ itemId: 'b', title: 'Yeni hedefin servisi' })] }))
    );
    expect(await screen.findByText('Yeni hedefin servisi')).toBeTruthy();
    expect(screen.queryByTestId('toplu-cubuk')).toBeNull();
    // Yalniz kaynak degisince de oyle.
    tasima.plan.mockReturnValueOnce(ertelenen<unknown>().soz);
    sec('Kaynak sunucu', '3');
    expect(screen.queryByText('Yeni hedefin servisi')).toBeNull();
    await waitFor(() => expect(tasima.plan).toHaveBeenCalledTimes(3));
    expect(tasima.plan.mock.calls[2].slice(0, 2)).toEqual([3, 1]);
  });

  it('UI9c rapor okunamazsa sebebi yazılır ve tekrar denenir; geçersiz çift eski hatayı ve isteği bırakır', async () => {
    tasima.plan.mockRejectedValueOnce(new Error('rapor hatasi'));
    render(<SelfServisTasima />);
    const kutu = await screen.findByTestId('ss-tasima-rapor-hatasi');
    expect(kutu.textContent).toContain('Taşıma raporu okunamadı');
    expect(kutu.textContent).toContain('rapor hatasi');
    expect(screen.queryByText(/Self Servis servisi yok/)).toBeNull();
    const yolda = ertelenen<unknown>();
    tasima.plan.mockReturnValueOnce(yolda.soz);
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(tasima.plan).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('ss-tasima-rapor-hatasi')).toBeNull();
    // Kaynak = hedef: yoldaki istek birakilir, "Hazirlaniyor" kalmaz.
    hedefSec('2');
    expect(await screen.findByText('Kaynak ve hedef aynı sunucu olamaz.')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Raporu yenile' })).toBeTruthy());
    expect((tasima.plan.mock.calls[1][2] as AbortSignal).aborted).toBe(true);
    await act(async () => yolda.dusur(new Error('gec gelen hata')));
    expect(screen.queryByText(/gec gelen hata/)).toBeNull();
    expect(screen.queryByTestId('ss-tasima-rapor-hatasi')).toBeNull();
    // Gecerli cifte donunce rapor yeniden alinir.
    tasima.plan.mockResolvedValueOnce(rapor());
    hedefSec('3');
    expect(await screen.findByText('Hazir servis')).toBeTruthy();
    // Ayni ciftin yenilemesi dusunce eski satirlar islem icin acik kalmaz.
    tasima.plan.mockRejectedValueOnce(new Error('yenileme dustu'));
    fireEvent.click(screen.getByRole('button', { name: 'Raporu yenile' }));
    expect(await screen.findByText(/yenileme dustu/)).toBeTruthy();
    expect(screen.queryByText('Hazir servis')).toBeNull();
  });

  it('UI1b çipler sunucu sırasıyla; HAZIR değilken Taşı pasif', async () => {
    tasima.plan.mockResolvedValue({
      ok: true,
      kaynak: { id: 2, name: 'awx2' },
      hedef: { id: 3, name: 'AWX3 yeni' },
      izinListesiDolu: true,
      sunucuHatalari: [],
      kayitHatasi: null,
      hedefTemplateleri: [{ id: 30, name: 'Sablon A' }],
      satirlar: [
        satir({ itemId: 'a', title: 'Hazir servis' }),
        satir({
          itemId: 'b',
          title: 'Engelli servis',
          durum: 'ENGEL',
          cipler: ['ENGEL', 'SURVEY_BOS'],
          surveyEylemi: 'yaz'
        })
      ]
    });
    render(<SelfServisTasima />);
    await screen.findByText('Hazir servis');
    const cipler = within(screen.getByTestId('cipler-b'))
      .getAllByText(/ENGEL|SURVEY_BOS/)
      .map((e) => e.textContent);
    expect(cipler).toEqual(['ENGEL', 'SURVEY_BOS']);
    expect((screen.getByTestId('tasi-a') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('tasi-b') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Template izin listesi tanımlı/)).toBeTruthy();
    expect(screen.getAllByText("Survey'i hedefe yaz")).toHaveLength(1);
  });

  it('UI1c toplu işlemde bir servisin hatası diğerini durdurmaz', async () => {
    tasima.tasi.mockRejectedValueOnce(new Error('ag hatasi')).mockResolvedValueOnce({ ok: true });
    const sonuc = await topluCalistir(
      'tasi',
      [
        satir({
          itemId: 'a',
          deneme: { jobId: 1, at: null, status: 'successful', gecerli: true, neden: null }
        }),
        satir({
          itemId: 'b',
          deneme: { jobId: 2, at: null, status: 'successful', gecerli: true, neden: null }
        }),
        satir({ itemId: 'c', durum: 'ENGEL' }),
        satir({ itemId: 'd' })
      ],
      3,
      ''
    );
    expect(sonuc.map((s) => s.tur)).toEqual(['hata', 'ok', 'atlandi', 'atlandi']);
    expect(tasima.tasi).toHaveBeenCalledTimes(2);
    expect(sonuc[3].sonuc).toMatch(/gerekçe/);
  });

  it('UI1d Taşı penceresi: deneme yoksa gerekçe olmadan düğme pasif', async () => {
    tasima.tasi.mockResolvedValue({ ok: true });
    const onBitti = vi.fn();
    render(<TasiPenceresi satir={satir({})} to={3} onKapat={() => {}} onBitti={onBitti} />);
    const dugme = screen.getByTestId('tasi-onay') as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Deneme koşusu olmadan taşı'));
    fireEvent.change(screen.getByLabelText('Denemesiz taşıma gerekçesi'), {
      target: { value: 'kisa' }
    });
    expect(dugme.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Denemesiz taşıma gerekçesi'), {
      target: { value: 'okuma servisi, zararsız' }
    });
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => expect(onBitti).toHaveBeenCalled());
    expect(tasima.tasi).toHaveBeenCalledWith('a', {
      to: 3,
      toT: 30,
      planHash: 'h1',
      denemesizGerekce: 'okuma servisi, zararsız'
    });
    expect(screen.getByText('İptal')).toBeTruthy();
  });

  it('UI1e "Vazgeç" hiçbir dosyada yok, "İptal" var', () => {
    for (const f of [
      'SelfServisTasima.tsx',
      'SelfServisTasimaPencereleri.tsx',
      'SelfServisTasimaDetay.tsx'
    ]) {
      const src = readFileSync(join(__dirname, '..', 'tabs', f), 'utf8');
      expect(src).not.toMatch(/Vazge[cç]/);
    }
    expect(
      readFileSync(join(__dirname, '..', 'tabs', 'SelfServisTasimaPencereleri.tsx'), 'utf8')
    ).toMatch(/İptal/);
  });

  it('UI2 Geçmiş süzgeci önceki bağları kapsar', () => {
    const item = {
      awxServerId: 3,
      awxTemplateId: 30,
      oncekiBaglar: [{ awxServerId: 2, awxTemplateId: 20 }]
    };
    expect(servisinIsiMi(item, { awx_server_id: 2, template_id: 20 })).toBe(true);
    expect(servisinIsiMi(item, { awx_server_id: 3, template_id: 30 })).toBe(true);
    expect(servisinIsiMi(item, { awx_server_id: 3, template_id: 20 })).toBe(false);
    expect(
      servisinIsiMi({ awxServerId: 3, awxTemplateId: 30 }, { awx_server_id: 2, template_id: 20 })
    ).toBe(false);
    const sayfa = readFileSync(join(__dirname, '..', '..', 'SelfServicePage.tsx'), 'utf8');
    expect(sayfa).toMatch(/filter\(\(h\) => !item \|\| servisinIsiMi\(item, h\)\)/);
  });

  it('UI3 sekme Otomasyon bölümünde', () => {
    const sayfa = readFileSync(join(__dirname, '..', 'AdminPage.tsx'), 'utf8');
    expect(sayfa).toMatch(esnek(/\{ id: 'sstasima', label: 'Self Servis Taşıma'/));
    expect(sayfa).toMatch(esnek(/ids: \['playbooks', 'sstasima', 'ansible'/));
    expect(sayfa).toMatch(esnek(/\{activeTab === 'sstasima' && <SelfServisTasima \/>\}/));
  });
  it('UI4 hedef başka yere bağlıysa survey düğmesi yok, toplu survey atlar; toplu yol hash gönderir', async () => {
    const bagli = satir({
      itemId: 'b',
      title: 'Bagli servis',
      durum: 'ENGEL',
      cipler: ['ENGEL', 'SURVEY_FARKLI'],
      surveyEylemi: 'yaz',
      engeller: [
        { anahtar: 'hedef_baska_serviste', baslik: "Hedef template zaten 'Canli' servisine bağlı" }
      ]
    });
    tasima.plan.mockResolvedValue({
      ok: true,
      kaynak: { id: 2, name: 'awx2' },
      hedef: { id: 3, name: 'AWX3 yeni' },
      izinListesiDolu: false,
      sunucuHatalari: [],
      kayitHatasi: null,
      hedefTemplateleri: [],
      satirlar: [
        satir({ itemId: 'a', title: 'Serbest', durum: 'SURVEY_BOS', surveyEylemi: 'yaz' }),
        bagli
      ]
    });
    render(<SelfServisTasima />);
    await screen.findByText('Bagli servis');
    expect(screen.getAllByText("Survey'i hedefe yaz")).toHaveLength(1);
    expect(topluUygunluk('survey', bagli, '')).toMatch(/hedef bağlı/);
    expect(
      topluUygunluk('survey', satir({ surveyEylemi: 'yaz', hedefSurveyHash: null }), '')
    ).toMatch(/okunamadı/);
    tasima.surveyYaz.mockResolvedValue({ ok: true });
    const sonuc = await topluCalistir(
      'survey',
      [satir({ itemId: 'a', surveyEylemi: 'yaz' }), bagli],
      3,
      ''
    );
    expect(sonuc.map((x) => x.tur)).toEqual(['ok', 'atlandi']);
    expect(tasima.surveyYaz).toHaveBeenCalledTimes(1);
    expect(tasima.surveyYaz).toHaveBeenCalledWith('a', 3, 30, 'hs1');
  });

  it('UI5 toplu survey penceresi onay kutusu olmadan başlamaz', async () => {
    tasima.plan.mockResolvedValue({
      ok: true,
      kaynak: { id: 2, name: 'awx2' },
      hedef: { id: 3, name: 'AWX3 yeni' },
      izinListesiDolu: false,
      sunucuHatalari: [],
      kayitHatasi: null,
      hedefTemplateleri: [],
      satirlar: [
        satir({
          itemId: 'a',
          title: 'Serbest',
          durum: 'SURVEY_BOS',
          surveyEylemi: 'yaz',
          hedefteSilinecekSoru: 2
        })
      ]
    });
    render(<SelfServisTasima />);
    await screen.findByText('Serbest');
    fireEvent.click(screen.getByLabelText('Serbest seç'));
    fireEvent.click(screen.getByText('Seçilenlere survey yaz'));
    const baslat = screen.getByTestId('toplu-baslat') as HTMLButtonElement;
    expect(baslat.disabled).toBe(true);
    expect(within(screen.getByTestId('toplu-tablo')).getByText('2')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/survey'lerinin üzerine yazılacağını anladım/));
    expect(baslat.disabled).toBe(false);
  });

  it('UI6 geri al: kart başka bağa dönmüşse yalnız kayıt kapatılır (onaylı)', async () => {
    tasima.geriAlOnizleme.mockResolvedValue({
      ok: true,
      kayit: { id: 7, itemId: 'a', fromServer: 2, fromTemplate: 20, toServer: 3, toTemplate: 30 },
      kaynakSunucuAdi: 'awx2',
      bagUygun: false,
      bilgiDegisiklikleri: [],
      onayGerekenDegisiklikler: [],
      engeller: [],
      okunamayan: [],
      uyarilar: []
    });
    tasima.geriAl.mockResolvedValue({ ok: true, kaydiKapatti: true });
    const onBitti = vi.fn();
    render(
      <GeriAlPenceresi satir={satir({ durum: 'ENGEL' })} onKapat={() => {}} onBitti={onBitti} />
    );
    const dugme = (await screen.findByText('Kaydı kapat')).closest('button') as HTMLButtonElement;
    expect(screen.getByText(/awx2, template #/)).toBeTruthy();
    expect(dugme.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/yalnız kayıt kapatılsın/));
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => expect(onBitti).toHaveBeenCalled());
    expect(tasima.geriAl).toHaveBeenCalledWith('a', 7, true, true);
  });

  it('UI7 deneme: Koştur doğrulama ve gerçek iş onayı olmadan pasif; Smart reddi mesajı gösterilir', async () => {
    api.surveySpecAdmin.mockResolvedValue({ ok: false });
    tasima.deneme
      .mockResolvedValueOnce({ ok: true, valid: true, resolvedExtraVars: {} })
      .mockResolvedValueOnce({
        ok: false,
        smartGerekli: true,
        message: 'Bu servis Smart onayı istiyor.'
      });
    render(<DenemePenceresi satir={satir({})} to={3} onKapat={() => {}} onBitti={() => {}} />);
    const kostur = screen.getByTestId('deneme-kostur') as HTMLButtonElement;
    expect(kostur.disabled).toBe(true);
    fireEvent.click(screen.getByText('Hazırla ve doğrula'));
    await screen.findByText(/Doğrulama geçti/);
    expect(kostur.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/GERÇEK bir iştir/));
    expect(kostur.disabled).toBe(false);
    fireEvent.click(kostur);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Bu servis Smart onayı istiyor.'));
    expect(tasima.deneme.mock.calls[1][1]).toMatchObject({ sadeceDogrula: false, confirm: true });
  });

  it('UI8 hazırlık iptali portal içi onayla sorulur; korunursa istek gitmez', async () => {
    const hazirlik = { id: 9, itemId: 'a', status: 'HAZIRLIK' } as SsTasimaSatiri['kayit'];
    tasima.plan.mockResolvedValue({
      ok: true,
      kaynak: { id: 2, name: 'awx2' },
      hedef: { id: 3, name: 'AWX3 yeni' },
      izinListesiDolu: false,
      sunucuHatalari: [],
      kayitHatasi: null,
      hedefTemplateleri: [],
      satirlar: [satir({ itemId: 'a', title: 'Hazirlikta servis', kayit: hazirlik })]
    });
    tasima.hazirlikIptal.mockResolvedValue({ ok: true });
    const tarayiciOnayi = vi.spyOn(window, 'confirm');
    render(<SelfServisTasima />);
    fireEvent.click(await screen.findByText('Hazırlığı iptal et'));
    expect(screen.getByText(/Hazirlikta servis: hazırlık kaydı kapatılsın mı\?/)).toBeTruthy();
    fireEvent.click(screen.getByText('Hazırlığı koru'));
    await waitFor(() => expect(screen.queryByText('Hazırlığı koru')).toBeNull());
    expect(tasima.hazirlikIptal).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Hazırlığı iptal et'));
    fireEvent.click(await screen.findByText('Hazırlığı kapat'));
    await waitFor(() => expect(tasima.hazirlikIptal).toHaveBeenCalledWith('a'));
    expect(tarayiciOnayi).not.toHaveBeenCalled();
    tarayiciOnayi.mockRestore();
  });
});
