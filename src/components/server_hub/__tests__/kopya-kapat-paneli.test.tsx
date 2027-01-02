// src/components/server_hub/__tests__/kopya-kapat-paneli.test.tsx — Kopya Durumu › "Durdur + auto-start kapat" paneli
// (2026-12-02). Kullanıcı: "tutarsız uygulamaları bir tuşla auto-start'ını kapatıp jvm'ini durdurmam için buton".
//   KKP1 PROD dışı önizleme: plan tablosu (eylem, dokunulmaz), "hiçbir kopyası çalışmayacak" uyarısı; Planla penceresinde
//        onay kutusu / ad alanı yok; yalnız grup anahtarı gider (hedef listesi gönderilmez)
//   KKP2 PROD oluşturma: kutu işaretlenmeden ve ad BİREBİR yazılmadan (boşluk, büyük / küçük harf) düğme pasif;
//        İptal işareti ve adı sıfırlar; doğru adla prodOnay + onayAdi gider
//   KKP3 trafik: VAR -> kırmızı uyarı (engel değil), ölçülemedi -> "ölçülemedi" (yok sayılmaz)
//   KKP4 iş PLAN_HAZIR (prod): onay penceresi kutu + adı yeniden ister; onayla(id, {prodOnay, onayAdi})
//   KKP5 sunucu onayda prod_ad döndü: pencere sunucu mesajıyla yeniden açılır, kutu + ad yeniden istenir
//   KKP6 ilerleme ve sonuç: öğe durumları, AWX iş numaraları, sonuç özeti; aktiften terminale geçişte onBitti
//   KKP7 iptal: onay penceresinden sonra kopyaKapatIptal
//   KKP8 ortak ProdOnayPenceresi: host XML penceresi (TopluXmlKapat) ad alanı İSTEMEZ, kutu yeter (davranış aynı)
//   KKP9 saf yardımcılar: trafikMetni, trafikOzeti, prodOnayEngeli, sonucOzeti, sonucTonu, kopyaProdRedMi
//   KKP10 sonuç kutusu: yalnız atlanan / düşen ile biten iş uyarı tonunda ve "hâlâ çalışan kopya olabilir" der;
//         kapanmadı kırmızı (KKP3: durdurulacak kopyada ölçüm yoksa hücre "ölçülemedi")
//   KKP11 (2026-12-16) toplu önizleme: grup başına plan tablosu, toplam özet, prod grup varsa kutu + "1 PROD GRUP"
//         elle (uygulama adı kabul edilmez); kopyaKapatOlustur anahtar DİZİSİ ile çağrılır
//   KKP13 toplu oluşturmada sunucu farklı sayıda PROD grup saydı (ekran listesi bayat): pencere sunucunun sayısıyla
//         ("2 PROD GRUP") yeniden açılır, ekranın sayısı ("1 PROD GRUP") artık kabul edilmez
//   KKP15 işin ilk okuması düşerse panel boş kalmaz: sebep + yeniden dene (öteki iki toplu sekmeyle aynı)
//   KKP16 onay / iptalden sonraki okuma düşerse sebep panelde yazar
//   KKP12 toplu iş PLAN_HAZIR: Uygulama kolonu, tüm grupların dokunulmazları; onayda ifade yalnız plandan GEÇEN prod
//         grupları sayar (prod grubu düştüyse kutu / ifade istenmez)
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';
import type { ShKopyaGrubu, ShKopya, ShKopyaKapatOge } from '@/api/serverHubApi';

const m = vi.hoisted(() => ({
  kopyaKapatListe: vi.fn(),
  kopyaKapatDurum: vi.fn(),
  kopyaKapatOlustur: vi.fn(),
  kopyaKapatOnayla: vi.fn(),
  kopyaKapatIptal: vi.fn()
}));
vi.mock('@/api/serverHubApi', async (orig) => ({
  ...(await orig<typeof import('@/api/serverHubApi')>()),
  serverHubApi: m
}));

import KopyaKapatPaneli, {
  KOPYA_PROD_ONAY_METNI,
  KOPYA_TOPLU_PROD_ONAY_METNI,
  topluProdIfadesi,
  kopyaProdRedMi,
  sonucOzeti,
  sonucTonu,
  trafikMetni,
  trafikOzeti
} from '@/components/server_hub/KopyaKapatPaneli';
import { prodOnayEngeli } from '@/components/server_hub/ProdOnayPenceresi';
import { PROD_ONAY_METNI, XmlOnayPenceresi } from '@/components/server_hub/TopluXmlKapat';

const kopya = (host: string, calisiyor: boolean, autoStart = 'true'): ShKopya => ({
  host,
  running: calisiyor,
  durum: calisiyor ? 'calisiyor' : 'kapali',
  autoStart,
  serverState: calisiyor ? 'running' : 'stopped',
  fresh: true,
  scanDate: '2026-12-02',
  sapma: [],
  retirement: [],
  ocp: []
});

function grupYap(env: string, trafik: 'VAR' | 'YOK' | 'OLCULEMEDI' = 'YOK'): ShKopyaGrubu {
  const copies = [kopya('ORNK01', true), kopya('ORNK02', false), kopya('ORNK03', false, 'false')];
  const prod = env === 'PROD';
  return {
    anahtar: `${env}|7|pay`,
    app: 'PAY',
    env,
    gen: 7,
    total: 3,
    running: 1,
    stopped: 2,
    unknown: 0,
    calismaTutarsiz: true,
    autoStartTutarsiz: true,
    tutarsiz: true,
    autoStartUyumsuz: 1,
    autoStartAcik: 2,
    autoStartKapali: 1,
    stoppedHosts: ['ORNK02', 'ORNK03'],
    retirement: [],
    ocp: [],
    copies,
    kapat: {
      durum: 'UYGUN',
      neden: 'çalışan kopyalar azınlıkta (1 / 3)',
      prod,
      ozet: { durdur: 1, autostartKapat: 1, dokunulmaz: 1 },
      trafik,
      ogeler: [
        {
          host: 'ORNK01',
          jvm: 'PAY',
          gen: 7,
          eylem: 'DURDUR_VE_KAPAT',
          neden: 'çalışıyor (azınlık)',
          autoStart: 'true',
          trafik:
            trafik === 'VAR'
              ? { durum: 'VAR', req7d: 1234 }
              : trafik === 'OLCULEMEDI'
                ? { durum: 'OLCULEMEDI', req7d: null, neden: 'UNREADABLE' }
                : { durum: 'YOK', req7d: 0 }
        },
        {
          host: 'ORNK02',
          jvm: 'pay',
          gen: 7,
          eylem: 'YALNIZ_AUTOSTART_KAPAT',
          neden: 'kapalı, auto-start açık',
          autoStart: 'true',
          trafik: null
        },
        {
          host: 'ORNK03',
          jvm: 'PAY',
          gen: 7,
          eylem: 'ATLA',
          neden: 'zaten kapalı ve auto-start kapalı — dokunulmaz',
          autoStart: 'false',
          trafik: null
        }
      ]
    }
  };
}

const isSatiri = (durum: string, ek = {}) => ({
  id: 9,
  durum,
  olusturan: 'ayse',
  onaylayan: null,
  iptalEden: null,
  ustSinir: 20,
  aday: 2,
  planGecti: 2,
  dusen: 0,
  ok: 0,
  skip: 0,
  fail: 0,
  hata: null,
  createdAt: '2026-12-02T10:00:00Z',
  planBitisAt: new Date().toISOString(),
  onayAt: null,
  bitisAt: null,
  ...ek
});
const oge = (
  id: number,
  host: string,
  eylem: ShKopyaKapatOge['eylem'],
  durum: ShKopyaKapatOge['durum'],
  ek: Partial<ShKopyaKapatOge> = {}
): ShKopyaKapatOge => ({
  id,
  sira: id,
  host,
  gen: 7,
  jvm: 'PAY',
  eylem,
  durum,
  neden: null,
  autoStart: 'true',
  trafik: eylem === 'DURDUR_VE_KAPAT' ? { durum: 'YOK', req7d: 0 } : null,
  planJobId: 100 + id,
  durdurmaJobId: null,
  fixJobId: null,
  taramaJobId: null,
  stopState: null,
  killResult: null,
  fixSonuc: null,
  baslamaAt: null,
  bitisAt: null,
  ...ek
});
const grupOzeti = (prod: boolean) => ({
  anahtar: `${prod ? 'PROD' : 'TEST'}|7|pay`,
  app: 'PAY',
  env: prod ? 'PROD' : 'TEST',
  gen: 7,
  prod,
  planlanan: { running: 1, stopped: 2, total: 3 },
  dokunulmaz: [{ host: 'ORNK03', jvm: 'PAY', neden: 'auto-start kapalı' }]
});

const props = {
  aktifPasif: 'Aktif / pasif (DR) kurgusunda bir kopyanın kapalı durması beklenen olabilir.',
  onIsAcildi: vi.fn(),
  onIsDurumu: vi.fn(),
  onBitti: vi.fn(),
  onKapat: vi.fn()
};

const planDugmesi = () => screen.getByRole('button', { name: /^Planla — önizleme taraması/ });

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  Object.values(props).forEach((f) => typeof f === 'function' && f.mockReset());
  m.kopyaKapatListe.mockResolvedValue({ ok: true, aktif: null, son: [] });
});

describe('Kopya kapatma paneli', () => {
  it('KKP1 PROD dışı önizleme ve Planla: kutu / ad yok, yalnız anahtar gider', async () => {
    m.kopyaKapatOlustur.mockResolvedValue({ ok: true, id: 9, adet: 2, prod: false });
    render(<KopyaKapatPaneli {...props} grup={grupYap('TEST')} isId={null} />);
    const plan = screen.getByTestId('kk-plan');
    const satirlar = within(plan).getAllByRole('row').slice(1);
    expect(satirlar.map((r) => r.getAttribute('data-eylem'))).toEqual([
      'DURDUR_VE_KAPAT',
      'YALNIZ_AUTOSTART_KAPAT',
      'ATLA'
    ]);
    expect(satirlar[0].textContent).toMatch(/ORNK01.*çalışıyor.*durdur \+ auto-start kapat.*yok/);
    expect(satirlar[2].textContent).toMatch(/dokunulmaz.*dokunulmaz/);
    expect(screen.getByText(/HİÇBİR kopyası çalışmayacak/)).toBeTruthy();
    expect(screen.getByText(/Aktif \/ pasif \(DR\)/)).toBeTruthy();
    expect(screen.queryByTestId('kk-trafik-var')).toBeNull();
    fireEvent.click(planDugmesi());
    const p = await screen.findByRole('dialog');
    expect(within(p).queryByText(KOPYA_PROD_ONAY_METNI)).toBeNull();
    expect(within(p).queryByRole('textbox')).toBeNull();
    expect(within(p).getByTestId('kk-onay-kapsam').textContent).toMatch(
      /ORNK01 PAY: durdur \+ auto-start kapat.*ORNK02 pay: yalnız auto-start kapat/
    );
    expect(within(p).getByTestId('kk-onay-kapsam').textContent).not.toMatch(/ORNK03/);
    fireEvent.click(within(p).getByRole('button', { name: 'Planla' }));
    await waitFor(() => expect(m.kopyaKapatOlustur).toHaveBeenCalledTimes(1));
    expect(m.kopyaKapatOlustur.mock.calls[0]).toEqual(['TEST|7|pay', undefined]);
    await waitFor(() => expect(props.onIsAcildi).toHaveBeenCalledWith(9));
  });

  it('KKP2 PROD oluşturma: kutu + birebir ad olmadan pasif; İptal sıfırlar; doğru ad gider', async () => {
    m.kopyaKapatOlustur.mockResolvedValue({ ok: true, id: 9, adet: 2, prod: true });
    render(<KopyaKapatPaneli {...props} grup={grupYap('PROD')} isId={null} />);
    fireEvent.click(planDugmesi());
    let p = await screen.findByRole('dialog');
    const dugme = () => within(p).getByRole('button', { name: 'Planla' }) as HTMLButtonElement;
    const ad = () => within(p).getByLabelText(/uygulama adını elle, birebir yazın/);
    expect(dugme().disabled).toBe(true);
    expect(dugme().title).toBe('Prod onayını işaretleyin');
    fireEvent.click(within(p).getByLabelText(KOPYA_PROD_ONAY_METNI));
    expect(dugme().disabled).toBe(true);
    expect(dugme().title).toBe('Uygulama adını birebir yazın');
    for (const yanlis of ['pay', 'PAY ', ' PAY', 'PA']) {
      fireEvent.change(ad(), { target: { value: yanlis } });
      expect(dugme().disabled).toBe(true);
    }
    expect(ad().getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(ad(), { target: { value: 'PAY' } });
    expect(dugme().disabled).toBe(false);
    // İptal: işaret ve ad sonraki açılışa taşınmaz
    fireEvent.click(within(p).getByRole('button', { name: 'İptal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(m.kopyaKapatOlustur).not.toHaveBeenCalled();
    fireEvent.click(planDugmesi());
    p = await screen.findByRole('dialog');
    expect(dugme().disabled).toBe(true);
    expect((ad() as HTMLInputElement).value).toBe('');
    expect((within(p).getByLabelText(KOPYA_PROD_ONAY_METNI) as HTMLInputElement).checked).toBe(
      false
    );
    // ad önce, kutu sonra: sıra fark etmez, ikisi de şart
    fireEvent.change(ad(), { target: { value: 'PAY' } });
    expect(dugme().disabled).toBe(true);
    fireEvent.click(within(p).getByLabelText(KOPYA_PROD_ONAY_METNI));
    expect(dugme().disabled).toBe(false);
    fireEvent.click(dugme());
    await waitFor(() => expect(m.kopyaKapatOlustur).toHaveBeenCalledTimes(1));
    expect(m.kopyaKapatOlustur.mock.calls[0]).toEqual([
      'PROD|7|pay',
      { prodOnay: true, onayAdi: 'PAY' }
    ]);
  });

  it('KKP3 trafik: VAR kırmızı uyarı (engel değil), ölçülemedi yok sayılmaz', async () => {
    const { unmount } = render(
      <KopyaKapatPaneli {...props} grup={grupYap('TEST', 'VAR')} isId={null} />
    );
    const uyari = screen.getByTestId('kk-trafik-var');
    expect(uyari.getAttribute('role')).toBe('alert');
    expect(uyari.textContent).toMatch(/trafik VAR: ORNK01 \(var \(1\.234 istek\)\)/);
    expect(uyari.textContent).toMatch(/Yine de onaylayabilirsiniz/);
    const hucre = within(screen.getByTestId('kk-plan')).getByText(/^var/);
    expect(hucre.getAttribute('data-trafik')).toBe('VAR');
    expect(hucre.style.color).toBe('var(--status-danger)');
    expect(planDugmesi().hasAttribute('disabled')).toBe(false);
    fireEvent.click(planDugmesi());
    const p = await screen.findByRole('dialog');
    expect(within(p).getByTestId('kk-trafik-var')).toBeTruthy();
    unmount();
    const r2 = render(
      <KopyaKapatPaneli {...props} grup={grupYap('TEST', 'OLCULEMEDI')} isId={null} />
    );
    expect(screen.queryByTestId('kk-trafik-var')).toBeNull();
    expect(screen.getByTestId('kk-trafik-olculemedi').textContent).toMatch(
      /Trafik ölçülemedi: ORNK01.*trafik yok\s+demek değildir/
    );
    const h = within(screen.getByTestId('kk-plan')).getByText('ölçülemedi');
    expect(h.getAttribute('title')).toBe('ölçülemedi: UNREADABLE');
    r2.unmount();
    // Durdurulacak kopyada ölçüm hiç yok (null): hücre de "ölçülemedi" der (tire "yok" diye okunur).
    const g = grupYap('TEST');
    g.kapat!.ogeler[0].trafik = null;
    render(<KopyaKapatPaneli {...props} grup={g} isId={null} />);
    expect(screen.getByTestId('kk-trafik-olculemedi').textContent).toMatch(/ORNK01/);
    const n = within(screen.getByTestId('kk-plan')).getByText('ölçülemedi');
    expect(n.getAttribute('title')).toBe('ölçülemedi: ölçüm yok');
  });

  it('KKP4 PLAN_HAZIR prod iş: onay kutu + adı yeniden ister, onayla(id, {prodOnay, onayAdi})', async () => {
    m.kopyaKapatDurum.mockResolvedValue({
      ok: true,
      is: isSatiri('PLAN_HAZIR'),
      grup: grupOzeti(true),
      ogeler: [
        oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'PLAN_GECTI', {
          trafik: { durum: 'VAR', req7d: 50 }
        }),
        oge(2, 'ORNK02', 'YALNIZ_AUTOSTART_KAPAT', 'PLAN_GECTI')
      ]
    });
    m.kopyaKapatOnayla.mockResolvedValue({ ok: true, id: 9, adet: 2 });
    render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    const onay = await screen.findByRole('button', { name: 'Onayla ve uygula (2 JVM)' });
    expect(screen.getByTestId('kk-is-durumu').textContent).toMatch(/onay bekliyor.*PROD/);
    expect(screen.getByText(/Onay için kalan süre/)).toBeTruthy();
    expect(screen.getByTestId('kk-trafik-var')).toBeTruthy();
    expect(screen.getByTestId('kk-dokunulmaz').textContent).toMatch(/ORNK03/);
    expect(props.onIsDurumu).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }));
    fireEvent.click(onay);
    const p = await screen.findByRole('dialog');
    expect(p.textContent).toMatch(/2 kopya sırayla: önce çalışanlar durdurulur \(1\)/);
    const u = within(p).getByRole('button', { name: 'Onayla ve uygula' }) as HTMLButtonElement;
    expect(u.disabled).toBe(true);
    fireEvent.click(within(p).getByLabelText(KOPYA_PROD_ONAY_METNI));
    expect(u.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/uygulama adını elle/), { target: { value: 'PAY' } });
    fireEvent.click(u);
    await waitFor(() =>
      expect(m.kopyaKapatOnayla).toHaveBeenCalledWith(9, { prodOnay: true, onayAdi: 'PAY' })
    );
  });

  it('KKP5 onayda prod_ad reddi: pencere sunucu mesajıyla yeniden açılır', async () => {
    m.kopyaKapatDurum.mockResolvedValue({
      ok: true,
      is: isSatiri('PLAN_HAZIR'),
      grup: grupOzeti(false),
      ogeler: [oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'PLAN_GECTI')]
    });
    m.kopyaKapatOnayla
      .mockResolvedValueOnce({
        ok: false,
        code: 'prod_ad',
        message: 'Prod onayı için uygulama adı birebir yazılmalı ("PAY")'
      })
      .mockResolvedValueOnce({ ok: true, id: 9, adet: 1 });
    render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla ve uygula (1 JVM)' }));
    const p1 = await screen.findByRole('dialog');
    expect(within(p1).queryByText(KOPYA_PROD_ONAY_METNI)).toBeNull();
    fireEvent.click(within(p1).getByRole('button', { name: 'Onayla ve uygula' }));
    await waitFor(() => expect(m.kopyaKapatOnayla).toHaveBeenCalledTimes(1));
    expect(m.kopyaKapatOnayla.mock.calls[0]).toEqual([9, undefined]);
    const p2 = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(p2).getByRole('alert').textContent).toMatch(
        /Sunucu prod onayını reddetti: .*"PAY"/
      )
    );
    const u = within(p2).getByRole('button', { name: 'Onayla ve uygula' }) as HTMLButtonElement;
    expect(u.disabled).toBe(true);
    fireEvent.click(within(p2).getByLabelText(KOPYA_PROD_ONAY_METNI));
    fireEvent.change(within(p2).getByLabelText(/uygulama adını elle/), {
      target: { value: 'PAY' }
    });
    fireEvent.click(u);
    await waitFor(() => expect(m.kopyaKapatOnayla).toHaveBeenCalledTimes(2));
    expect(m.kopyaKapatOnayla.mock.calls[1]).toEqual([9, { prodOnay: true, onayAdi: 'PAY' }]);
  });

  it('KKP6 ilerleme ve sonuç; aktiften terminale geçişte onBitti', async () => {
    m.kopyaKapatDurum
      .mockResolvedValueOnce({
        ok: true,
        is: isSatiri('CALISIYOR'),
        grup: grupOzeti(false),
        ogeler: [
          oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'DURDURULUYOR', { durdurmaJobId: 501 }),
          oge(2, 'ORNK02', 'YALNIZ_AUTOSTART_KAPAT', 'BEKLIYOR')
        ]
      })
      .mockResolvedValue({
        ok: true,
        is: isSatiri('BITTI_HATALI'),
        grup: grupOzeti(false),
        ogeler: [
          oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'FAIL', {
            durdurmaJobId: 501,
            stopState: 'NOT_STOPPED',
            killResult: 'KILL_FAIL',
            neden: 'JVM durdurulamadı'
          }),
          oge(2, 'ORNK02', 'YALNIZ_AUTOSTART_KAPAT', 'ATLANDI', { neden: 'atlandı: durdurma' })
        ]
      });
    m.kopyaKapatIptal.mockResolvedValue({ ok: true, id: 9, durum: 'IPTAL_ISTENDI' });
    render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    const tablo = await screen.findByTestId('kk-ogeler');
    await waitFor(() =>
      expect(within(tablo).getAllByRole('row')[1].textContent).toMatch(
        /ORNK01.*durduruluyor.*#101 \/ #501 \/ — \/ —/
      )
    );
    expect(screen.getByTestId('kk-is-durumu').textContent).toMatch(/uygulanıyor/);
    expect(screen.queryByTestId('kk-sonuc')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kapat' })).toBeNull();
    // iptal: onay penceresi → kopyaKapatIptal (sonraki okuma terminal)
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(m.kopyaKapatIptal).toHaveBeenCalledWith(9));
    const sonuc = await screen.findByTestId('kk-sonuc');
    expect(sonuc.textContent).toMatch(/kapandı 0, kapanmadı 0, başarısız 1, atlandı 1/);
    expect(sonuc.style.borderColor).toBe('var(--status-danger)');
    expect(screen.getByText(/NOT_STOPPED · KILL_FAIL/)).toBeTruthy();
    await waitFor(() => expect(props.onBitti).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(props.onKapat).toHaveBeenCalledTimes(1);
  });

  it('KKP7 oluşturma 400 karar_pasif: mesaj görünür, iş açılmaz', async () => {
    m.kopyaKapatOlustur.mockResolvedValue({
      ok: false,
      code: 'karar_pasif',
      message: 'Bu grupta durdur + auto-start kapat şu an yapılamaz: bilinmiyor kopya var'
    });
    render(<KopyaKapatPaneli {...props} grup={grupYap('TEST')} isId={null} />);
    fireEvent.click(planDugmesi());
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Planla' })
    );
    expect((await screen.findByRole('alert')).textContent).toMatch(/bilinmiyor kopya var/);
    expect(props.onIsAcildi).not.toHaveBeenCalled();
  });

  it('KKP8 host XML penceresi (ortak ProdOnayPenceresi): ad alanı yok, kutu yeter', async () => {
    const onOnayla = vi.fn();
    render(
      <XmlOnayPenceresi
        acik
        baslik="Host XML ile auto-start kapat — plan"
        aciklama="plan"
        kapsam={[{ host: 'ORPR01', gen: 8, prod: true, jvms: ['p1'] }]}
        onayMetni="Planla"
        onIptal={() => undefined}
        onOnayla={onOnayla}
      />
    );
    const p = screen.getByRole('dialog');
    expect(within(p).queryByRole('textbox')).toBeNull();
    const d = within(p).getByRole('button', { name: 'Planla' }) as HTMLButtonElement;
    expect(d.disabled).toBe(true);
    fireEvent.click(within(p).getByLabelText(PROD_ONAY_METNI));
    expect(d.disabled).toBe(false);
    fireEvent.click(d);
    expect(onOnayla.mock.calls).toEqual([[true]]);
  });

  it('KKP10 sonuç kutusu: yalnız atlanan uyarı + not, kapanmadı kırmızı', async () => {
    m.kopyaKapatDurum.mockResolvedValue({
      ok: true,
      is: isSatiri('BITTI'),
      grup: grupOzeti(false),
      ogeler: [
        oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'ATLANDI', { neden: 'atlandı: kilit' }),
        oge(2, 'ORNK02', 'YALNIZ_AUTOSTART_KAPAT', 'ATLANDI')
      ]
    });
    const { unmount } = render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    const s1 = await screen.findByTestId('kk-sonuc');
    expect(s1.getAttribute('data-ton')).toBe('uyari');
    expect(s1.style.borderColor).toBe('var(--status-warning)');
    expect(s1.textContent).toMatch(/kapandı 0.*atlandı 2.*hâlâ çalışan kopyaya sahip olabilir/);
    unmount();
    m.kopyaKapatDurum.mockResolvedValue({
      ok: true,
      is: isSatiri('BITTI'),
      grup: grupOzeti(false),
      ogeler: [oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'KAPANMADI', { neden: 'yeniden çalışıyor' })]
    });
    render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    const s2 = await screen.findByTestId('kk-sonuc');
    expect(s2.getAttribute('data-ton')).toBe('kotu');
    expect(s2.style.borderColor).toBe('var(--status-danger)');
  });

  it('KKP9 saf yardımcılar', () => {
    expect(trafikMetni(null)).toBe('—');
    expect(trafikMetni({ durum: 'VAR', req7d: 12 })).toBe('var (12 istek)');
    expect(trafikMetni({ durum: 'VAR', req7d: null })).toBe('var');
    expect(trafikMetni({ durum: 'YOK', req7d: 0 })).toBe('yok');
    expect(trafikMetni({ durum: 'OLCULEMEDI', req7d: null })).toBe('ölçülemedi');
    const t = trafikOzeti([
      { host: 'A', jvm: 'x', eylem: 'DURDUR_VE_KAPAT', trafik: { durum: 'VAR', req7d: 1 } },
      { host: 'B', jvm: 'x', eylem: 'DURDUR_VE_KAPAT', trafik: null },
      { host: 'C', jvm: 'x', eylem: 'YALNIZ_AUTOSTART_KAPAT', trafik: null },
      {
        host: 'D',
        jvm: 'x',
        eylem: 'DURDUR_VE_KAPAT',
        trafik: { durum: 'VAR', req7d: 1 },
        durum: 'DUSTU'
      }
    ]);
    expect(t.var.map((o) => o.host)).toEqual(['A']);
    expect(t.olculemedi.map((o) => o.host)).toEqual(['B']);
    expect(prodOnayEngeli(false, false, 'PAY', '')).toBeUndefined();
    expect(prodOnayEngeli(true, false, 'PAY', 'PAY')).toBe('Prod onayını işaretleyin');
    expect(prodOnayEngeli(true, true, 'PAY', 'Pay')).toBe('Uygulama adını birebir yazın');
    expect(prodOnayEngeli(true, true, 'PAY', 'PAY')).toBeUndefined();
    expect(prodOnayEngeli(true, true, '1 PROD GRUP', '1', true)).toBe(
      'Onay ifadesini birebir yazın'
    );
    expect(prodOnayEngeli(true, true, '1 PROD GRUP', '1 PROD GRUP', true)).toBeUndefined();
    expect(prodOnayEngeli(true, true, undefined, '')).toBeUndefined();
    // ad bilinmiyorsa boş yazım "eşleşmiş" sayılmaz
    expect(prodOnayEngeli(true, true, '', '')).toMatch(/bilinmiyor/);
    expect(sonucOzeti([{ durum: 'KAPANDI' }, { durum: 'KAPANDI' }, { durum: 'DUSTU' }])).toEqual({
      kapandi: 2,
      kapanmadi: 0,
      fail: 0,
      atlandi: 0,
      dustu: 1,
      iptal: 0,
      yarim: 0
    });
    // Sonuç tonu: kapanmadı / başarısız / yarım kırmızı; yalnız atlanan / düşen uyarı (sessiz başarı yok).
    const oz = (d: ShKopyaKapatOge['durum'][]) => sonucOzeti(d.map((durum) => ({ durum })));
    expect(sonucTonu(oz(['KAPANDI', 'KAPANMADI']))).toBe('kotu');
    expect(sonucTonu(oz(['FAIL']))).toBe('kotu');
    expect(sonucTonu(oz(['YARIM_KALDI']))).toBe('kotu');
    expect(sonucTonu(oz(['KAPANDI', 'ATLANDI']))).toBe('uyari');
    expect(sonucTonu(oz(['DUSTU']))).toBe('uyari');
    expect(sonucTonu(oz(['KAPANDI', 'IPTAL']))).toBe('notr');
    expect(kopyaProdRedMi({ code: 'prod_ad' })).toBe(true);
    expect(kopyaProdRedMi(Object.assign(new Error('x'), { code: 'prod_onay' }))).toBe(true);
    expect(kopyaProdRedMi({ code: 'karar_pasif' })).toBe(false);
    expect(kopyaProdRedMi(undefined)).toBe(false);
  });

  it('KKP11 toplu önizleme: grup tabloları, özet, "1 PROD GRUP" elle, anahtar dizisi gider', async () => {
    m.kopyaKapatOlustur.mockResolvedValue({ ok: true, id: 9, adet: 4, prod: true, gruplar: 2 });
    const crm = { ...grupYap('PROD'), anahtar: 'PROD|7|crm', app: 'CRM' };
    render(
      <KopyaKapatPaneli {...props} grup={null} topluGruplar={[grupYap('TEST'), crm]} isId={null} />
    );
    expect(screen.getAllByTestId('kk-toplu-grup')).toHaveLength(2);
    expect(screen.getAllByTestId('kk-plan')).toHaveLength(2);
    expect(screen.getByTestId('kk-toplu-ozet').textContent).toMatch(
      /2 grup: durdurulacak 2, yalnız\s+auto-start kapatılacak 2, dokunulmaz 2 kopya · 1 PROD grup/
    );
    expect(screen.getByText(/seçilen uygulamaların o ortamlarda HİÇBİR kopyası/)).toBeTruthy();
    expect(screen.getByText(/yalnız o grubun kalan\s+kopyaları atlanır/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /^Planla — önizleme taraması \(2 grup, 4 JVM\)/ })
    );
    const p = await screen.findByRole('dialog');
    expect(within(p).getByTestId('kk-onay-kapsam').querySelectorAll('li')).toHaveLength(4);
    const dugme = within(p).getByRole('button', { name: 'Planla' }) as HTMLButtonElement;
    const ifade = within(p).getByLabelText(/ifadeyi elle, birebir yazın/);
    fireEvent.click(within(p).getByLabelText(KOPYA_TOPLU_PROD_ONAY_METNI));
    for (const yanlis of ['CRM', 'PAY', '1 prod grup', '2 PROD GRUP']) {
      fireEvent.change(ifade, { target: { value: yanlis } });
      expect(dugme.disabled).toBe(true);
    }
    expect(dugme.title).toBe('Onay ifadesini birebir yazın');
    expect(within(p).getByTestId('kk-toplu-prod-sayisi').textContent).toBe(
      'Kapsamda 1 PROD grup var.'
    );
    fireEvent.change(ifade, { target: { value: topluProdIfadesi(1) } });
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => expect(m.kopyaKapatOlustur).toHaveBeenCalledTimes(1));
    expect(m.kopyaKapatOlustur.mock.calls[0]).toEqual([
      ['TEST|7|pay', 'PROD|7|crm'],
      { prodOnay: true, onayAdi: '1 PROD GRUP' }
    ]);
    await waitFor(() => expect(props.onIsAcildi).toHaveBeenCalledWith(9));
  });

  it('KKP12 toplu iş: Uygulama kolonu; onay ifadesi yalnız plandan geçen prod grupları sayar', async () => {
    const crm = { ...grupOzeti(true), anahtar: 'PROD|7|crm', app: 'CRM' };
    const ogeler = (crmDurum: ShKopyaKapatOge['durum']) => [
      oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'PLAN_GECTI', { anahtar: 'TEST|7|pay', app: 'PAY' }),
      oge(2, 'ORNK05', 'DURDUR_VE_KAPAT', crmDurum, { anahtar: 'PROD|7|crm', app: 'CRM' })
    ];
    const yanit = (crmDurum: ShKopyaKapatOge['durum']) => ({
      ok: true,
      is: isSatiri('PLAN_HAZIR'),
      toplu: true,
      grup: null,
      gruplar: [grupOzeti(false), crm],
      ogeler: ogeler(crmDurum)
    });
    m.kopyaKapatDurum.mockResolvedValue(yanit('PLAN_GECTI'));
    m.kopyaKapatOnayla.mockResolvedValue({ ok: true, id: 9, adet: 2 });
    const { unmount } = render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    const onay = await screen.findByRole('button', { name: 'Onayla ve uygula (2 JVM)' });
    const tablo = screen.getByTestId('kk-ogeler');
    expect(within(tablo).getByRole('columnheader', { name: 'Uygulama' })).toBeTruthy();
    expect(within(tablo).getAllByRole('row')[2].textContent).toMatch(/CRM.*ORNK05/);
    expect(screen.getByTestId('kk-dokunulmaz').textContent).toMatch(/PAY: ORNK03.*CRM: ORNK03/);
    expect(screen.getByTestId('kk-is-durumu').textContent).toMatch(/PROD/);
    fireEvent.click(onay);
    let p = await screen.findByRole('dialog');
    fireEvent.click(within(p).getByLabelText(KOPYA_TOPLU_PROD_ONAY_METNI));
    fireEvent.change(within(p).getByLabelText(/ifadeyi elle, birebir yazın/), {
      target: { value: '1 PROD GRUP' }
    });
    fireEvent.click(within(p).getByRole('button', { name: 'Onayla ve uygula' }));
    await waitFor(() =>
      expect(m.kopyaKapatOnayla).toHaveBeenCalledWith(9, { prodOnay: true, onayAdi: '1 PROD GRUP' })
    );
    unmount();
    // prod grubu plandan düştü: sunucu ifade istemez, pencere de istemez
    m.kopyaKapatOnayla.mockClear();
    m.kopyaKapatDurum.mockResolvedValue(yanit('DUSTU'));
    render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla ve uygula (1 JVM)' }));
    p = await screen.findByRole('dialog');
    expect(within(p).queryByLabelText(KOPYA_TOPLU_PROD_ONAY_METNI)).toBeNull();
    expect(within(p).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Onayla ve uygula' }));
    await waitFor(() => expect(m.kopyaKapatOnayla).toHaveBeenCalledWith(9, undefined));
  });

  it('KKP13 toplu oluşturma: sunucu başka PROD sayısı döndü, pencere sunucunun ifadesini ister', async () => {
    m.kopyaKapatOlustur
      .mockResolvedValueOnce({
        ok: false,
        code: 'prod_ad',
        message: 'Toplu prod onayı için "2 PROD GRUP" birebir yazılmalı',
        prodGrupSayisi: 2
      })
      .mockResolvedValueOnce({ ok: true, id: 9, adet: 4, prod: true, gruplar: 2 });
    const crm = { ...grupYap('PROD'), anahtar: 'PROD|7|crm', app: 'CRM' };
    render(
      <KopyaKapatPaneli {...props} grup={null} topluGruplar={[grupYap('TEST'), crm]} isId={null} />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Planla — önizleme taraması/ }));
    let p = await screen.findByRole('dialog');
    fireEvent.click(within(p).getByLabelText(KOPYA_TOPLU_PROD_ONAY_METNI));
    fireEvent.change(within(p).getByLabelText(/ifadeyi elle, birebir yazın/), {
      target: { value: '1 PROD GRUP' }
    });
    fireEvent.click(within(p).getByRole('button', { name: 'Planla' }));
    await waitFor(() => expect(m.kopyaKapatOlustur).toHaveBeenCalledTimes(1));
    p = await screen.findByRole('dialog');
    expect(p.textContent).toMatch(/Sunucu prod onayını reddetti: .*"2 PROD GRUP"/);
    expect(within(p).getByTestId('kk-toplu-prod-sayisi').textContent).toBe(
      'Kapsamda 2 PROD grup var.'
    );
    const dugme = within(p).getByRole('button', { name: 'Planla' }) as HTMLButtonElement;
    fireEvent.click(within(p).getByLabelText(KOPYA_TOPLU_PROD_ONAY_METNI));
    const ifade = within(p).getByLabelText(/ifadeyi elle, birebir yazın/);
    fireEvent.change(ifade, { target: { value: '1 PROD GRUP' } });
    expect(dugme.disabled).toBe(true);
    fireEvent.change(ifade, { target: { value: '2 PROD GRUP' } });
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => expect(m.kopyaKapatOlustur).toHaveBeenCalledTimes(2));
    expect(m.kopyaKapatOlustur.mock.calls[1][1]).toEqual({
      prodOnay: true,
      onayAdi: '2 PROD GRUP'
    });
    await waitFor(() => expect(props.onIsAcildi).toHaveBeenCalledWith(9));
  });

  it('KKP14 önceki işin geç gelen durumu ve reddi yeni işin yerini almaz', async () => {
    for (const yanit of [
      { ok: true, is: isSatiri('BITTI'), grup: grupOzeti(false), ogeler: [] },
      { ok: false, message: 'eski iş okunamadı' }
    ]) {
      const eski = ertelenen();
      m.kopyaKapatDurum.mockImplementation(async (id: number) =>
        id === 9
          ? eski.soz
          : {
              ok: true,
              is: isSatiri(id === 11 ? 'BITTI' : 'CALISIYOR', { id }),
              grup: grupOzeti(false),
              ogeler: [oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'DURDURULUYOR')]
            }
      );
      props.onIsDurumu.mockReset();
      const { rerender, unmount } = render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
      await waitFor(() => expect(m.kopyaKapatDurum).toHaveBeenCalledWith(9));
      rerender(<KopyaKapatPaneli {...props} grup={null} isId={10} />);
      expect((await screen.findByTestId('kk-is-durumu')).textContent).toMatch(/uygulanıyor/);
      await act(async () => eski.coz(yanit));
      expect(screen.getByTestId('kk-is-durumu').textContent).toMatch(/uygulanıyor/);
      expect(screen.queryByText('eski iş okunamadı')).toBeNull();
      expect(props.onIsDurumu.mock.calls.map(([is]) => is.id)).toEqual([10]);
      // Zaten bitmiş başka bir iş açılınca "iş şimdi bitti" sayılmaz.
      rerender(<KopyaKapatPaneli {...props} grup={null} isId={11} />);
      await screen.findByTestId('kk-sonuc');
      expect(props.onBitti).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('KKP15 işin ilk okuması düşerse sebep yazılır, yeniden denenir; okununca iş izlenir', async () => {
    m.kopyaKapatDurum
      .mockResolvedValueOnce({ ok: false, message: 'durum okunamadı: HTTP 503' })
      .mockRejectedValueOnce(new Error('ağ yok'))
      .mockResolvedValue({
        ok: true,
        is: isSatiri('CALISIYOR'),
        grup: grupOzeti(false),
        ogeler: [oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'DURDURULUYOR')]
      });
    render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
    const kutu = () => screen.getByTestId('toplu-is-okunamadi');
    await waitFor(() => expect(kutu().textContent).toContain('durum okunamadı: HTTP 503'));
    expect(kutu().textContent).toContain('Kopya kapatma #9 okunamadı');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(kutu()).getByRole('button'));
    await waitFor(() => expect(kutu().textContent).toContain('ağ yok'));
    fireEvent.click(within(kutu()).getByRole('button'));
    expect((await screen.findByTestId('kk-is-durumu')).textContent).toMatch(/uygulanıyor/);
    expect(screen.queryByTestId('toplu-is-okunamadi')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('KKP16 onay ya da iptalden sonraki okuma düşerse sebep panelde yazar', async () => {
    m.kopyaKapatOnayla.mockResolvedValue({ ok: true, id: 9, adet: 1 });
    m.kopyaKapatIptal.mockResolvedValue({ ok: true, id: 9, durum: 'IPTAL' });
    for (const [dugme, onayDugmesi] of [
      ['Onayla ve uygula (1 JVM)', 'Onayla ve uygula'],
      ['İptal', 'İptal et']
    ]) {
      m.kopyaKapatDurum
        .mockResolvedValueOnce({
          ok: true,
          is: isSatiri('PLAN_HAZIR'),
          grup: grupOzeti(false),
          ogeler: [oge(1, 'ORNK01', 'DURDUR_VE_KAPAT', 'PLAN_GECTI')]
        })
        .mockResolvedValueOnce({ ok: false, message: 'durum okunamadı: HTTP 503' });
      const { unmount } = render(<KopyaKapatPaneli {...props} grup={null} isId={9} />);
      fireEvent.click(await screen.findByRole('button', { name: dugme }));
      fireEvent.click(await screen.findByRole('button', { name: onayDugmesi }));
      expect((await screen.findByRole('alert')).textContent).toBe('durum okunamadı: HTTP 503');
      unmount();
    }
  });
});
