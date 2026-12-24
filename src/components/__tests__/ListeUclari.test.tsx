// src/components/__tests__/ListeUclari.test.tsx
//
// LISTE API'SI DUSTUGUNDE SAYFA COKMEZ, SUNUCUNUN MESAJI GORUNUR (2026-10-07).
//
// Gercek tarayici taramasinda Telnet (Legacy ve OpenShift) ile FileX, liste API'si 500 ya da
// 403 dondugunde "Bu sayfa yüklenemedi — Cannot read properties of undefined (reading
// 'length')" ile TUMUYLE dusuyordu; kullanici "yetkiniz yok" mesajini hic gormuyordu.
// Kok: `safeJson` basarisiz JSON'da reddetmez, adimlar `setApps(r.apps)` / `setHosts(r.hosts)`
// / `setTree(r.tree)` diye kontrolsuz yaziyordu.
//
// Bu testler API'yi TAKLIT ETMEZ: gercek istemci (`telnetApi`, `filexApi`, `opsxApi`, `logxV2Api`)
// calisir, yalnizca `fetch` sahtedir. Boylece istemcinin hata sozlesmesi (okJson) ile adimin
// davranisi birlikte sinanir. OpsX ve LogX adimlari 2026-12-22'de eklendi: ayni kusur orada da vardi.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { ertelenen, type Ertelenen } from '@/test/ertelenen';
import TelnetAppSearch from '@/components/telnet/steps/AppSearchStep';
import TelnetJboss from '@/components/telnet/steps/JbossVersionStep';
import TelnetHosts from '@/components/telnet/steps/HostSelectStep';
import TelnetOcpTarget from '@/components/telnet/steps/OcpTargetStep';
import TelnetOcpCluster from '@/components/telnet/steps/OcpClusterPickStep';
import FilexAppSearch from '@/components/filex/steps/AppSearchStep';
import FilexJboss from '@/components/filex/steps/JbossVersionStep';
import FilexHosts from '@/components/filex/steps/HostSelectStep';
import OpsxAppSearch from '@/components/opsx/steps/AppSearchStep';
import OpsxJboss from '@/components/opsx/steps/JbossVersionStep';
import OpsxHosts from '@/components/opsx/steps/HostSelectStep';
import OpsxIslem from '@/components/opsx/steps/OperationStep';
import OpsxOcpTarget from '@/components/opsx/steps/OcpTargetStep';
import OpsxOcpCluster from '@/components/opsx/steps/OcpClusterPickStep';
import OpsxOcpIslem from '@/components/opsx/steps/OcpOperationStep';
import OpsxWasAppSearch from '@/components/opsx/steps/WasAppSearchStep';
import LogxAppSearch from '@/components/logx_v2/steps/legacy/AppSearchStep';
import LogxHosts from '@/components/logx_v2/steps/legacy/HostSelectStep';
import LogxOcpCluster from '@/components/logx_v2/steps/ocp/ClusterSelectStep';
import { selfServiceApi } from '@/api/selfServiceApi';
import { ansibleApi } from '@/api/ansibleApi';
import { roleApi } from '@/api/adminApi';
import { playbookRegistryApi } from '@/api/playbookRegistryApi';

let yanit: () => Response;
const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => yanit())
  );
});
afterEach(() => vi.unstubAllGlobals());

const bos = () => {};
// Her adim: [ad, bilesen]. Hepsi acilista bir liste ucu cagirir.
const ADIMLAR: [string, () => React.ReactElement][] = [
  ['Telnet uygulama arama', () => <TelnetAppSearch onSelect={bos} />],
  ['Telnet JBoss sürümü', () => <TelnetJboss app="APP" onSubmit={bos} />],
  ['Telnet sunucu seçimi', () => <TelnetHosts app="APP" jbossVersions={['7']} onSubmit={bos} />],
  ['Telnet OpenShift hedefi', () => <TelnetOcpTarget onSubmit={bos} />],
  ['Telnet OpenShift cluster', () => <TelnetOcpCluster env="PROD" tenant="ARK" onSubmit={bos} />],
  ['FileX uygulama arama', () => <FilexAppSearch onSelect={bos} />],
  ['FileX JBoss sürümü', () => <FilexJboss app="APP" onSubmit={bos} />],
  ['FileX sunucu seçimi', () => <FilexHosts app="APP" jbossVersions={['7']} onSubmit={bos} />],
  ['OpsX uygulama arama', () => <OpsxAppSearch onSelect={bos} />],
  ['OpsX JBoss sürümü', () => <OpsxJboss app="APP" onSubmit={bos} />],
  ['OpsX sunucu seçimi', () => <OpsxHosts app="APP" jbossVersions={['7']} onSubmit={bos} />],
  [
    'OpsX işlem seçimi',
    () => <OpsxIslem summary="APP" application="APP" hosts={['APP01']} onSelect={bos} />
  ],
  ['OpsX OpenShift hedefi', () => <OpsxOcpTarget onSubmit={bos} />],
  ['OpsX OpenShift cluster', () => <OpsxOcpCluster env="PROD" tenant="ARK" onSubmit={bos} />],
  [
    'OpsX OpenShift işlemi',
    () => (
      <OpsxOcpIslem
        env="PROD"
        tenant="ARK"
        pairs={[{ namespace: 'ns-a', application: 'app-1' }]}
        onSelect={bos}
      />
    )
  ],
  ['OpsX WAS uygulama arama', () => <OpsxWasAppSearch onSubmit={bos} />],
  ['LogX uygulama arama', () => <LogxAppSearch onSelect={bos} />],
  ['LogX sunucu seçimi', () => <LogxHosts app="APP" onSubmit={bos} />],
  ['LogX OpenShift cluster', () => <LogxOcpCluster onSubmit={bos} />]
];

describe('Liste API hatasi: adim cokmez, mesaj gorunur', () => {
  it.each(ADIMLAR)('LU1 %s: 500 -> sunucunun mesaji', async (_ad, bilesen) => {
    yanit = json(500, { ok: false, message: 'Envanter veritabanına ulaşılamadı.' });
    render(bilesen());
    expect(await screen.findByText(/Envanter veritabanına ulaşılamadı\.$/)).toBeTruthy();
  });

  it.each(ADIMLAR)('LU2 %s: 403 -> "yetkiniz yok" kullaniciya ulasir', async (_ad, bilesen) => {
    yanit = json(403, { ok: false, error: 'Bu işlem için yetkiniz yok.' });
    render(bilesen());
    expect(await screen.findByText(/Bu işlem için yetkiniz yok\.$/)).toBeTruthy();
  });

  it.each(ADIMLAR)('LU3 %s: alani eksik "basarili" yanit da dusurmez', async (_ad, bilesen) => {
    yanit = json(200, { ok: true });
    const { container } = render(bilesen());
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    // Render dustuyse React agaci bosaltir; bir sure sonra hala icerik olmali.
    await new Promise((r) => setTimeout(r, 350));
    expect(container.textContent?.length).toBeGreaterThan(0);
  });
});

// Yazarken önceki harflerin yanıtı geç gelebilir: liste ekrandaki metnin sonucu olmalı.
describe('Uygulama araması: geç gelen yanıt yeni aramanın altına yazılmaz', () => {
  it.each([
    ['Telnet', () => <TelnetAppSearch onSelect={bos} />],
    ['FileX', () => <FilexAppSearch onSelect={bos} />],
    ['OpsX', () => <OpsxAppSearch onSelect={bos} />],
    ['OpsX WAS', () => <OpsxWasAppSearch onSubmit={bos} />],
    ['LogX', () => <LogxAppSearch onSelect={bos} />]
  ] as [string, () => React.ReactElement][])('LU8 %s', async (_ad, bilesen) => {
    const istekler = new Map<string, Ertelenen<Response>>();
    vi.stubGlobal(
      'fetch',
      vi.fn((adres: string) => {
        const istek = ertelenen<Response>();
        istekler.set(new URL(adres, 'http://localhost').searchParams.get('search') ?? '', istek);
        return istek.soz;
      })
    );
    render(bilesen());
    const yaz = async (metin: string) => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: metin } });
      await waitFor(() => expect(istekler.has(metin)).toBe(true));
    };
    const gelsin = (metin: string, app: string) =>
      act(async () => istekler.get(metin)?.coz(json(200, { ok: true, apps: [app] })()));

    await yaz('ab');
    await yaz('abc');
    // Eskisi önce gelse de yenisi hâlâ sorulmaktadır.
    await gelsin('ab', 'ESKI-APP');
    expect(screen.queryByText('ESKI-APP')).toBeNull();
    expect(screen.getByText('Aranıyor...')).toBeTruthy();
    await gelsin('abc', 'YENI-APP');
    expect(await screen.findByText('YENI-APP')).toBeTruthy();
    expect(screen.queryByText('Aranıyor...')).toBeNull();

    await yaz('abcd');
    await yaz('abcde');
    await gelsin('abcde', 'SON-APP');
    expect(await screen.findByText('SON-APP')).toBeTruthy();
    await act(async () => istekler.get('abcd')?.dusur(new Error('geç gelen hata')));
    expect(screen.queryByText('geç gelen hata')).toBeNull();
    expect(screen.getByText('SON-APP')).toBeTruthy();
  });
});

// Ilk liste gelir, namespace listesi dusmus: "envanterde kayit yok" denmez, sebep yazilir.
describe('OpenShift hedefi: namespace listesi okunamazsa sebebi gorunur', () => {
  it.each([
    ['OpsX', 'opsx-namespace-hatasi', () => <OpsxOcpTarget onSubmit={bos} />],
    ['Telnet', 'telnet-namespace-hatasi', () => <TelnetOcpTarget onSubmit={bos} />]
  ] as [string, string, () => React.ReactElement][])('LU6 %s', async (_ad, kimlik, bilesen) => {
    yanit = json(200, { ok: true, tree: { PROD: { ark: ['c1'] } } });
    render(bilesen());
    fireEvent.click(await screen.findByText('PROD'));
    yanit = json(503, { ok: false, message: 'Erişim kısıtlaması doğrulanamadı.' });
    fireEvent.click(await screen.findByText('ark'));
    expect((await screen.findByTestId(kimlik)).textContent).toBe(
      'Namespace listesi okunamadı: Erişim kısıtlaması doğrulanamadı.'
    );
    expect(screen.queryByText(/namespace kaydı yok/)).toBeNull();
  });

  it('LU7 OpsX: elle yazılan kısıtlı namespace "uygulama bulunamadı" demez, kimin izinli olduğunu yazar', async () => {
    const mesaj = `"ns-gizli" namespace'i (c1, PROD/ark) LogX'te kısıtlı. İzinli: grup kart-ekibi.`;
    yanit = json(200, { ok: true, tree: { PROD: { ark: ['c1'] } }, namespaces: [] });
    render(<OpsxOcpTarget onSubmit={bos} />);
    fireEvent.click(await screen.findByText('PROD'));
    fireEvent.click(await screen.findByText('ark'));
    const kutu = await screen.findByPlaceholderText('das-trading-management-qa');
    yanit = json(403, { ok: false, message: mesaj });
    fireEvent.change(kutu, { target: { value: 'ns-gizli' } });
    expect((await screen.findByTestId('opsx-uygulama-hatasi')).textContent).toBe(mesaj);
    expect(screen.queryByText(/envanterde uygulama bulunamadı/)).toBeNull();
  });
});

describe('Uygulama arama: "okunamadi" ile "sonuc yok" ayri, eksik ya da eski liste soylenir', () => {
  const ARAMALAR = ADIMLAR.filter(([ad]) => ad.endsWith('uygulama arama'));

  it('bes sihirbazin aramasi da listede', () => expect(ARAMALAR).toHaveLength(5));

  it.each(ARAMALAR)('LU8 %s', async (_ad, bilesen) => {
    for (const [isaret, not] of [
      [{ truncated: true }, /^Liste kırpıldı — .*aramayı daraltın\.$/],
      [{ fallbackMode: true }, /son bilinen uygulama listesi/],
      [{ truncated: false, fallbackMode: false }, null]
    ] as [object, RegExp | null][]) {
      yanit = json(200, { ok: true, apps: ['ORNEK'], ...isaret });
      const { unmount } = render(bilesen());
      await screen.findByText('ORNEK');
      if (not) {
        expect(screen.getByText(not)).toBeTruthy();
      } else {
        expect(screen.queryByText(/Liste kırpıldı|son bilinen/)).toBeNull();
      }
      unmount();
    }
  });

  it.each(ARAMALAR)('LU4 %s', async (_ad, bilesen) => {
    yanit = json(500, { ok: false, message: 'Sunucu hatası' });
    const { unmount } = render(bilesen());
    await screen.findByText('Sunucu hatası');
    expect(screen.queryByText('Sonuç yok.')).toBeNull();
    expect(screen.getByText('Liste okunamadı.')).toBeTruthy();
    unmount();

    yanit = json(200, { ok: true, apps: [], fallbackMode: false });
    render(bilesen());
    expect(await screen.findByText('Sonuç yok.')).toBeTruthy();
    expect(screen.queryByText('Liste okunamadı.')).toBeNull();
    // Arama kutusu yalnizca placeholder ile degil, adla da etiketli.
    expect(screen.getByRole('textbox', { name: /adı ara/ })).toBeTruthy();
  });
});

describe('Istemciler hata olarak HAM GOVDEYI firlatmaz', () => {
  // Otomasyon sayfasi hata kutusunda `{"ok":false,"message":"..."}` gosteriyordu; Denetim
  // Kaydi ise sunucu `message` yolladiginda yalnizca "HTTP 500" diyordu.
  it.each([
    ['selfServiceApi.get', () => selfServiceApi.get()],
    ['ansibleApi.ssItems', () => ansibleApi.ssItems()],
    ['ansibleApi.servers', () => ansibleApi.servers()],
    ['ansibleApi.recentJobs', () => ansibleApi.recentJobs()],
    ['playbookRegistryApi.list', () => playbookRegistryApi.list()],
    ['roleApi.list', () => roleApi.list()]
  ] as [string, () => Promise<unknown>][])(
    'LU5 %s: mesaj sunucunun cumlesidir',
    async (_ad, cagir) => {
      yanit = json(500, { ok: false, message: 'Veritabanına ulaşılamadı.' });
      const hata = await cagir().then(
        () => null,
        (e: Error) => e
      );
      expect(hata, 'basarisiz yanitta reddetmedi').toBeInstanceOf(Error);
      expect(hata?.message).toBe('Veritabanına ulaşılamadı.');
    }
  );
});
